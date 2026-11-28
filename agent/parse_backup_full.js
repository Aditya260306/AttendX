const fs = require('fs');
const path = require('path');

const buf = fs.readFileSync(path.resolve(__dirname, '../backupdata.dat'));
console.log('Total file size:', buf.length, 'bytes');

// ESSL backup files are TAR archives containing:
// - attlog.dat (attendance logs)
// - user.dat (user profiles)
// - template.dat / SSR_attlog.dat

let offset = 0;
const files = [];

while (offset < buf.length - 512) {
  const header = buf.subarray(offset, offset + 512);
  const fileName = header.subarray(0, 100).toString('ascii').replace(/\0.*/, '').trim();
  const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*/, '').trim();
  const fileSize = parseInt(sizeOctal, 8);

  if (fileName && !isNaN(fileSize) && fileSize > 0) {
    files.push({ fileName, fileSize, offset: offset + 512 });
    offset += 512 + Math.ceil(fileSize / 512) * 512;
  } else {
    offset += 512;
  }
}

console.log('\n--- FILES INSIDE backupdata.dat ---');
console.table(files);

files.forEach(f => {
  const fileBuf = buf.subarray(f.offset, f.offset + f.fileSize);
  console.log(`\n📄 Content of ${f.fileName} (${f.fileSize} bytes):`);
  const text = fileBuf.toString('ascii');
  const lines = text.split(/\r?\n/).filter(Boolean);
  console.log('   Total lines:', lines.length);
  console.log('   Sample lines:', lines.slice(0, 5));
});
