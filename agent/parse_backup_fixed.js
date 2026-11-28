const fs = require('fs');
const path = require('path');

function parseTimeToDate(time) {
  const second = time % 60;
  time = (time - second) / 60;
  const minute = time % 60;
  time = (time - minute) / 60;
  const hour = time % 24;
  time = (time - hour) / 24;
  const day = (time % 31) + 1;
  time = (time - (day - 1)) / 31;
  const month = time % 12;
  time = (time - month) / 12;
  const year = time + 2000;

  const y = String(year);
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const ss = String(second).padStart(2, '0');

  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

const buf = fs.readFileSync(path.resolve(__dirname, '../backupdata.dat'));
console.log('Reading backup file:', buf.length, 'bytes');

const records = [];
const RECORD_SIZE = 40; // 40-byte ESSL record packet format

for (let offset = 0; offset <= buf.length - RECORD_SIZE; offset++) {
  try {
    // Check if byte offset looks like a valid 40-byte attendance packet header
    const userSn = buf.readUInt16LE(offset); // Hardware Slot Index (1, 2, 3)
    const deviceUserIdStr = buf.subarray(offset + 2, offset + 11).toString('ascii').replace(/\0.*/, '').trim();
    const deviceUserId = parseInt(deviceUserIdStr, 10); // Real Employee Enrollment ID (102, 106, etc.)
    const timeVal = buf.readUInt32LE(offset + 27); // 4-byte encoded timestamp

    if (!isNaN(deviceUserId) && deviceUserId > 0 && deviceUserId < 999999 && timeVal > 100000000 && timeVal < 2000000000) {
      const punchTime = parseTimeToDate(timeVal);
      if (!punchTime.includes('NaN')) {
        records.push({
          hardware_uid: userSn,
          enroll_number: deviceUserId,
          punch_time: punchTime
        });
        offset += RECORD_SIZE - 1; // Skip ahead by record size
      }
    }
  } catch (_) {}
}

console.log(`\n✅ PARSED ${records.length} VALID ATTENDANCE RECORDS FROM backupdata.dat!`);
console.log('Sample parsed records:');
console.table(records.slice(0, 15));
