const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const buf = fs.readFileSync(path.resolve(__dirname, '../backupdata.dat'));
const results = [];
const log = (s) => results.push(s);

log('Total file size: ' + buf.length);

// Scan entire file for gzip/zlib magic bytes
log('\n--- Scanning for gzip (1f 8b) or zlib (78 xx) magic anywhere in file ---');
for (let i = 0; i < buf.length - 4; i++) {
  if (buf[i] === 0x1f && buf[i+1] === 0x8b) {
    log('GZIP magic at offset: ' + i);
    try {
      const d = zlib.gunzipSync(buf.subarray(i));
      log('  Gunzip SUCCESS! Decompressed size: ' + d.length);
      log('  Preview: ' + d.toString('latin1').slice(0, 400).replace(/[^\x20-\x7E\r\n]/g, '.'));
      fs.writeFileSync(path.resolve(__dirname, 'decompressed_' + i + '.txt'), d);
    } catch(e) { log('  Gunzip failed: ' + e.message); }
  }
  if (buf[i] === 0x78 && (buf[i+1] === 0x9c || buf[i+1] === 0x01 || buf[i+1] === 0xda || buf[i+1] === 0x5e)) {
    log('ZLIB magic at offset: ' + i + ' (0x78 0x' + buf[i+1].toString(16) + ')');
    try {
      const d = zlib.inflateSync(buf.subarray(i));
      log('  Inflate SUCCESS! Decompressed size: ' + d.length);
      log('  Preview: ' + d.toString('latin1').slice(0, 400).replace(/[^\x20-\x7E\r\n]/g, '.'));
      fs.writeFileSync(path.resolve(__dirname, 'decompressed_' + i + '.txt'), d);
      break;
    } catch(e) { log('  Inflate failed: ' + e.message); }
  }
}

// Also: look for attlog.dat data by scanning for the characteristic pattern
// ZKTeco attlog.dat lines look like: "102\t2026-07-01 09:03:40\t0\t8\r\n" 
// or enroll\t\ttime\tverifyMode\tstate
// Try to find lines matching that in latin1 encoding
log('\n--- Scanning for attlog text patterns ---');
const allPrintable = buf.toString('latin1').replace(/[^\x09\x0a\x0d\x20-\x7E]/g, '?');
const attlogMatches = allPrintable.match(/\d+\t\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}/g) || [];
log('attlog-style matches: ' + attlogMatches.length);
attlogMatches.slice(0, 10).forEach(m => log('  ' + m));

// Also check the region where the header ends and the non-null data starts
log('\n--- Finding first non-zero byte after header ---');
for (let i = 100; i < buf.length; i++) {
  if (buf[i] !== 0x00) {
    log('First non-zero byte at offset: ' + i + ' = 0x' + buf[i].toString(16));
    log('Bytes around that offset (' + (i-2) + ' to ' + (i+20) + '): ' + buf.subarray(i-2, i+20).toString('hex').match(/.{2}/g).join(' '));
    const nextSection = buf.subarray(i, i + 50);
    log('ASCII around: ' + nextSection.toString('ascii').replace(/[^\x20-\x7E]/g, '.'));
    break;
  }
}

// Now look for where non-null data sections are
log('\n--- All non-zero sections ---');
let inZero = true;
let sectionStart = 0;
const sections = [];
for (let i = 0; i < buf.length; i++) {
  const isZero = (buf[i] === 0x00);
  if (inZero && !isZero) { sectionStart = i; inZero = false; }
  if (!inZero && isZero) { 
    if (i - sectionStart > 4) sections.push({ start: sectionStart, end: i, size: i - sectionStart });
    inZero = true; 
  }
}
sections.forEach(s => {
  const preview = buf.subarray(s.start, s.start + Math.min(s.size, 80)).toString('latin1').replace(/[^\x20-\x7E]/g, '.');
  log('Section @' + s.start + '-' + s.end + ' (' + s.size + 'B): ' + preview);
});

fs.writeFileSync(path.resolve(__dirname, 'magic_check2.txt'), results.join('\n'), 'utf8');
console.log('Done.');
