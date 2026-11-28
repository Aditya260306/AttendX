const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

function readConfig(file) {
  const config = parseEnv(fs.readFileSync(file, 'utf8'));
  const supabaseUrl = new URL(config.SUPABASE_URL);
  if (supabaseUrl.protocol !== 'https:' || supabaseUrl.username || supabaseUrl.password) {
    throw new Error('Enter the HTTPS Supabase project URL.');
  }
  const supabaseKey = config.SUPABASE_PUBLISHABLE_KEY || config.SUPABASE_ANON_KEY;
  const legacyKey = supabaseKey?.split('.')[1];
  let publicKey = supabaseKey?.startsWith('sb_publishable_');
  if (!publicKey && legacyKey && supabaseKey.split('.').length === 3) {
    try { publicKey = JSON.parse(Buffer.from(legacyKey, 'base64url')).role === 'anon'; } catch {}
  }
  if (!publicKey || supabaseKey === config.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Enter the Supabase publishable or anon key in the public key field.');
  }

  if (config.ATTENDX_API_URL) {
    const api = new URL(config.ATTENDX_API_URL);
    if (api.protocol !== 'https:' || api.username || api.password || api.search || api.hash) {
      throw new Error('Enter an HTTPS API URL, or leave it blank to use the bundled API.');
    }
  } else if (!config.SUPABASE_SERVICE_ROLE_KEY || !config.ADMIN_EMAILS?.split(',').some((email) => email.trim())) {
    throw new Error('The bundled API requires a server key and at least one admin email.');
  }
  return { config, publicConfig: { supabaseUrl: supabaseUrl.origin, supabaseKey, apiUrl: config.ATTENDX_API_URL || null } };
}

function startApi(resources, config, logFile) {
  const fd = fs.openSync(logFile, 'a');
  let child;
  try {
    child = fork(path.join(resources, 'api', 'src', 'server.js'), [], {
      cwd: path.join(resources, 'api'),
      windowsHide: true,
      stdio: ['ignore', fd, fd, 'ipc'],
      execArgv: [],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        SUPABASE_URL: config.SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: config.SUPABASE_SERVICE_ROLE_KEY,
        ADMIN_EMAILS: config.ADMIN_EMAILS,
        SUPABASE_JWT_SECRET: config.SUPABASE_JWT_SECRET || '',
        AUTH_REQUIRED: 'true',
        LISTEN_HOST: '127.0.0.1',
        PORT: '0',
        ATTENDX_DESKTOP_CHILD: 'true',
      },
    });
  } finally {
    fs.closeSync(fd);
  }
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('The bundled API did not start. See api.log in the configuration folder.'));
    }, 15000);
    child.once('message', ({ port }) => {
      clearTimeout(timeout);
      resolve(`http://127.0.0.1:${port}`);
    });
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`The bundled API exited (${code}). See api.log in the configuration folder.`));
    });
  });
  return { child, ready };
}

module.exports = { readConfig, startApi };
