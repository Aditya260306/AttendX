const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const buf = fs.readFileSync(path.resolve(__dirname, '../backupdata.dat'));
const results = [];
const log = (s) => results.push(s);

// The ZK header is 3072 bytes. After that is the payload.
const payloadStart = 3072;
const payload = buf.subarray(payloadStart);

log('Payload size: ' + payload.length);
log('Payload first 16 bytes hex: ' + payload.subarray(0, 16).toString('hex').match(/.{2}/g).join(' '));
log('Magic bytes: 0x' + payload[0].toString(16).padStart(2,'0') + ' 0x' + payload[1].toString(16).padStart(2,'0'));

// Check if it's a gzip stream embedded inside (zlib deflate stream starts with 0x78)
// Gzip = 0x1f 0x8b
// Zlib = 0x78 0x9c, 0x78 0x01, or 0x78 0xda
const m1 = payload[0].toString(16).padStart(2,'0');
const m2 = payload[1].toString(16).padStart(2,'0');
log('Compression check: m1=' + m1 + ' m2=' + m2);

if (payload[0] === 0x1f && payload[1] === 0x8b) {
  log('GZIP detected!');
  try {
    const d = zlib.gunzipSync(payload);
    log('Decompressed size: ' + d.length);
    log('First 300 chars: ' + d.toString('latin1').slice(0, 300));
    fs.writeFileSync(path.resolve(__dirname, 'payload_decompressed.txt'), d.toString('latin1'));
    log('Written to payload_decompressed.txt');
  } catch(e) { log('Gunzip error: ' + e.message); }
} else if (payload[0] === 0x78) {
  log('ZLIB deflate detected!');
  try {
    const d = zlib.inflateSync(payload);
    log('Inflated size: ' + d.length);
    log('First 300 chars: ' + d.toString('latin1').slice(0, 300));
    fs.writeFileSync(path.resolve(__dirname, 'payload_decompressed.txt'), d.toString('latin1'));
  } catch(e) { log('Inflate error: ' + e.message); }
} else {
  // Try raw deflate
  log('Trying raw deflate...');
  try {
    const d = zlib.inflateRawSync(payload);
    log('Raw inflate size: ' + d.length);
    log('First 300 chars: ' + d.toString('latin1').slice(0, 300));
    fs.writeFileSync(path.resolve(__dirname, 'payload_decompressed.txt'), d.toString('latin1'));
  } catch(e) {
    log('Raw inflate error: ' + e.message);
    // Try from various offsets
    for (let testOffset = 0; testOffset <= 32; testOffset++) {
      try {
        const d = zlib.inflateRawSync(payload.subarray(testOffset));
        log('SUCCESS at offset ' + testOffset + ': inflated size=' + d.length);
        log('Preview: ' + d.toString('latin1').slice(0, 200));
        fs.writeFileSync(path.resolve(__dirname, 'payload_decompressed.txt'), d.toString('latin1'));
        break;
      } catch(_) {}
    }
  }
}

fs.writeFileSync(path.resolve(__dirname, 'magic_check.txt'), results.join('\n'), 'utf8');
console.log('Done.');
