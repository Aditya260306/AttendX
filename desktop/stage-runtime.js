const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });

function npm(cwd, args) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed`);
}

for (const [name, source] of [['api', 'machines'], ['agent', 'agent']]) {
  const from = path.join(root, source);
  const to = path.join(runtime, name);
  fs.mkdirSync(to, { recursive: true });
  for (const entry of ['package.json', 'package-lock.json', 'src', ...(name === 'agent' ? ['patches'] : [])]) {
    fs.cpSync(path.join(from, entry), path.join(to, entry), { recursive: true });
  }
  npm(to, name === 'agent' ? ['ci', '--include=dev', '--no-audit', '--no-fund'] : ['ci', '--omit=dev', '--no-audit', '--no-fund']);
  if (name === 'agent') npm(to, ['prune', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund']);
}
