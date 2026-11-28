const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Packaged Electron obtains its public connection settings from runtime.env.
// Explicit values take precedence over the developer's Vite .env files.
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  cwd: path.join(__dirname, '..', 'web'),
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_API_URL: '',
    VITE_SUPABASE_URL: '',
    VITE_SUPABASE_ANON_KEY: '',
    VITE_AUTH_DISABLED: 'false',
  },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
