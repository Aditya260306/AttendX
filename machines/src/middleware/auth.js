// Requires a signed-in Supabase user on every /api route.
//
// The browser signs in with Supabase Auth and sends `Authorization: Bearer <access token>`.
// Tokens are verified locally (no extra round trip):
//   - SUPABASE_JWT_SECRET set  → HS256 shared-secret check (older Supabase projects)
//   - otherwise                → the project's public signing keys (JWKS)
// If neither works for this project, we ask Supabase once and cache the answer for 5 minutes.
//
// Optional: ADMIN_EMAILS=a@x.com,b@y.com limits access to those accounts.
// AUTH_REQUIRED=false turns the check off (local development only).
const { createRemoteJWKSet, jwtVerify } = require('jose');
const { supabase } = require('../config/supabase');

const required = String(process.env.AUTH_REQUIRED ?? 'true').toLowerCase() !== 'false';
const secret = process.env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET) : null;
const jwks = process.env.SUPABASE_URL
  ? createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', process.env.SUPABASE_URL))
  : null;
const admins = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

if (required && !admins.length) {
  console.warn('[auth] ADMIN_EMAILS is not set — any signed-in Supabase user can use the API. '
    + 'Set ADMIN_EMAILS in machines/.env and turn off public sign-ups in Supabase.');
}

const verifiedCache = new Map(); // token → { user, until }

async function verify(token) {
  const cached = verifiedCache.get(token);
  if (cached && cached.until > Date.now()) return cached.user;

  let user = null;
  try {
    const { payload } = secret
      ? await jwtVerify(token, secret, { algorithms: ['HS256'] })
      : await jwtVerify(token, jwks);
    if (payload.role !== 'authenticated') throw new Error('Not a signed-in user');
    user = { id: payload.sub, email: payload.email, exp: payload.exp };
  } catch (localErr) {
    // Fall back to asking Supabase (covers projects whose key type we can't check locally).
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) throw new Error('Invalid or expired session');
    user = { id: data.user.id, email: data.user.email };
  }

  if (admins.length && !admins.includes(String(user.email || '').toLowerCase())) {
    throw Object.assign(new Error('This account is not allowed to use AttendX'), { status: 403 });
  }
  const until = Math.min(Date.now() + 5 * 60 * 1000, user.exp ? user.exp * 1000 : Infinity);
  verifiedCache.set(token, { user, until });
  if (verifiedCache.size > 500) verifiedCache.delete(verifiedCache.keys().next().value);
  return user;
}

async function requireAuth(req, res, next) {
  if (!required || req.method === 'OPTIONS') return next();
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ success: false, error: 'Please sign in' });
  try {
    req.user = await verify(token);
    next();
  } catch (err) {
    res.status(err.status || 401).json({ success: false, error: err.message || 'Please sign in' });
  }
}

module.exports = { requireAuth, authRequired: required };
