/**
 * AttendX — Direct Attlog Download from ZKTeco Device
 *
 * Connects to a ZKTeco / ESSL device over TCP on the local network,
 * fetches all attendance records, and returns them as a downloadable
 * attlog.dat text file (tab-separated, same format the machine's USB export uses).
 *
 * Format per line:
 *   enrollNumber\tYYYY-MM-DD HH:MM:SS\tverifyMode\tstate\r\n
 */

const ZKLib   = require('node-zklib');
const { supabase } = require('../config/supabase');

const CONNECTION_TIMEOUT_MS = 12000;

/**
 * Zero-pad a number to 2 digits.
 */
function pad2(n) { return String(n).padStart(2, '0'); }

/**
 * Format a Date object as 'YYYY-MM-DD HH:MM:SS'.
 */
function formatDateTime(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ` +
         `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/**
 * Connect to a ZKTeco device, download all attendance logs, and return
 * an attlog.dat text buffer.
 *
 * @param {string} ip
 * @param {number} port
 * @returns {Promise<{ buffer: Buffer, count: number }>}
 */
async function fetchAttlogFromDevice(ip, port = 4370) {
  const zk = new ZKLib(ip, port, CONNECTION_TIMEOUT_MS, 4096);

  try {
    await zk.createSocket();
    await zk.getInfo();

    const result = await zk.getAttendances();
    const records = result?.data || result || [];

    if (!Array.isArray(records) || records.length === 0) {
      await zk.disconnect();
      return { buffer: Buffer.from(''), count: 0 };
    }

    // Build attlog.dat content — one record per line
    const lines = [];
    for (const r of records) {
      // node-zklib returns { deviceUserId, recordTime, verifyType, ... }
      const enroll = r.deviceUserId ?? r.uid ?? r.enrollNumber ?? r.id;
      const rawTime = r.recordTime ?? r.timestamp ?? r.time;
      const verify  = r.verifyType  ?? r.verify_mode ?? 0;
      const state   = r.state ?? 0;

      if (!enroll) continue;

      let timeStr;
      if (rawTime instanceof Date) {
        timeStr = formatDateTime(rawTime);
      } else if (typeof rawTime === 'string') {
        timeStr = rawTime.replace('T', ' ').slice(0, 19);
      } else if (typeof rawTime === 'number') {
        timeStr = formatDateTime(new Date(rawTime));
      }

      if (!timeStr) continue;
      lines.push(`${enroll}\t${timeStr}\t${verify}\t${state}`);
    }

    await zk.disconnect();

    const content = lines.join('\r\n') + (lines.length > 0 ? '\r\n' : '');
    return { buffer: Buffer.from(content, 'utf8'), count: lines.length };
  } catch (err) {
    try { await zk.disconnect(); } catch (_) {}
    throw err;
  }
}

/**
 * GET /api/devices/:id/download-attlog
 *
 * Streams the attlog.dat file for the specified device directly to the browser.
 */
exports.downloadAttlog = async (req, res) => {
  const { id } = req.params;

  // 1. Fetch device from DB
  const { data: device, error: dbErr } = await supabase
    .from('devices')
    .select('id, name, ip_address, port')
    .eq('id', id)
    .single();

  if (dbErr || !device) {
    return res.status(404).json({ success: false, error: 'Device not found' });
  }

  if (!device.ip_address) {
    return res.status(400).json({ success: false, error: `Device "${device.name}" has no IP address configured.` });
  }

  const port = Number(device.port) || 4370;

  // 2. Connect and fetch
  let result;
  try {
    result = await fetchAttlogFromDevice(device.ip_address, port);
  } catch (err) {
    const msg = err.message || String(err);
    if (msg.includes('ECONNREFUSED'))  return res.status(502).json({ success: false, error: `Cannot reach ${device.name} at ${device.ip_address}:${port} — connection refused.` });
    if (msg.includes('ETIMEDOUT') || msg.includes('TIMEOUT')) return res.status(502).json({ success: false, error: `Connection to ${device.name} timed out. Check that the machine is online.` });
    return res.status(502).json({ success: false, error: `Failed to connect to device: ${msg}` });
  }

  if (result.count === 0) {
    return res.status(200).json({ success: true, message: 'No attendance records found on this device.', count: 0 });
  }

  // 3. Stream as downloadable file
  const safeDeviceName = device.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `attlog_${safeDeviceName}_${dateStamp}.dat`;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', result.buffer.length);
  res.setHeader('X-Record-Count', result.count);
  res.send(result.buffer);
};
