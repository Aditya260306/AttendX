const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const filePath = path.resolve(__dirname, '../backupdata.dat');
const buf = fs.readFileSync(filePath);

const results = [];
const log = (...args) => results.push(args.join(' '));

log('=== BACKUP FILE DIAGNOSTIC ===');
log('File size:', buf.length, 'bytes');

// Check magic bytes
log('\n--- MAGIC BYTES (first 16 bytes hex) ---');
log(buf.subarray(0, 16).toString('hex').match(/.{2}/g).join(' '));

// Check if gzip-compressed (0x1f 0x8b)
if (buf[0] === 0x1f && buf[1] === 0x8b) {
  log('COMPRESSION: gzip detected!');
  try {
    const decompressed = zlib.gunzipSync(buf);
    log('Decompressed size:', decompressed.length);
    log('First 200 printable chars:', decompressed.toString('ascii').slice(0, 200).replace(/[^\x20-\x7E\r\n]/g, '.'));
    fs.writeFileSync(path.resolve(__dirname, 'decompressed_backup.dat'), decompressed);
    log('Decompressed backup written to decompressed_backup.dat');
  } catch (e) {
    log('Gunzip failed:', e.message);
  }
}

// Search for ZK header string
const zkHeader = buf.toString('latin1').indexOf('ZK format');
log('\n--- ZK HEADER ---');
log('ZK header at offset:', zkHeader);
if (zkHeader >= 0) {
  log('ZK header content:', buf.subarray(zkHeader, zkHeader + 40).toString('ascii').replace(/\0/g, '.'));
}

// Search for attlog.dat or similar embedded file names
const attlogOffset = buf.toString('latin1').indexOf('attlog.dat');
log('\n--- EMBEDDED FILES ---');
log('attlog.dat at offset:', attlogOffset);

// Look at the region between the ZK header and end of null padding
// The ZK backup typically has:
// [Header: 512 bytes with ZK format 1.0.0.0 + serial + date]
// [File 1 header: 512 bytes: filename, size, etc]
// [File 1 data]
// [File 2 header: 512 bytes]
// [File 2 data]
log('\n--- TAR-STYLE EXTRACTION (512-byte blocks) ---');
let offset = 0;
let blockCount = 0;
while (offset < buf.length - 512 && blockCount < 20) {
  const header = buf.subarray(offset, offset + 512);
  const name = header.subarray(0, 100).toString('ascii').replace(/\0.*/, '').trim();
  const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*/, '').trim();
  const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
  const fileType = header.subarray(156, 157).toString('ascii').replace(/\0.*/, '').trim();
  
  if (name.length > 0) {
    log(`Block @${offset}: name='${name}', size=${size}, type='${fileType}'`);
    if (size > 0 && size < 10000000) {
      const fileData = buf.subarray(offset + 512, offset + 512 + Math.min(size, 500));
      log(`  Preview: "${fileData.toString('ascii').replace(/[^\x20-\x7E]/g, '.').slice(0, 120)}"`);
      offset += 512 + Math.ceil(size / 512) * 512;
      blockCount++;
      continue;
    }
  }
  offset += 512;
  blockCount++;
}

// Search for ZK-specific binary patterns
// ESSL records with ASCII userId at offset 2: look for patterns where bytes 2-11 are readable ASCII digits
log('\n--- SEARCHING FOR 40-BYTE ZKTECO RECORDS ---');
const found40 = [];
for (let i = 0; i <= buf.length - 40; i++) {
  const idBytes = buf.subarray(i + 2, i + 11).toString('ascii');
  const idMatch = idBytes.match(/^([0-9]{1,9})\0/);
  if (idMatch) {
    const enroll = parseInt(idMatch[1], 10);
    const timeVal = buf.readUInt32LE(i + 27);
    if (enroll > 0 && enroll < 100000 && timeVal > 900000000 && timeVal < 2000000000) {
      // Decode time
      let t = timeVal;
      const sec = t % 60; t = (t-sec)/60;
      const min = t % 60; t = (t-min)/60;
      const hr = t % 24; t = (t-hr)/24;
      const day = (t % 31) + 1; t = (t-(day-1))/31;
      const mon = t % 12; t = (t-mon)/12;
      const yr = t + 2000;
      
      if (yr >= 2020 && yr <= 2030 && mon >= 0 && mon <= 11 && day >= 1 && day <= 31) {
        found40.push({ offset: i, enroll, time: `${yr}-${String(mon+1).padStart(2,'0')}-${String(day).padStart(2,'0')} ${String(hr).padStart(2,'0')}:${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}` });
        i += 39; // skip ahead
      }
    }
  }
}
log(`Found ${found40.length} valid 40-byte records. First 10:`);
found40.slice(0, 10).forEach(r => log(`  Enroll#${r.enroll} @ ${r.time} (offset ${r.offset})`));

fs.writeFileSync(path.resolve(__dirname, 'diagnostic.txt'), results.join('\n'), 'utf8');
console.log('Done! Results written to diagnostic.txt');
console.log(`Found40: ${found40.length} records`);
