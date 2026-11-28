const fs = require('fs');
const path = require('path');

const filePath = path.resolve(__dirname, '../backupdata.dat');
console.log('Reading backup file:', filePath);

if (fs.existsSync(filePath)) {
  const buf = fs.readFileSync(filePath);
  console.log('Backup file size:', buf.length, 'bytes');

  // Extract readable ASCII strings
  const str = buf.toString('latin1');
  const asciiMatches = str.match(/[\x20-\x7E]{4,}/g) || [];
  console.log('\n--- EXTRACTED BACKUP METADATA ---');
  asciiMatches.slice(0, 25).forEach(m => console.log(' •', m));
} else {
  console.log('Backup file not found');
}
