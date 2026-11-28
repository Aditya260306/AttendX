const { createClient } = require('@supabase/supabase-js');
const config = require('./config');
const logger = require('./logger');

const supabase = createClient(config.supabase.url, config.supabase.serviceRoleKey);

/**
 * Convert a device-reported timestamp to a local ISO string for storage.
 *
 * IMPORTANT: The raw_punches.punch_time column is TIMESTAMP (without TZ).
 * The K30 Pro returns times in local timezone (IST).
 * We format as 'YYYY-MM-DD HH:mm:ss' in LOCAL time so what the device
 * reports is exactly what gets stored and displayed.
 *
 * DO NOT use .toISOString() — that converts to UTC and causes the
 * dashboard to show times 5:30 behind.
 */
function toLocalISOString(dateInput) {
  if (dateInput == null || dateInput === '') return null;
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
         `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ─── Debounce guard for computeDailyAttendance ─────────────────────────────
// Prevents burst recomputation when many punches arrive at once.
// Can be bypassed by passing force = true on manual/incremental syncs.
const lastComputedAt = new Map(); // dateStr → timestamp

function shouldRecompute(dateStr, force = false) {
  if (force) return true;
  const last = lastComputedAt.get(dateStr) || 0;
  return Date.now() - last > 5 * 60 * 1000; // 5 minutes
}
function markComputed(dateStr) {
  lastComputedAt.set(dateStr, Date.now());
}

// ─── Incremental attendance sync tracking ──────────────────────────────────
// Tracks the last punch time seen per device so incremental syncs only
// fetch genuinely new records.
const lastSyncTimestamp = new Map(); // deviceDbId → ISO timestamp string
const activeSyncLocks = new Set(); // tracks active sync operations per machineId

/**
 * Sync ALL attendance records from a machine (used on startup and manual trigger).
 * Returns count of newly inserted punches.
 */
async function syncAttendance(zkManager, machineId, deviceDbId, startDate = null, endDate = null) {
  if (activeSyncLocks.has(machineId)) {
    logger.info(`Sync operation already running for machine ${machineId}, skipping concurrent trigger.`);
    throw new Error('This machine is already syncing. Retry after it finishes.');
  }

  activeSyncLocks.add(machineId);
  try {
    let logs = await zkManager.getAttendances(machineId);
    if (!logs || logs.length === 0) {
      logger.info(`No attendance records on machine ${machineId}`);
      return 0;
    }

    // Filter by date range if provided (Manual Sync)
    if (startDate && endDate) {
      const start = new Date(`${startDate}T00:00:00`);
      const end = new Date(`${endDate}T00:00:00`);
      end.setHours(23, 59, 59, 999);

      logs = logs.filter(log => {
        const t = new Date(log.recordTime || log.timestamp || 0);
        return t >= start && t <= end;
      });

      if (logs.length === 0) {
        logger.info(`No attendance records in range ${startDate} to ${endDate}`);
        return 0;
      }
    }

    const newCount = await _insertPunchBatch(logs, deviceDbId);

    // Always trigger attendance computation for all distinct dates present in the synced logs
    const distinctDates = [...new Set(logs.map(log => {
      const rawTime = log.recordTime || log.timestamp || null;
      const localTime = toLocalISOString(rawTime);
      return localTime ? localTime.slice(0, 10) : null;
    }).filter(Boolean))];

    for (const dateStr of distinctDates) {
      await computeDailyAttendance(dateStr);
      markComputed(dateStr);
    }

    // Update last_sync/last_seen/status in devices table — a successful fetch
    // means we just talked to the device, so it's demonstrably online.
    const { error: statusError } = await supabase.from('devices').update({
      last_seen: new Date().toISOString(),
      status: 'connected',
    }).eq('id', deviceDbId);
    if (statusError) throw statusError;

    // Track local timestamp for incremental syncs
    if (logs.length > 0) {
      const lastTime = logs.reduce((max, log) => {
        const t = new Date(log.recordTime || log.timestamp || 0);
        return t > max ? t : max;
      }, new Date(0));
      lastSyncTimestamp.set(deviceDbId, lastTime.toISOString());
    }

    logger.sync(`Full sync: ${newCount} new punches from machine ${machineId} (${logs.length} total on device)`);
    return newCount;
  } finally {
    activeSyncLocks.delete(machineId);
  }
}

/**
 * Incremental sync — only fetches punches newer than last_sync.
 * Used by the 5-minute watchdog cron. Much lighter than full sync.
 * Returns count of newly inserted punches.
 */
// machineId → { count, at } of the last successful full read (in memory; resets on restart).
const lastLogCount = new Map();

async function syncAttendanceIncremental(zkManager, machineId, deviceDbId) {
  if (activeSyncLocks.has(machineId)) {
    logger.info(`Sync operation already running for machine ${machineId}, skipping concurrent incremental cycle.`);
    return 0;
  }

  activeSyncLocks.add(machineId);
  try {
    // Get last_sync timestamp from Supabase (authoritative across restarts)
    const syncStartedAt = new Date().toISOString();
    const { data: deviceRow, error: checkpointError } = await supabase
      .from('devices')
      .select('last_sync')
      .eq('id', deviceDbId)
      .single();

    if (checkpointError) throw checkpointError;
    // Re-read the last 24 h every cycle: a device clock running slow (or a late transfer)
    // must never make punches fall outside the window. Duplicates are ignored on insert.
    // A device that has never synced imports its whole log.
    const sinceTimestampMs = deviceRow?.last_sync
      ? new Date(deviceRow.last_sync).getTime() - 24 * 60 * 60 * 1000
      : 0;

    // Cheap check first: if the device's punch count hasn't changed since the last full read,
    // there is nothing new to download (the full read of 5,000+ records takes ~60 s).
    // A full read is still forced at least once an hour as a safety net.
    let info = null;
    try { info = await zkManager.getInfo(machineId); } catch (_) { /* fall through to full read */ }
    const prev = lastLogCount.get(machineId);
    if (info && prev && info.logCounts === prev.count && Date.now() - prev.at < 60 * 60 * 1000) {
      const { error: seenError } = await supabase.from('devices').update({
        last_seen: new Date().toISOString(), status: 'connected',
      }).eq('id', deviceDbId);
      if (seenError) throw seenError;
      logger.info(`Machine ${machineId}: no new punches (log count ${info.logCounts}), skipped download`);
      return 0;
    }

    const logs = await zkManager.getAttendances(machineId);

    // A successful fetch means we just talked to the device, regardless of
    // whether it had any (new) punches — mark it seen so device health
    // reflects reality instead of going stale between full syncs.
    if (!Array.isArray(logs)) throw new Error('Device returned an invalid attendance list');

    // Filter to only records newer than sinceTimestampMs
    const newLogs = logs.filter(log => {
      const t = new Date(log.recordTime || log.timestamp || 0).getTime();
      return t > sinceTimestampMs;
    });

    const newCount = await _insertPunchBatch(newLogs, deviceDbId);
    // Include previous local days and duplicate retries after a failed computation.
    const dates = [...new Set(newLogs.map(log => toLocalISOString(log.recordTime || log.timestamp)).filter(Boolean).map(time => time.slice(0, 10)))];
    for (const date of dates) {
      await computeDailyAttendance(date);
      markComputed(date);
    }
    // Checkpoint only after persistence AND computation; use fetch start so
    // punches made during a long transfer remain eligible on the next cycle.
    const { error: statusError } = await supabase.from('devices').update({
      last_seen: new Date().toISOString(), last_sync: syncStartedAt, status: 'connected',
    }).eq('id', deviceDbId);
    if (statusError) throw statusError;

    if (info) lastLogCount.set(machineId, { count: info.logCounts, at: Date.now() });
    logger.sync(`Incremental sync: ${newCount} new punches from machine ${machineId}`);
    return newCount;
  } finally {
    activeSyncLocks.delete(machineId);
  }
}

/**
 * Internal: batch insert punch records with upsert/ignoreDuplicates.
 */
async function _insertPunchBatch(logs, deviceDbId) {
  let newCount = 0;
  const batchSize = 100;

  for (let i = 0; i < logs.length; i += batchSize) {
    const batch = logs.slice(i, i + batchSize);
    const rows = batch.map(log => {
      const rawTime = log.recordTime || log.timestamp || null;
      const localTime = toLocalISOString(rawTime);
      return {
        enroll_number: parseInt(log.deviceUserId || log.userId || log.uid || 0),
        punch_time: localTime,
        device_id: deviceDbId,
        verify_mode: log.type || log.verifyMode || 0,
      };
    }).filter(r => {
      // Validate all required fields
      if (!Number.isSafeInteger(r.enroll_number) || r.enroll_number <= 0) return false;
      if (!r.punch_time || r.punch_time === 'Invalid date') return false;
      return true;
    });

    if (rows.length === 0) continue;

    const { data, error } = await supabase
      .from('raw_punches')
      .upsert(rows, {
        onConflict: 'enroll_number,punch_time,device_id',
        ignoreDuplicates: true,
      }).select('enroll_number');
    if (error) throw new Error(`Punch storage failed: ${error.message}`);
    newCount += data.length;
  }

  return newCount;
}

/**
 * Two-way Smart Sync:
 * 1. PULL: Fetch users from device, upsert to DB if missing.
 * 2. PUSH: Fetch users from DB, push to device if missing/changed.
 * 3. ZERO-RELATION: If a DB user is assigned to a different primary_device, delete them from this device.
 */
async function syncUsers(zkManager, machineId, deviceDbId) {
  const deviceUsersRaw = await zkManager.getUsers(machineId);
  const deviceUsers = (deviceUsersRaw || []).filter(u => {
    const rawUserId = u.userId;
    if (!rawUserId || rawUserId === '' || rawUserId === '0') return false;
    const enrollNumber = parseInt(rawUserId, 10);
    if (isNaN(enrollNumber) || enrollNumber <= 0 || enrollNumber >= 65535) return false;
    const cleanName = (u.name || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
    if (!cleanName) return false;
    const privilege = parseInt(u.role ?? 0, 10);
    if (![0, 7, 14, 15].includes(privilege)) return false;
    return true;
  });

  const { data: dbEmployees } = await supabase.from('employees').select('*').eq('is_deleted', false);
  const employees = dbEmployees || [];

  let synced = 0;
  let pushed = 0;
  let deleted = 0;
  const validEnrollNumbers = [];

  // PULL PHASE: Sync from Device -> DB (Only insert if missing in DB)
  for (const u of deviceUsers) {
    const enrollNumber = parseInt(u.userId, 10);
    const deviceUid = parseInt(u.uid || 0, 10);
    const cleanName = (u.name || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
    const privilege = parseInt(u.role ?? 0, 10);
    
    validEnrollNumbers.push(enrollNumber);

    // Upsert into DB employees (never overwrite existing manually edited fields)
    await supabase.from('employees').upsert({
      enroll_number: enrollNumber,
      name: cleanName,
      privilege: privilege,
      card_number: u.cardno ? String(u.cardno) : '0',
      password: u.password || '',
    }, { onConflict: 'enroll_number', ignoreDuplicates: true });

    if (deviceDbId) {
      // Auto-assign primary device if they don't have one
      await supabase.from('employees')
        .update({ primary_device_id: deviceDbId })
        .eq('enroll_number', enrollNumber)
        .is('primary_device_id', null);
    }

    if (deviceDbId) {
      await supabase.from('device_users').upsert({
        device_id: deviceDbId,
        enroll_number: enrollNumber,
        device_uid: deviceUid,
        name: cleanName,
        privilege: privilege,
        card_number: u.cardno ? String(u.cardno) : '0',
        synced_at: new Date().toISOString(),
      }, { onConflict: 'device_id,enroll_number' });
      synced++;
    }
  }

  // PUSH & ZERO-RELATION PHASE: Sync from DB -> Device
  if (deviceDbId) {
    // Map device users for quick lookup
    const devUserMap = {};
    let maxUid = 0;
    for (const u of deviceUsers) {
      const en = parseInt(u.userId, 10);
      devUserMap[en] = u;
      if (u.uid > maxUid) maxUid = u.uid;
    }

    for (const emp of employees) {
      const en = emp.enroll_number;
      const devU = devUserMap[en];
      
      const isStrictlyAssignedHere = emp.primary_device_id === deviceDbId;
      const isAssignedElsewhere = emp.primary_device_id && emp.primary_device_id !== deviceDbId;

      if (isAssignedElsewhere) {
        // Zero-relation rule: They belong to another primary device!
        if (devU) {
          // They physically exist on this secondary machine -> delete them immediately!
          try {
            await zkManager.deleteUser(machineId, devU.uid);
            deleted++;
            const idx = validEnrollNumbers.indexOf(en);
            if (idx > -1) validEnrollNumbers.splice(idx, 1);
          } catch (e) {
            logger.error(`Failed to enforce zero-relation deletion for enroll_number ${en}: ${e.message}`);
          }
        }
      } else {
        // They either belong here strictly, OR they have no primary device (assigned to none/pulled from elsewhere).
        // If they have no primary device, we ONLY push them if they ALREADY exist on this machine
        // (to keep names synced), but we do NOT blast them if they don't exist.
        if (!isStrictlyAssignedHere && !devU) {
          continue;
        }

        // They belong here. Are they missing or changed?
        const dbName = emp.name.slice(0, 24); // ZKTeco max length
        const dbPriv = emp.privilege || 0;
        const dbCard = emp.card_number || '0';
        const dbPass = emp.password || '';

        let needsPush = false;
        let pushUid = 0;

        if (!devU) {
          needsPush = true;
          maxUid++;
          pushUid = maxUid;
        } else {
          pushUid = devU.uid;
          const devCleanName = (devU.name || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
          if (devCleanName !== dbName.trim() || devU.role !== dbPriv || String(devU.cardno || '0') !== String(dbCard) || (devU.password || '') !== dbPass) {
            needsPush = true;
          }
        }

        if (needsPush) {
          try {
            await zkManager.setUser(machineId, pushUid, String(en), dbName, dbPass, dbPriv, parseInt(dbCard, 10) || 0);
            pushed++;
            if (!validEnrollNumbers.includes(en)) validEnrollNumbers.push(en);
            await supabase.from('device_users').upsert({
              device_id: deviceDbId,
              enroll_number: en,
              device_uid: pushUid,
              name: dbName,
              privilege: dbPriv,
              card_number: dbCard,
              synced_at: new Date().toISOString(),
            }, { onConflict: 'device_id,enroll_number' });
          } catch (e) {
            logger.error(`Failed to push user ${en} during smart sync: ${e.message}`);
          }
        }
      }
    }

    // PRUNE DB device_users — delete orphans
    if (validEnrollNumbers.length > 0) {
      await supabase.from('device_users').delete().eq('device_id', deviceDbId).not('enroll_number', 'in', `(${validEnrollNumbers.join(',')})`);
    } else {
      await supabase.from('device_users').delete().eq('device_id', deviceDbId);
    }
  }

  logger.sync(`Smart Sync ${machineId}: Pulled ${synced}, Pushed ${pushed}, Deleted ${deleted} (Zero-Relation)`);
  return synced;
}

/**
 * Insert a single real-time punch.
 * Triggers a debounced daily attendance recomputation so the dashboard
 * updates within seconds — not on the next cron cycle.
 */
async function insertRealtimePunch(deviceDbId, enrollNumber, punchTime) {
  const localTime = toLocalISOString(punchTime);
  const { error } = await supabase
    .from('raw_punches')
    .upsert({
      enroll_number: enrollNumber,
      punch_time: localTime,
      device_id: deviceDbId,
      verify_mode: 0,
    }, {
      onConflict: 'enroll_number,punch_time,device_id',
      ignoreDuplicates: true,
    });

  if (error) {
    logger.error(`Failed to insert realtime punch: ${error.message}`);
    return;
  }

  logger.success(`Real-time punch: Employee #${enrollNumber} at ${punchTime}`);

  // Trigger debounced daily attendance recomputation
  const today = toLocalISOString(new Date()).slice(0, 10);
  if (shouldRecompute(today)) {
    markComputed(today);
    setImmediate(() => computeDailyAttendance(today).catch(err =>
      logger.error(`computeDaily after realtime punch: ${err.message}`)
    ));
  }
}

