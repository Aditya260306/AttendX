const { supabase } = require('../config/supabase');
const { pick } = require('../utils/attendance-utils');

const validLateAfter = (value) => value == null || (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value));

function sendDeviceSaveError(res, error) {
  if (error.code === 'PGRST204' && error.message?.includes('late_after')) {
    return res.status(503).json({ success: false, error: 'Device late cutoffs require database update 009.' });
  }
  if (error.code === '23514' && error.message?.includes('late_after')) {
    return res.status(400).json({ success: false, error: 'Mark late after must be at or after the reporting time.' });
  }
  return res.status(500).json({ success: false, error: error.message });
}

// Get all devices
exports.getAllDevices = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('devices')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get device by ID
exports.getDeviceById = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('devices')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Device not found' });

    res.json({
      success: true,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Create new device
exports.createDevice = async (req, res) => {
  try {
    const { machine_id, name, ip_address, port } = req.body;
    if (!validLateAfter(req.body.late_after)) {
      return res.status(400).json({ success: false, error: 'Enter a valid late cutoff (HH:MM).' });
    }

    // Validate required fields
    if (!machine_id || !name || !ip_address) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: machine_id, name, ip_address'
      });
    }

    // Validate IP address format
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (!ipRegex.test(ip_address)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid IP address format'
      });
    }

    // Validate port
    const portNum = port || 4370;
    if (portNum < 1 || portNum > 65535) {
      return res.status(400).json({
        success: false,
        error: 'Invalid port number (must be 1-65535)'
      });
    }

    const { data, error } = await supabase
      .from('devices')
      .insert({
        machine_id,
        name,
        ip_address,
        port: portNum,
        model: req.body.model || null,
        serial_number: req.body.serial_number || null,
        firmware: req.body.firmware || null,
        mac_address: req.body.mac_address || null,
        device_group: req.body.device_group || null,
        shift_start: req.body.shift_start || null,
        shift_end: req.body.shift_end || null,
        ...(req.body.late_after ? { late_after: req.body.late_after } : {}),
        // Only sent when set, so this still works before database/008 adds the column.
        ...(req.body.overtime_enabled === false ? { overtime_enabled: false } : {}),
        status: 'disconnected',
        is_active: true
      })
      .select()
      .single();

    if (error) throw error;

    res.status(201).json({
      success: true,
      message: 'Device created successfully',
      data
    });
  } catch (err) {
    return sendDeviceSaveError(res, err);
  }
};

// Update device
exports.updateDevice = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = pick(req.body, ['name', 'ip_address', 'port', 'machine_id', 'serial_number', 'firmware',
      'mac_address', 'model', 'device_group', 'is_active', 'shift_start', 'shift_end', 'overtime_enabled', 'late_after']);
    if (!validLateAfter(updates.late_after)) {
      return res.status(400).json({ success: false, error: 'Enter a valid late cutoff (HH:MM).' });
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, error: 'No editable fields provided' });
    }

    // Validate IP if provided
    if (updates.ip_address) {
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      if (!ipRegex.test(updates.ip_address)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid IP address format'
        });
      }
    }

    const { data, error } = await supabase
      .from('devices')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: 'Device updated successfully',
      data
    });
  } catch (err) {
    return sendDeviceSaveError(res, err);
  }
};

// Delete device (soft delete)
exports.deleteDevice = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('devices')
      .update({ is_active: false })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: 'Device deleted successfully',
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get device users
exports.getDeviceUsers = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('device_users')
      .select('*')
      .eq('device_id', id)
      .order('enroll_number');

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get device status
exports.getDeviceStatus = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('devices')
      .select('id, name, status, last_seen, last_sync')
      .eq('id', id)
      .single();

    if (error) throw error;

    res.json({
      success: true,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Queue command to device
exports.queueCommand = async (req, res) => {
  try {
    const { id } = req.params;
    const { command_type, payload, priority } = req.body;

    if (!command_type) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: command_type'
      });
    }

    const { data, error } = await supabase
      .from('device_commands')
      .insert({
        device_id: id,
        command_type,
        payload: { ...(payload || {}), transport: payload?.transport || 'lan' },
        priority: priority || 5,
        status: 'pending'
      })
      .select()
      .single();

    if (error) throw error;

    res.status(201).json({
      success: true,
      message: 'Command queued successfully',
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get device commands
exports.getDeviceCommands = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.query;

    let query = supabase
      .from('device_commands')
      .select('*')
      .eq('device_id', id)
      .order('created_at', { ascending: false });

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

const { parseBackupFile } = require('../utils/backup-parser');

// Preview backup file without importing
exports.previewBackupFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No backup file uploaded' });
    }

    const result = parseBackupFile(req.file.buffer);

    // If it's an encrypted ZK backup or unsupported format, return friendly error
    if (result.error) {
      return res.status(422).json({
        success: false,
        format: result.format,
        warning: result.warning,
        error: result.error,
        fileName: req.file.originalname,
        fileSize: req.file.size,
      });
    }

    const { records } = result;
    const distinctDates = [...new Set(records.map(r => r.punch_time.slice(0, 10)))].sort();
    const distinctEnrolls = [...new Set(records.map(r => r.enroll_number))].sort();

    res.json({
      success: true,
      format: result.format,
      fileName: req.file.originalname,
      fileSize: req.file.size,
      totalPunches: records.length,
      distinctDatesCount: distinctDates.length,
      distinctEmployeesCount: distinctEnrolls.length,
      dateRange: { start: distinctDates[0] || null, end: distinctDates[distinctDates.length - 1] || null },
      sampleRecords: records.slice(0, 100),
      records,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Upload & Import backup file into Supabase
exports.uploadBackupFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No backup file uploaded' });
    }

    const { device_id } = req.body;
    const result = parseBackupFile(req.file.buffer);

    // Propagate parser errors (e.g. encrypted backup)
    if (result.error) {
      return res.status(422).json({ success: false, format: result.format, error: result.error });
    }

    const { records } = result;

    if (records.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid attendance records found in the file.' });
    }

    const rows = records.map(r => ({
      enroll_number: r.enroll_number,
      punch_time: r.punch_time,
      device_id: device_id || null,
      verify_mode: r.verify_mode || 0,
      source: 'backup_upload',
    }));

    let insertedCount = 0;
    let errorCount = 0;
    const batchSize = 200;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      const { data, error } = await supabase
        .from('raw_punches')
        .upsert(batch, { onConflict: 'enroll_number,punch_time,device_id', ignoreDuplicates: true })
        .select();

      if (error) { errorCount += batch.length; }
      else if (data) { insertedCount += data.length; }
    }

    res.json({
      success: true,
      message: `Processed ${records.length} records — ${insertedCount} new punches inserted${errorCount > 0 ? `, ${errorCount} errors` : ''}.`,
      totalRecords: records.length,
      insertedCount,
      errorCount,
      format: result.format,
      fileName: req.file.originalname,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};
