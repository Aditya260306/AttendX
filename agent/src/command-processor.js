const { supabase, logSync, updateDeviceStatus } = require('./sync-service');
const logger = require('./logger');

/**
 * Process pending commands from the device_commands table.
 * The dashboard inserts commands, the agent picks them up and executes on the physical machine.
 */
async function processCommands(zkManager) {
  const { data: commands, error } = await supabase
    .from('device_commands')
    .select('*, devices(name, machine_id)')
    .eq('status', 'pending')
    .or('payload->>transport.is.null,payload->>transport.neq.adms')
    .order('created_at', { ascending: true })
    .limit(10);

  if (error) throw error;
  if (!commands || commands.length === 0) return;

  for (const cmd of commands) {
    if (cmd.payload?.transport === 'adms') continue;
    if (['add_user', 'delete_user', 'sync_users'].includes(cmd.command_type) && cmd.payload?.transport !== 'lan') continue;

    const machineId  = cmd.devices?.machine_id;
    const deviceName = cmd.devices?.name || `Device ${cmd.device_id}`;

    if (!machineId) {
      await markCommand(cmd.id, 'failed', 'Machine not found for this device');
      continue;
    }

    // Only the worker that atomically claims a pending command may execute it.
    const { data: claimed, error: claimError } = await supabase.from('device_commands')
      .update({ status: 'processing' }).eq('id', cmd.id).eq('status', 'pending').select('id');
    if (claimError) throw claimError;
    if (!claimed?.length) continue;
    logger.info(`Processing command: ${cmd.command_type} on ${deviceName}`);

    try {
      let result = '';

      switch (cmd.command_type) {

        case 'sync':
        case 'sync_attendance': {
          const { syncAttendance } = require('./sync-service');
          const startDate = cmd.payload?.startDate;
          const endDate = cmd.payload?.endDate;
          const count = await syncAttendance(zkManager, machineId, cmd.device_id, startDate, endDate);
          result = `Synced ${count} new records`;
          await logSync(cmd.device_id, deviceName, 'sync_attendance', count, 'success', result);
          break;
        }

        case 'export_attlog': {
          // Live pull of the raw device log for a downloadable file.
          // One pull only: format the file from it AND persist to raw_punches.
          const { toLocalISOString, _insertPunchBatch } = require('./sync-service');
          const p = cmd.payload || {};

          let rawLogs = await zkManager.getAttendances(machineId);
          rawLogs = rawLogs || [];

          if (p.startDate && p.endDate) {
            const start = new Date(`${p.startDate}T00:00:00`);
            const end = new Date(`${p.endDate}T23:59:59`);
            rawLogs = rawLogs.filter(l => {
              const t = new Date(l.recordTime || l.timestamp || 0);
              return t >= start && t <= end;
            });
          }

          // Persist to raw_punches so the DB stays current (_insertPunchBatch
          // does its own field mapping + dedup upsert)
          try {
            await _insertPunchBatch(rawLogs, cmd.device_id);
          } catch (e) {
            logger.warn(`export_attlog: persist to raw_punches failed: ${e.message}`);
          }

          const rows = rawLogs.map(l => ({
            enroll_number: parseInt(l.deviceUserId || l.userId || l.uid || 0, 10),
            punch_time: toLocalISOString(l.recordTime || l.timestamp || null),
            verify_mode: l.type ?? l.verifyMode ?? 0,
          })).filter(r => r.enroll_number > 0 && r.punch_time && r.punch_time !== 'Invalid date');

          rows.sort((a, b) => (a.punch_time < b.punch_time ? -1 : a.punch_time > b.punch_time ? 1 : 0));

          result = JSON.stringify({
            count: rows.length,
            pulled_at: new Date().toISOString(),
            punches: rows,
          });
          await logSync(cmd.device_id, deviceName, 'export_attlog', rows.length, 'success',
            `Pulled ${rows.length} punch(es) from device for download`);
          break;
        }

        case 'sync_users': {
          const { syncUsers } = require('./sync-service');
          const count = await syncUsers(zkManager, machineId, cmd.device_id);
          result = `Synced ${count} users`;
          await logSync(cmd.device_id, deviceName, 'sync_users', count, 'success', result);
          break;
        }

        case 'add_user': {
          const p = cmd.payload || {};

          // ── Slot assignment: agent owns all slot decisions ─────────────────
          // 1. Check if user already exists on this device (re-enrollment / privilege update)
          const allUsers = await zkManager.getUsers(machineId);
          const existingUser = allUsers.find(user => Number(user.userId) === Number(p.enroll_number));

          let deviceUid;
          if (existingUser?.uid) {
            // Re-enrollment: reuse existing slot
            deviceUid = existingUser.uid;
            logger.info(`Re-enrolling user ${p.enroll_number} in existing slot ${deviceUid} on ${deviceName}`);
          } else {
            // New enrollment: find the lowest available slot
            const usedUids = new Set(allUsers.map(u => parseInt(u.uid)));
            // Find the lowest positive slot not already occupied
            deviceUid = 1;
            while (usedUids.has(deviceUid)) deviceUid++;
            logger.info(`Assigning new slot ${deviceUid} to user ${p.enroll_number} on ${deviceName}`);
          }

          // Call the device
          await zkManager.setUser(
            machineId,
            deviceUid,
            String(p.enroll_number),
            p.name || 'Unknown',
            p.password || '',
            parseInt(p.privilege || 0, 10),
            parseInt(p.cardNumber || 0, 10)
          );

          // After physical confirmation: upsert into device_users
          await supabase.from('device_users').upsert({
            device_id: cmd.device_id,
            enroll_number: parseInt(p.enroll_number),
            device_uid: deviceUid,
            name: p.name || 'Unknown',
            privilege: p.privilege || 0,
            card_number: p.cardNumber ? String(p.cardNumber) : '0',
            synced_at: new Date().toISOString(),
          }, { onConflict: 'device_id,enroll_number' });

          result = `Enrolled user ${p.name} (Enroll: ${p.enroll_number}, Slot: ${deviceUid}, Privilege: ${p.privilege})`;
          await logSync(cmd.device_id, deviceName, 'add_user', 1, 'success', result);
          break;
        }

        case 'delete_user': {
          const p = cmd.payload || {};
          const enrollNumber = parseInt(p.enroll_number);

          // ── Always resolve device_uid from device_users table ────────────
          // Never trust the payload uid — the agent is the source of truth for slots.
          const liveUsers = await zkManager.getUsers(machineId);
          const userRow = liveUsers.find(user => Number(user.userId) === enrollNumber);

          if (!userRow?.uid) {
            const msg = `User ${enrollNumber} is not enrolled on the selected device`;
            await markCommand(cmd.id, 'failed', msg);
            continue;
          }

          const deviceUid = userRow.uid;
          await zkManager.deleteUser(machineId, deviceUid);

          // Physical deletion confirmed — now safe to remove from device_users
          await supabase
            .from('device_users')
            .delete()
            .eq('device_id', cmd.device_id)
            .eq('enroll_number', enrollNumber);

          result = `Deleted user ${enrollNumber} (Slot: ${deviceUid}) from ${deviceName}`;
          await logSync(cmd.device_id, deviceName, 'delete_user', 1, 'success', result);
          break;
        }

        case 'clear_logs': {
          // Never wipe the device before every punch on it is safely stored.
          // The device is locked meanwhile so a punch made during the sync can't be wiped.
          const { syncAttendance } = require('./sync-service');
          await zkManager.setDeviceEnabled(machineId, false);
          try {
            await syncAttendance(zkManager, machineId, cmd.device_id);
            await zkManager.clearAttendanceLog(machineId);
          } finally {
            try { await zkManager.setDeviceEnabled(machineId, true); } catch (e) {
              logger.error(`Could not unlock ${deviceName} after clearing logs — restart it: ${e.message}`);
            }
          }
          result = 'Attendance logs cleared on device';
          await logSync(cmd.device_id, deviceName, 'clear_logs', 0, 'success', result);
          break;
        }

        case 'restart': {
          await zkManager.restartDevice(machineId);
          result = 'Restart command sent';
          await logSync(cmd.device_id, deviceName, 'restart', 0, 'success', result);
          break;
        }

        case 'sync_time': {
          await zkManager.setTime(machineId);
          result = `Device time synced to server: ${new Date().toISOString()}`;
          await logSync(cmd.device_id, deviceName, 'sync_time', 0, 'success', result);
          break;
        }

        case 'get_info': {
          const info = await zkManager.getInfo(machineId);
          result = JSON.stringify(info);

          if (info) {
            await supabase.from('devices').update({
              serial_number: info.serialNumber || null,
              firmware:      info.firmwareVersion || null,
              mac_address:   info.mac || null,
            }).eq('id', cmd.device_id);
          }
          break;
        }

        default:
          result = `Unknown command type: ${cmd.command_type}`;
          await markCommand(cmd.id, 'failed', result);
          continue;
      }

      await markCommand(cmd.id, 'completed', result);
      await updateDeviceStatus(cmd.device_id, 'connected');
      logger.success(`Command completed: ${cmd.command_type} → ${result}`);

    } catch (err) {
      const errMsg = err?.message || (typeof err === 'object' ? JSON.stringify(err) : String(err));
      await markCommand(cmd.id, 'failed', errMsg);
      await logSync(cmd.device_id, deviceName, cmd.command_type, 0, 'error', errMsg);
      await updateDeviceStatus(cmd.device_id, 'disconnected');
      logger.error(`Command failed: ${cmd.command_type} → ${errMsg}`);
    } finally {
      await zkManager.disconnect(machineId);
    }
  }
}

async function markCommand(commandId, status, result = null) {
  const update = { status };
  if (result) update.result = result;
  if (status === 'completed' || status === 'failed') {
    update.executed_at = new Date().toISOString();
  }
  const { error } = await supabase
    .from('device_commands')
    .update(update)
    .eq('id', commandId);
  if (error) throw error;
}

module.exports = { processCommands };
