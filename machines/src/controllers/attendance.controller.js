const { supabase } = require('../config/supabase');
const { arrivalLateness, recomputeRange } = require('../services/attendance-calc');
const { fetchAll } = require('../utils/attendance-utils');
const { validateRange } = require('../utils/date-range');

function monthBounds(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    const error = new Error('Invalid month: expected YYYY-MM');
    error.status = 400;
    throw error;
  }
  const [year, number] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${days}` };
}

// Helper to normalise status strings case-insensitively
function normaliseStatus(raw) {
  if (!raw) return 'none';
  const s = raw.toLowerCase().trim();
  if (s === 'present' || s === 'present (no out)') return 'present';
  if (s === 'half day' || s === 'half-day' || s === 'halfday') return 'half-day';
  if (s === 'absent') return 'absent';
  return 'none';
}

// Get daily attendance roster
exports.getDailyAttendance = async (req, res) => {
  try {
    const { work_date } = req.query;

    if (!work_date) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: work_date (YYYY-MM-DD)'
      });
    }

    const { data, error } = await supabase
      .from('daily_attendance')
      .select('*')
      .eq('work_date', work_date)
      .order('enroll_number');

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      date: work_date,
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// Get attendance for employee
exports.getEmployeeAttendance = async (req, res) => {
  try {
    const { enroll_number } = req.params;
    const { month } = req.query;

    let query = supabase
      .from('daily_attendance')
      .select('*')
      .eq('enroll_number', enroll_number)
      .order('work_date', { ascending: false });

    if (month) {
      const { start: startDate, end: endDate } = monthBounds(month);
      query = query.gte('work_date', startDate).lte('work_date', endDate);
    }

    const { data, error } = await query;

    if (error) throw error;

    // Calculate stats
    const stats = {
      total_days: data.length,
      present: data.filter(d => normaliseStatus(d.status) === 'present').length,
      half_days: data.filter(d => normaliseStatus(d.status) === 'half-day').length,
      absent: data.filter(d => normaliseStatus(d.status) === 'absent').length,
      late: data.filter(d => d.is_late).length,
      avg_hours: (data.length ? data.reduce((sum, d) => sum + Number(d.total_hours || 0), 0) / data.length : 0).toFixed(2)
    };

    res.json({
      success: true,
      enroll_number,
      stats,
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// Get raw punches
exports.getRawPunches = async (req, res) => {
  try {
    const { enroll_number, work_date, device_id, from, to } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 500);

    // Date range export (File → Export → Raw punch log): every punch, read in pages.
    if (from || to) {
      validateRange(from, to); // throws a 400 for bad dates
      if ((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000 > 62) {
        return res.status(400).json({ success: false, error: 'Choose at most 62 days at a time' });
      }
      const rows = await fetchAll(() => {
        let q = supabase.from('raw_punches').select('*')
          .gte('punch_time', `${from} 00:00:00`).lte('punch_time', `${to} 23:59:59`)
          .order('punch_time', { ascending: true }).order('id', { ascending: true });
        if (enroll_number) q = q.eq('enroll_number', enroll_number);
        if (device_id) q = q.eq('device_id', device_id);
        return q;
      });
      return res.json({ success: true, count: rows.length, data: rows });
    }

    let query = supabase
      .from('raw_punches')
      .select('*')
      .order('punch_time', { ascending: false });

    if (enroll_number) query = query.eq('enroll_number', enroll_number);
    if (work_date) {
      // Filter by date using timestamp range
      const startTime = `${work_date} 00:00:00`;
      const endTime = `${work_date} 23:59:59`;
      query = query.gte('punch_time', startTime).lte('punch_time', endTime);
    }
    if (device_id) query = query.eq('device_id', device_id);

    const { data, error } = await query.limit(limit);

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// ─── Attlog export (live pull from the physical device) ────────────────────
// Flow: POST queues an `export_attlog` command → the agent connects to the
// device over LAN, runs getAttendances(), and writes the raw log into the
// command's `result` as JSON → GET streams it back as a downloadable file.

const ATTLOG_SCOPE_RE = /[^a-z0-9]+/gi;

// Queue a live attlog pull for one device
exports.requestAttlogExport = async (req, res) => {
  try {
    const { deviceId, startDate, endDate } = req.body;
    if (startDate || endDate) validateRange(startDate, endDate);

    if (!deviceId) {
      return res.status(400).json({ success: false, error: 'Missing required field: deviceId' });
    }

    const { data: device, error: devErr } = await supabase
      .from('devices')
      .select('id, name, is_active')
      .eq('id', deviceId)
      .single();

    if (devErr || !device) {
      return res.status(404).json({ success: false, error: 'Device not found' });
    }
    if (!device.is_active) {
      return res.status(400).json({ success: false, error: `${device.name} is inactive` });
    }

    const { data: cmd, error: cmdErr } = await supabase
      .from('device_commands')
      .insert({
        device_id: deviceId,
        command_type: 'export_attlog',
        status: 'pending',
        priority: 7,
        payload: { transport: 'lan', startDate: startDate || null, endDate: endDate || null },
      })
      .select('id')
      .single();

    if (cmdErr) throw cmdErr;

    res.json({
      success: true,
      commandId: cmd.id,
      message: `Queued — the agent is pulling the log from ${device.name}.`,
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// Poll the status of a queued attlog pull
exports.getAttlogExportStatus = async (req, res) => {
  try {
    const { commandId } = req.params;
    const { data: cmd, error } = await supabase
      .from('device_commands')
      .select('id, command_type, status, result')
      .eq('id', commandId)
      .single();

    if (error || !cmd || cmd.command_type !== 'export_attlog') {
      return res.status(404).json({ success: false, error: 'Export request not found' });
    }

    let count;
    if (cmd.status === 'completed') {
      try { count = JSON.parse(cmd.result || '{}').count; } catch { /* ignore */ }
    }

    res.json({
      success: true,
      status: cmd.status,
      count,
      error: cmd.status === 'failed' ? (cmd.result || 'Pull failed on the agent') : undefined,
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// Download the pulled attlog as a file (CSV or ZKTeco attlog.dat)
exports.getAttlogExport = async (req, res) => {
  try {
    const { commandId } = req.params;
    const format = String(req.query.format || 'dat').toLowerCase();

    if (!['csv', 'dat'].includes(format)) {
      return res.status(400).json({ success: false, error: "Invalid format. Use 'csv' or 'dat'." });
    }

    const { data: cmd, error } = await supabase
      .from('device_commands')
      .select('id, command_type, status, result, payload, devices(name)')
      .eq('id', commandId)
      .single();

    if (error || !cmd || cmd.command_type !== 'export_attlog') {
      return res.status(404).json({ success: false, error: 'Export request not found' });
    }
    if (cmd.status === 'pending' || cmd.status === 'processing') {
      return res.status(202).json({ success: true, status: cmd.status });
    }
    if (cmd.status !== 'completed') {
      return res.status(400).json({ success: false, error: cmd.result || 'Pull failed on the agent' });
    }

    let parsed;
    try { parsed = JSON.parse(cmd.result || '{}'); } catch { parsed = {}; }
    const punches = Array.isArray(parsed.punches) ? parsed.punches : [];

    const { data: emps } = await supabase.from('employees').select('enroll_number, name');
    const nameByEnroll = Object.fromEntries((emps || []).map(e => [e.enroll_number, e.name]));

    const fmtTime = (t) => String(t).replace('T', ' ').slice(0, 19);

    let body;
    let contentType;
    let ext;

    if (format === 'dat') {
      // ZKTeco attlog.dat: PIN <TAB> DateTime <TAB> Status <TAB> VerifyMode <TAB> WorkCode <TAB> Reserved
      body = punches
        .map(p => [p.enroll_number, fmtTime(p.punch_time), 0, p.verify_mode ?? 0, 0, 0].join('\t'))
        .join('\r\n');
      if (punches.length) body += '\r\n';
      contentType = 'text/plain; charset=utf-8';
      ext = 'dat';
    } else {
      const esc = (v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = 'enroll_number,name,punch_time,verify_mode';
      const lines = punches.map(p => [
        p.enroll_number,
        esc(nameByEnroll[p.enroll_number] || ''),
        fmtTime(p.punch_time),
        p.verify_mode ?? 0,
      ].join(','));
      body = [header, ...lines].join('\r\n') + '\r\n';
      contentType = 'text/csv; charset=utf-8';
      ext = 'csv';
    }

    const scope = String(cmd.devices?.name || 'device').replace(ATTLOG_SCOPE_RE, '-').toLowerCase();
    const stamp = (parsed.pulled_at || new Date().toISOString()).slice(0, 10);
    const filename = `attlog_${scope}_${stamp}.${ext}`;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Punch-Count', String(punches.length));
    res.send(body);
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// Add manual punch
exports.addManualPunch = async (req, res) => {
  try {
    const { enroll_number, punch_time, device_id, reason } = req.body;

    if (!enroll_number || !punch_time || !device_id) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: enroll_number, punch_time, device_id'
      });
    }

    const { data, error } = await supabase
      .from('raw_punches')
      .insert({
        enroll_number,
        punch_time,
        device_id,
        source: 'manual',
        added_by: req.user?.email || req.user?.id || 'admin',
        reason
      })
      .select()
      .single();

    if (error) throw error;

    res.status(201).json({
      success: true,
      message: 'Manual punch added successfully',
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// Upsert a single day's attendance status for an employee (direct edit, not a punch)
exports.upsertDailyAttendance = async (req, res) => {
  try {
    let { enroll_number, work_date, status, in_time, out_time, total_hours, is_late, discard_overtime } = req.body;

    if (!enroll_number || !work_date || !status) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: enroll_number, work_date, status'
      });
    }

    const validStatuses = ['present', 'absent', 'half-day'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        error: `Invalid status. Must be one of: ${validStatuses.join(', ')}`
      });
    }

    // Calculate the late flag for entered punch times while keeping the chosen status.
    let lateBy;
    if (in_time && status !== 'absent' && is_late === undefined) {
      const [rulesRes, employeeRes] = await Promise.all([
        supabase.from('attendance_rules').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle(),
        supabase.from('employees').select('primary_device_id').eq('enroll_number', enroll_number).eq('is_deleted', false).maybeSingle(),
      ]);
      if (rulesRes.error) throw rulesRes.error;
      if (employeeRes.error) throw employeeRes.error;
      const rules = rulesRes.data || {};
      let device;
      if (employeeRes.data?.primary_device_id) {
        const result = await supabase.from('devices').select('*').eq('id', employeeRes.data.primary_device_id).maybeSingle();
        if (result.error) throw result.error;
        device = result.data;
      }
      const shift = device?.shift_start || rules.shift_start || rules.late_arrival_time || '09:00:00';
      const lateness = arrivalLateness(in_time, shift, rules.grace_period_minutes ?? rules.grace_period_mins ?? 15, device?.late_after);
      is_late = lateness.isLate;
      lateBy = lateness.lateBy;
    }

    // Check existing record for modification history
    const { data: existing } = await supabase
      .from('daily_attendance')
      .select('*')
      .eq('enroll_number', enroll_number)
      .eq('work_date', work_date)
      .single();

    let newHistory = [];
    // A day entered by hand is always protected from automatic recalculation.
    let isModified = !existing;

    if (existing) {
      if (
        existing.status !== status ||
        (existing.in_time || '') !== (in_time || '') ||
        (existing.out_time || '') !== (out_time || '') ||
        existing.total_hours !== (total_hours ?? 0) ||
        existing.is_late !== (is_late ?? false)
      ) {
        newHistory = Array.isArray(existing.modification_history) ? [...existing.modification_history] : [];
        newHistory.push({
          status: existing.status,
          in_time: existing.in_time,
          out_time: existing.out_time,
          total_hours: existing.total_hours,
          is_late: existing.is_late,
          late_by_mins: existing.late_by_mins,
          modified_at: new Date().toISOString()
        });
        isModified = true;
      } else {
        newHistory = existing.modification_history || [];
        isModified = existing.is_modified || false;
      }
    }

    const { data, error } = await supabase
      .from('daily_attendance')
      .upsert(
        {
          enroll_number,
          work_date,
          status,
          in_time: in_time || null,
          out_time: out_time || null,
          total_hours: total_hours ?? 0,
          is_late: is_late ?? false,
          late_by_mins: lateBy ?? (is_late ? existing?.late_by_mins ?? 0 : 0),
          discard_overtime: discard_overtime ?? false,
          is_modified: isModified,
          modification_history: newHistory,
          computed_at: new Date().toISOString()
        },
        { onConflict: 'work_date, enroll_number' }
      )
      .select()
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: 'Attendance updated successfully',
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// Every employee's daily attendance for a date range, in one request (attendance grid).
// GET /api/attendance/range?start=YYYY-MM-DD&end=YYYY-MM-DD
exports.getAttendanceRange = async (req, res) => {
  try {
    const { start, end } = req.query;
    if (!start || !end) return res.status(400).json({ success: false, error: 'Missing start or end (YYYY-MM-DD)' });
    validateRange(start, end);
    const data = await fetchAll(() => supabase
      .from('daily_attendance')
      .select('id, enroll_number, work_date, in_time, out_time, total_hours, status, is_late, late_by_mins, is_modified, modification_history, discard_overtime')
      .gte('work_date', start)
      .lte('work_date', end)
      .order('work_date')
      .order('id'));
    res.json({ success: true, start, end, count: data.length, data });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// Get attendance summary for month
exports.getMonthSummary = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month (YYYY-MM)'
      });
    }

    const bounds = monthBounds(month);
    const data = await fetchAll(() => supabase
      .from('daily_attendance')
      .select('id, enroll_number, status, is_late')
      .gte('work_date', bounds.start)
      .lte('work_date', bounds.end)
      .order('enroll_number')
      .order('id'));

    // Group by enrollment number and calculate stats
    const summary = {};
    data.forEach(record => {
      if (!summary[record.enroll_number]) {
        summary[record.enroll_number] = {
          present: 0,
          half_days: 0,
          absent: 0,
          late: 0
        };
      }
      const status = normaliseStatus(record.status);
      if (status === 'present') summary[record.enroll_number].present++;
      if (status === 'half-day') summary[record.enroll_number].half_days++;
      if (status === 'absent') summary[record.enroll_number].absent++;
      if (record.is_late) summary[record.enroll_number].late++;
    });

    res.json({
      success: true,
      month,
      summary
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

// Queue manual sync for date range
exports.syncAttendanceRange = async (req, res) => {
  try {
    const { startDate, endDate, deviceId, deviceIds } = req.body;
    validateRange(startDate, endDate);

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: startDate, endDate'
      });
    }

    // Get active devices, optionally scoped to a single machine or list of machines
    let devicesQuery = supabase
      .from('devices')
      .select('id, name, ip_address, status')
      .eq('is_active', true);

    if (Array.isArray(deviceIds) && deviceIds.length > 0) {
      devicesQuery = devicesQuery.in('id', deviceIds);
    } else if (deviceId) {
      devicesQuery = devicesQuery.eq('id', deviceId);
    }

    const { data: devices, error: devError } = await devicesQuery;

    if (devError) throw devError;

    if (devices.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Device not found or not active'
      });
    }

    // Queue sync command for each active device
    const commands = devices.map(device => ({
      device_id: device.id,
      command_type: 'sync_attendance',
      status: 'pending',
      payload: { startDate, endDate, transport: 'lan' }
    }));

    let queuedCommands = [];
    if (commands.length > 0) {
      const { data, error: cmdError } = await supabase
        .from('device_commands')
        .insert(commands)
        .select('id, device_id');
      if (cmdError) throw cmdError;
      queuedCommands = data;
    }

    res.json({
      success: true,
      message: `Sync queued for ${devices.length} active devices between ${startDate} and ${endDate}`,
      deviceCount: devices.length,
      commands: queuedCommands
    });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message
    });
  }
};

exports.getSyncStatus = async (req, res) => {
  try {
    const { data, error } = await supabase.from('device_commands')
      .select('id, device_id, status, result')
      .eq('id', req.params.commandId)
      .eq('command_type', 'sync_attendance')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Sync command not found' });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// Rewind attendance to a previous state
exports.rewindAttendance = async (req, res) => {
  try {
    const { enroll_number, work_date } = req.body;

    if (!enroll_number || !work_date) {
      return res.status(400).json({ success: false, error: 'Missing enroll_number or work_date' });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('daily_attendance')
      .select('*')
      .eq('enroll_number', enroll_number)
      .eq('work_date', work_date)
      .single();

    if (fetchErr || !existing) {
      return res.status(404).json({ success: false, error: 'Record not found' });
    }

    const history = Array.isArray(existing.modification_history) ? [...existing.modification_history] : [];
    
    if (history.length === 0) {
      return res.status(400).json({ success: false, error: 'No history to rewind to' });
    }

    // Pop the last state
    const previousState = history.pop();
    const isModified = history.length > 0;

    const { data, error } = await supabase
      .from('daily_attendance')
      .update({
        status: previousState.status,
        in_time: previousState.in_time,
        out_time: previousState.out_time,
        total_hours: previousState.total_hours,
        is_late: previousState.is_late,
        late_by_mins: previousState.late_by_mins ?? 0,
        is_modified: isModified,
        modification_history: history,
        computed_at: new Date().toISOString()
      })
      .eq('enroll_number', enroll_number)
      .eq('work_date', work_date)
      .select()
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: 'Attendance rewound successfully',
      data
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};

// ─── Recompute daily_attendance from raw_punches ───────────────────────────
// Whole range is loaded once (see services/attendance-calc.js). Future dates are skipped.
exports.recomputeAttendanceRange = async (req, res) => {
  try {
    const { startDate, endDate, dry_run } = req.body;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, error: 'Missing startDate or endDate' });
    }
    validateRange(startDate, endDate);
    const { dates, rows, preview } = await recomputeRange(startDate, endDate, { dryRun: !!dry_run });
    if (dry_run) return res.json({ success: true, dry_run: true, datesProcessed: dates, rowsUpdated: rows, data: preview });
    res.json({
      success: true,
      message: `Recomputed attendance for ${dates} day(s) — ${rows} records updated.`,
      datesProcessed: dates,
      rowsUpdated: rows,
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
};
