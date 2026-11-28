const fs = require('fs');
const path = require('path');

const buf = fs.readFileSync(path.resolve(__dirname, '../backupdata.dat'));
const outPath = path.resolve(__dirname, 'inspect_result.txt');

let out = `Total Buffer Length: ${buf.length} bytes\n`;

// Search for strings
const str = buf.toString('latin1');
const dateMatches = str.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/g) || [];
out += `Found ${dateMatches.length} formatted date strings.\n`;
if (dateMatches.length > 0) {
  out += `Sample dates:\n${dateMatches.slice(0, 10).join('\n')}\n`;
}

// Search for tab or space separated lines like "102\t2026-08-29 17:38:58\t0\t1"
const lines = str.split(/\r?\n/);
const punchLines = lines.filter(l => /\d{1,5}\s+\d{4}-\d{2}-\d{2}/.test(l));
out += `Found ${punchLines.length} punch lines.\n`;
if (punchLines.length > 0) {
  out += `Sample punch lines:\n${punchLines.slice(0, 15).join('\n')}\n`;
}

fs.writeFileSync(outPath, out, 'utf8');
console.log('Done writing to inspect_result.txt');
