// Tiny in-memory cache for slow-changing GET lists (employees, devices, settings, holidays).
// Every write request (POST/PUT/PATCH/DELETE) through this API clears it, so the dashboard
// never shows stale data after an edit made here. Entries also expire after TTL_MS.
const TTL_MS = 30 * 1000;
const store = new Map();
let generation = 0; // bumped on every clear, so a list read that started before a write is never cached

const CACHEABLE = [/^\/api\/employees\/?(\?|$)/, /^\/api\/devices\/?(\?|$)/, /^\/api\/settings\/(attendance-rules|holidays|company)/];

function cacheMiddleware(req, res, next) {
  if (req.method !== 'GET') {
    res.on('finish', () => { if (res.statusCode < 400) { generation++; store.clear(); } });
    return next();
  }
  if (!CACHEABLE.some((re) => re.test(req.originalUrl))) return next();
  const hit = store.get(req.originalUrl);
  if (hit && Date.now() - hit.at < TTL_MS) {
    res.set('X-Cache', 'HIT');
    return res.json(hit.body);
  }
  const json = res.json.bind(res);
  const startedAt = generation;
  res.json = (body) => {
    if (res.statusCode < 400 && body && body.success !== false && startedAt === generation) {
      store.set(req.originalUrl, { at: Date.now(), body });
    }
    return json(body);
  };
  next();
}

module.exports = { cacheMiddleware, clearResponseCache: () => { generation++; store.clear(); } };
