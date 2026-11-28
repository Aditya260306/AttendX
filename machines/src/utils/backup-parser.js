/**
 * AttendX — ESSL / ZKTeco Attendance Import Parser
 * 
 * Supported Formats:
 * 1. ZKTeco attlog.dat / attlog.txt  (tab-separated text exported from ZKTime/BioTime)
 *    Format: EnrollNumber\tDateTime\tVerifyMode\tInOut\n
 *    Example: "102\t2026-08-01 09:03:40\t0\t0"
 *
 * 2. ESSL SmartOffice CSV Export
 *    Format: EnrollNumber,DateTime,VerifyMode,InOut
 *    Example: "102,2026-08-01 09:03:40,0,0"
 *
 * 3. ZKTeco USB attlog.dat binary format (16-byte records from device direct download)
 *    Format: [uid: 2B LE][?? 2B][ time: 4B LE encoded][ ... 8B padding]
 *
 * NOTE: backupdata.dat is a ZKTeco proprietary encrypted archive and CANNOT be
 *       parsed directly. Use ZKTime/BioTime software to export attlog.dat from it.
 */

const SUPPORTED_EXTENSIONS = ['.dat', '.txt', '.csv', '.log'];
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50MB

/**
 * Decode the ZKTeco 4-byte compressed timestamp to a date string.
 * @param {number} time - 4-byte unsigned integer from device memory
 * @returns {string} 'YYYY-MM-DD HH:MM:SS'
 */
function decodeZKTime(time) {
  const second = time % 60;         time = (time - second) / 60;
  const minute = time % 60;         time = (time - minute) / 60;
  const hour   = time % 24;         time = (time - hour)   / 24;
  const day    = (time % 31) + 1;   time = (time - (day - 1)) / 31;
  const month  = time % 12;         time = (time - month)  / 12;
  const year   = time + 2000;

  return [
    String(year),
    String(month + 1).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-') + ' ' + [
    String(hour).padStart(2, '0'),
    String(minute).padStart(2, '0'),
    String(second).padStart(2, '0'),
  ].join(':');
}

/**
 * Validate that a date string is a reasonable attendance date (year 2000–2035).
 */
function isValidPunchDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const year = parseInt(dateStr.slice(0, 4), 10);
  return year >= 2000 && year <= 2035;
}

/**
 * Parse ZKTeco attlog.dat text format.
 * Line format: "EnrollNumber\tDateTime\tVerifyMode\tInOut"
 * The delimiter can be tab, pipe, comma, or space.
 */
function parseTextFormat(text) {
  const records = [];
  const seenKeys = new Set();
  const lines = text.split(/\r?\n/);

  // Detect delimiter: prefer tab, fall back to comma then pipe
  let delim = '\t';
  if (lines.length > 0) {
    const firstDataLine = lines.find(l => /\d/.test(l)) || '';
    if (!firstDataLine.includes('\t')) {
      if (firstDataLine.includes(',')) delim = ',';
      else if (firstDataLine.includes('|')) delim = '|';
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.toLowerCase().startsWith('enroll')) continue;

    const parts = line.split(delim);
    if (parts.length < 2) continue;

    // Part 0: Enrollment Number
    const enrollStr = parts[0].trim();
    const enroll = parseInt(enrollStr, 10);
    if (isNaN(enroll) || enroll <= 0 || enroll > 9999999) continue;

    // Parts 1 (+2): Date & Time – some exports split date and time across two columns
    let punchTime = parts[1].trim();
    if (parts.length >= 3 && /^\d{2}:\d{2}/.test(parts[2].trim())) {
      punchTime = parts[1].trim() + ' ' + parts[2].trim();
    }

    // Normalize date string
    punchTime = punchTime
      .replace('T', ' ')          // ISO 8601 → space-separated
      .replace(/\s+/, ' ')        // collapse whitespace
      .slice(0, 19);              // trim to 'YYYY-MM-DD HH:MM:SS'

    if (!isValidPunchDate(punchTime)) continue;

    // Part 3 or 4: VerifyMode (optional)
    let verifyModeIdx = 3;
    // Some formats: EnrollNum, Date, Time, State, VerifyMode — adjust
    if (parts.length >= 4 && /^\d+$/.test(parts[2].trim()) && /^\d{2}:\d{2}/.test(parts[3]?.trim() || '')) {
      verifyModeIdx = 4;
    }
    const verifyMode = parseInt(parts[verifyModeIdx]?.trim() || '0', 10) || 0;

    const key = `${enroll}_${punchTime}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      records.push({ enroll_number: enroll, punch_time: punchTime, verify_mode: verifyMode });
    }
  }

  return records;
}

/**
 * Parse ZKTeco USB binary attlog.dat format (16-byte records).
 * Each record: [enroll: 2B LE][?? 2B][time: 4B LE ZKTime][state: 1B][verifyMode: 1B][??: 8B]
 */
function parseBinary16(buf) {
  const records = [];
  const seenKeys = new Set();
  const RECORD_SIZE = 16;

  for (let i = 0; i <= buf.length - RECORD_SIZE; i += RECORD_SIZE) {
    const enroll = buf.readUInt16LE(i);
    const timeVal = buf.readUInt32LE(i + 4);

    if (enroll <= 0 || enroll > 999999) continue;
    if (timeVal < 800000000 || timeVal > 2000000000) continue;

    const punchTime = decodeZKTime(timeVal);
    if (!isValidPunchDate(punchTime)) continue;

    const verifyMode = buf[i + 8] || 0;
    const key = `${enroll}_${punchTime}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      records.push({ enroll_number: enroll, punch_time: punchTime, verify_mode: verifyMode });
    }
  }

  return records;
}

