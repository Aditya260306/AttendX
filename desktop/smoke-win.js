const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const unpacked = path.join(__dirname, 'release', 'win-unpacked');
for (const entry of [
  'BSIPL Attendance.exe', 'resources/api/node_modules/dotenv/package.json',
  'resources/agent/node_modules/node-zklib/package.json', 'resources/office-sync.ps1',
]) {
  if (!fs.existsSync(path.join(unpacked, entry))) throw new Error(`Missing packaged file: ${entry}`);
}
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bsipl-desktop-smoke-'));
const config = path.join(fixture, 'runtime.env');
fs.writeFileSync(config, [
  'SUPABASE_URL=https://attendx-test.invalid',
  'SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture_key',
  'SUPABASE_SERVICE_ROLE_KEY=fixture_server_key',
  'ADMIN_EMAILS=admin@example.invalid',
  'MACHINE_1_NAME=Fixture',
  'MACHINE_1_IP=127.0.0.1',
].join('\n'));
const exe = path.join(unpacked, 'BSIPL Attendance.exe');
const agent = spawnSync(exe, ['-e', [
  'const config = require("./src/config");',
  'const manager = require("./src/zk-manager");',
  'require("./src/sync-service");',
  'if (config.machines[0]?.name !== "Fixture" || typeof manager !== "function") process.exit(1);',
  'console.log("Packaged office agent modules loaded.");',
].join(' ')], {
  cwd: path.join(unpacked, 'resources', 'agent'),
  windowsHide: true, stdio: 'inherit', timeout: 15000,
  env: {
    ...process.env, ELECTRON_RUN_AS_NODE: '1', ATTENDX_AGENT_ENV: config,
    ATTENDX_AGENT_LOG_DIR: path.join(fixture, 'agent-logs'),
  },
});
if (agent.error) throw agent.error;
if (agent.status !== 0) throw new Error('Packaged office agent module check failed.');

const child = spawn(exe, ['--smoke', `--user-data-dir=${fixture}`], {
  windowsHide: true, stdio: 'inherit', env: { ...process.env, ATTENDX_RUNTIME_CONFIG: config },
});
const timeout = setTimeout(() => child.kill(), 30000);
child.once('error', (error) => { clearTimeout(timeout); console.error(error.message); process.exitCode = 1; });
child.once('exit', (code) => {
  clearTimeout(timeout);
  process.exitCode = code ?? 1;
  if (process.exitCode !== 0) {
    const log = path.join(fixture, 'api.log');
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, 'utf8'));
  }
});