/**
 * Update device status in Supabase.
 */
async function updateDeviceStatus(deviceDbId, status, lastSync = false) {
  const update = { status };
  if (status === 'connected') update.last_seen = new Date().toISOString();
  if (lastSync) update.last_sync = new Date().toISOString();
  await supabase.from('devices').update(update).eq('id', deviceDbId);
}

/**
 * Log a sync event to sync_history.
 */
async function logSync(deviceDbId, deviceName, action, recordsCount, status, message) {
  await supabase.from('sync_history').insert({
    device_id: deviceDbId,
    device_name: deviceName,
    action,
    records_count: recordsCount,
    status,
    message,
  });
}

/**
 * Send heartbeat to Supabase.
 */
async function sendHeartbeat(agentId, machineStatuses) {
  const { error } = await supabase
    .from('agent_heartbeat')
    .upsert({
      agent_id: agentId,
      last_ping: new Date().toISOString(),
      ip_address: getLocalIP(),
      version: '1.0.0',
      status: 'online',
      machine_statuses: machineStatuses,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'agent_id' });
  if (error) logger.error(`Heartbeat failed: ${error.message}`);
}

/**
 * Ensure the device record in Supabase matches the .env config.
 * Always resets status to 'disconnected' on startup so stale
 * 'connected' states from a crashed agent are never shown.
 */
