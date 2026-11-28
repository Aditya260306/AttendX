/**
 * queryCache.js — In-memory SWR cache store (no external dependencies)
 *
 * Strategy:
 *  - FRESH   (within TTL)   → return immediately, no fetch
 *  - STALE   (TTL < now < TTL * 2)  → return immediately, revalidate in background
 *  - EXPIRED (beyond TTL * 2)       → treat as miss, show loading
 *
 * Inspired by: SWR, React Query, Apollo Client
 */

const store = new Map();       // key → { data, cachedAt, ttl }
const listeners = new Map();   // key → Set<(data) => void>
const inFlight = new Map();    // key → Promise (dedup concurrent fetches)

// ── Core cache ops ────────────────────────────────────────────────────────────

export function cacheGet(key) {
  const entry = store.get(key);
  if (!entry) return null;

  const age = Date.now() - entry.cachedAt;
  const ttl = entry.ttl;

  return {
    data:      entry.data,
    cachedAt:  entry.cachedAt,
    isFresh:   age < ttl,
    isStale:   age >= ttl && age < ttl * 3,   // stale grace = 3× TTL
    isExpired: age >= ttl * 3,
  };
}

export function cacheSet(key, data, ttl) {
  store.set(key, { data, cachedAt: Date.now(), ttl });
  // Notify all subscribers
  const subs = listeners.get(key);
  if (subs) subs.forEach((fn) => fn(data));
}

/**
 * Invalidate one key or a regex pattern matching multiple keys.
 * Call this after mutations (create, update, delete).
 */
export function cacheInvalidate(keyOrPattern) {
  // A request already running for an invalidated key may return pre-edit data: forget it too,
  // so the next read starts a fresh request and the old one can't write back into the cache.
  if (typeof keyOrPattern === 'string') {
    store.delete(keyOrPattern);
    inFlight.delete(keyOrPattern);
    return;
  }
  const match = (k) => (keyOrPattern instanceof RegExp
    ? keyOrPattern.test(k)
    : typeof keyOrPattern === 'function' ? keyOrPattern(k) : false);
  for (const k of [...store.keys()]) if (match(k)) store.delete(k);
  for (const k of [...inFlight.keys()]) if (match(k)) inFlight.delete(k);
}

export function cacheSubscribe(key, fn) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key).add(fn);
  return () => listeners.get(key)?.delete(fn);
}

/** Deduplicate concurrent fetches for the same key */
export async function cacheFetch(key, fetcher, ttl) {
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = fetcher()
    .then((data) => {
      // Only cache if this request wasn't invalidated (edit, logout) while it was running.
      if (inFlight.get(key) === promise) cacheSet(key, data, ttl);
      return data;
    })
    .finally(() => { if (inFlight.get(key) === promise) inFlight.delete(key); });
  inFlight.set(key, promise);
  return promise;
}

/** Clear everything — e.g. on logout */
export function cacheClear() {
  store.clear();
  inFlight.clear();
}

/** Expose for debugging in dev console: window.__cache */
if (typeof window !== 'undefined') {
  window.__cache = {
    dump: () => Object.fromEntries([...store.entries()].map(([k, v]) => [k, { ...v, age: Math.round((Date.now() - v.cachedAt) / 1000) + 's' }])),
    invalidate: cacheInvalidate,
    clear: cacheClear,
  };
}