/**
 * Detect whether a buffer is likely binary binary (has many non-printable bytes).
 * Returns true if more than 20% of the first 512 bytes are non-printable.
 */
function isBinaryBuffer(buf) {
  const sample = buf.subarray(0, Math.min(512, buf.length));
  let nonPrintable = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b < 0x09 || (b > 0x0d && b < 0x20)) nonPrintable++;
  }
  return nonPrintable / sample.length > 0.20;
}

/**
 * Detect if the file is a ZKTeco proprietary encrypted backup (backupdata.dat).
 * These start with "ZK format 1.0.0.0" and contain encrypted/obfuscated binary data.
 */
function isEncryptedZKBackup(buf) {
  const header = buf.subarray(0, 20).toString('ascii');
  return header.startsWith('ZK format');
}

/**
 * Main entry point — parse any supported backup file.
 * @param {Buffer} buf - raw file buffer
 * @returns {{ records: Array, format: string, warning: string|null }}
 */
function parseBackupFile(buf) {
  if (!Buffer.isBuffer(buf)) {
    buf = Buffer.from(String(buf), 'utf8');
  }

  // Check for encrypted ZKTeco backup archive first
  if (isEncryptedZKBackup(buf)) {
    return {
      records: [],
      format: 'ZK_ENCRYPTED_BACKUP',
      warning: 'ENCRYPTED_BACKUP',
      error: 'This is a ZKTeco proprietary encrypted backup (backupdata.dat). ' +
             'It cannot be parsed directly. Please export attlog.dat from your ' +
             'ZKTime/BioTime/ZKACCESS software and upload that instead.'
    };
  }

  // Check if it's binary or text
  if (isBinaryBuffer(buf)) {
    // Try 16-byte binary format (raw device download)
    const records = parseBinary16(buf);
    if (records.length > 0) {
      return { records, format: 'ZK_BINARY_16', warning: null };
    }
    return {
      records: [],
      format: 'UNKNOWN_BINARY',
      warning: null,
      error: 'Unrecognised binary format. Please export attlog.dat as text from your attendance management software.'
    };
  }

  // Text-based format — try parsing
  const text = buf.toString('utf8');
  const records = parseTextFormat(text);
  if (records.length > 0) {
    return { records, format: 'ZK_ATTLOG_TEXT', warning: null };
  }

  return {
    records: [],
    format: 'UNKNOWN_TEXT',
    warning: null,
    error: 'No attendance records found. The file appears to be empty or in an unrecognised format. Expected format: one record per line as "EnrollNumber<TAB>YYYY-MM-DD HH:MM:SS<TAB>VerifyMode".'
  };
}

module.exports = {
  parseBackupFile,
  decodeZKTime,
  SUPPORTED_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
};