async function ensureDeviceRecord(machine) {
  try {
    const { data: existing, error: selectError } = await supabase
      .from('devices')
      .select('*')
      .eq('machine_id', machine.machineId)
      .maybeSingle();

    if (selectError && selectError.code !== 'PGRST116') {
      throw new Error(`Failed to fetch device: ${selectError.message}`);
    }

    if (existing) {
      await supabase.from('devices').update({
        ip_address: machine.ip,
        status: 'disconnected',
      }).eq('id', existing.id);

      if (existing.ip_address !== machine.ip) {
        logger.info(`Updated ${machine.name} IP: ${existing.ip_address} → ${machine.ip}`);
      }
      return existing.id;
    } else {
      const { data, error: insertError } = await supabase.from('devices').insert({
        machine_id: machine.machineId,
        name: machine.name,
        ip_address: machine.ip,
        port: machine.port,
        status: 'disconnected',
        is_active: true,
      }).select('id').single();
      if (insertError) {
        throw new Error(`Failed to create device: ${insertError.message}`);
      }
      logger.success(`Created device record for ${machine.name}`);
      return data.id;
    }
  } catch (err) {
    logger.error(`ensureDeviceRecord failed for ${machine.name}: ${err.message}`);
    throw err;
  }
}

function getLocalIP() {
  const nets = require('os').networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

/**
 * Compute daily attendance summaries from raw_punches for a given date.
 *
 * Single-punch rule:
 *   1 punch  → 'Present (No Out)'  — employee arrived but no out punch recorded
 *   2+ punches → 'Present' or 'Half Day' (calculated normally)
 *   0 punches  → 'Absent'
 */
async function computeDailyAttendance(dateStr) {
  // Never write attendance for a day that hasn't happened yet.
  if (dateStr > toLocalISOString(new Date()).slice(0, 10)) return 0;
  const dayStart = `${dateStr} 00:00:00`;
  const dayEnd   = `${dateStr} 23:59:59`;

  const { data: rules, error: rulesError } = await supabase
    .from('attendance_rules')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (rulesError) throw rulesError;

  const shiftStart   = rules?.shift_start || rules?.late_arrival_time || '09:00:00';
  const graceMins    = rules?.grace_period_mins ?? rules?.grace_period_minutes ?? 15;
  const halfDayHrs   = rules?.half_day_threshold_hrs ?? 4.5;
  
  const rawWeekendDays = rules?.weekend_days || ['Sunday'];
  const dayNamesList = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekendDays = rawWeekendDays.map(d => {
    if (typeof d === 'number') return dayNamesList[d] || 'Sunday';
    if (typeof d === 'string') {
      const p = parseInt(d);
      if (!isNaN(p) && p >= 0 && p <= 6) return dayNamesList[p];
      return d;
    }
    return 'Sunday';
  });

  const { data: employees, error: employeesError } = await supabase
    .from('employees')
    .select('id, enroll_number, department, track_attendance, primary_device_id, joining_date')
    .eq('is_deleted', false)
    .neq('track_attendance', false);
  if (employeesError) throw employeesError;

  if (!employees || employees.length === 0) return 0;

  // Build a device-to-shift lookup so employees inherit their device's shift
  const { data: devices, error: devicesError } = await supabase
    .from('devices')
    .select('id, shift_start');
  if (devicesError) throw devicesError;
  const deviceShiftMap = {};
  for (const d of (devices || [])) {
    if (d.shift_start) deviceShiftMap[d.id] = d.shift_start;
  }

  // Read in pages: the API returns at most 1,000 rows per request.
  const punches = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: punchesError } = await supabase
      .from('raw_punches')
      .select('enroll_number, punch_time, device_id')
      .gte('punch_time', dayStart)
      .lte('punch_time', dayEnd)
      .order('punch_time')
      .order('enroll_number')
      .range(from, from + 999);
    if (punchesError) throw punchesError;
    punches.push(...(data || []));
    if (!data || data.length < 1000) break;
  }

  // Group punches by employee
  const punchMap = {};
  for (const p of (punches || [])) {
    if (!punchMap[p.enroll_number]) punchMap[p.enroll_number] = [];
    punchMap[p.enroll_number].push(p);
  }

  // Check holiday
  const { data: holiday, error: holidayError } = await supabase
    .from('holidays')
    .select('id')
    .eq('holiday_date', dateStr)
    .maybeSingle();
  if (holidayError) throw holidayError;

  // Company leave (festivals etc., database/008). Missing table = no leaves yet.
  let leaves = [];
  {
    const { data: lv, error: lvError } = await supabase.from('company_leaves')
      .select('scope, scope_values, start_date, end_date')
      .lte('start_date', dateStr).gte('end_date', dateStr);
    if (lvError && lvError.code !== '42P01' && lvError.code !== 'PGRST205') throw lvError;
    leaves = lv || [];
  }
  const onLeave = (emp) => leaves.some((l) => {
    const v = (l.scope_values || []).map(String);
    if (l.scope === 'all') return true;
    if (l.scope === 'departments') return v.includes(String(emp.department || ''));
    if (l.scope === 'devices') return v.includes(String(emp.primary_device_id || ''));
    if (l.scope === 'employees') return v.includes(String(emp.id)) || v.includes(String(emp.enroll_number));
    return false;
  });

  // Check weekend
  const dayOfWeek = new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long' });
  const isWeekend = weekendDays.map(d => d.toLowerCase()).includes(dayOfWeek.toLowerCase());

  const rows = [];
  for (const emp of employees) {
    // Before the date of joining there is no attendance at all (not "Absent").
    if (emp.joining_date && String(emp.joining_date).slice(0, 10) > dateStr) continue;
    let empPunchesRaw = punchMap[emp.enroll_number] || [];
    
    // Primary Device Filter: try filtering by primary_device_id, fallback to all punches if empty
    if (emp.primary_device_id) {
      const filtered = empPunchesRaw.filter(p => p.device_id === emp.primary_device_id);
      if (filtered.length > 0) empPunchesRaw = filtered;
    }
    
    const empPunches = empPunchesRaw.map(p => p.punch_time);
    // Priority: device shift → global attendance rule shift
    const empShiftStart = deviceShiftMap[emp.primary_device_id] || shiftStart;

    let status, inTime = null, outTime = null, totalHours = 0;
    let isLate = false, lateByMins = 0;

    if (empPunches.length === 0) {
      status = holiday ? 'Holiday' : onLeave(emp) ? 'Leave' : isWeekend ? 'Weekend' : 'Absent';
    } else if (empPunches.length === 1) {
      // ── Single punch: mark as Present (No Out) ──
      inTime = empPunches[0];
      outTime = null;
      totalHours = 0;

      // Still calculate late status based on in-time
      const inDate = new Date(inTime);
      const shiftParts = empShiftStart.split(':');
      const shiftDate = new Date(inDate);
      shiftDate.setHours(parseInt(shiftParts[0]), parseInt(shiftParts[1]), parseInt(shiftParts[2] || 0));
      const lateMs = inDate - shiftDate;
      lateByMins = Math.max(0, Math.floor(lateMs / 60000));
      isLate = lateByMins > graceMins;

      status = 'Present (No Out)';
    } else {
      // 2+ punches — normal calculation
      inTime  = empPunches[0];
      outTime = empPunches[empPunches.length - 1];

      if (outTime !== inTime) {
        totalHours = (new Date(outTime) - new Date(inTime)) / (1000 * 60 * 60);
        totalHours = Math.round(totalHours * 100) / 100;
      }

      const inDate = new Date(inTime);
      const shiftParts = empShiftStart.split(':');
      const shiftDate = new Date(inDate);
      shiftDate.setHours(parseInt(shiftParts[0]), parseInt(shiftParts[1]), parseInt(shiftParts[2] || 0));
      const lateMs = inDate - shiftDate;
      lateByMins = Math.max(0, Math.floor(lateMs / 60000));
      isLate = lateByMins > graceMins;

      status = (totalHours > 0 && totalHours < halfDayHrs) ? 'Half Day' : 'Present';
    }

    rows.push({
      enroll_number: emp.enroll_number,
      work_date: dateStr,
      in_time: inTime,
      out_time: outTime,
      total_hours: totalHours,
      status,
      is_late: isLate,
      late_by_mins: lateByMins,
      computed_at: new Date().toISOString(),
    });
  }

  // Fetch existing daily_attendance to preserve manual edits (is_modified: true)
  const { data: existingRecords, error: existingRecordsError } = await supabase
    .from('daily_attendance')
    .select('enroll_number, is_modified')
    .eq('work_date', dateStr);
  if (existingRecordsError) throw existingRecordsError;

  const modifiedSet = new Set(
    (existingRecords || []).filter(r => r.is_modified).map(r => r.enroll_number)
  );

  const rowsToUpsert = rows.filter(r => !modifiedSet.has(r.enroll_number));

  // Upsert in batches
  let count = 0;
  const batchSize = 50;
  for (let i = 0; i < rowsToUpsert.length; i += batchSize) {
    const batch = rowsToUpsert.slice(i, i + batchSize);
    const { error } = await supabase
      .from('daily_attendance')
      .upsert(batch, { onConflict: 'enroll_number,work_date' });
    if (!error) count += batch.length;
    else throw error;
  }

  logger.sync(`Computed daily attendance for ${dateStr}: ${count} records (${rows.length - rowsToUpsert.length} manual edits preserved)`);
  return count;
}

module.exports = {
  supabase,
  toLocalISOString,
  _insertPunchBatch,
  syncAttendance,
  syncAttendanceIncremental,
  syncUsers,
  insertRealtimePunch,
  updateDeviceStatus,
  logSync,
  sendHeartbeat,
  ensureDeviceRecord,
  computeDailyAttendance,
};
