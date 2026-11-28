/**
 * useQuery.js — React SWR hook backed by queryCache
 *
 * Usage:
 *   const { data, loading, error, refetch } = useQuery(
 *     'employees',
 *     () => api.getEmployees(),
 *     { ttl: 5 * 60 * 1000 }
 *   );
 *
 * Behaviour:
 *   FRESH  → return cached data immediately, no network call
 *   STALE  → return cached data immediately + revalidate in background (SWR)
 *   MISS   → show loading, fetch, cache
 *
 * When `key` changes (e.g. switching month) the state is re-read for the new key, and
 * responses that arrive for an old key are ignored — so one month's data is never shown
 * under another month's label.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { cacheGet, cacheSubscribe, cacheFetch } from './queryCache';

const DEFAULT_TTL = 2 * 60 * 1000; // 2 minutes

function stateFromCache(key) {
  const entry = cacheGet(key);
  if (entry && !entry.isExpired) {
    return { key, data: entry.data, loading: entry.isStale, error: null, isStale: entry.isStale };
  }
  return { key, data: null, loading: true, error: null, isStale: false };
}

export function useQuery(key, fetcher, { ttl = DEFAULT_TTL, enabled = true } = {}) {
  const [state, setState] = useState(() => stateFromCache(key));

  // Key changed since last render → show the new key's cached state immediately.
  if (state.key !== key) {
    const next = stateFromCache(key);
    setState(next);
  }

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(key);
  keyRef.current = key;

  const fetch = useCallback(async (silent = false) => {
    if (!silent) setState((s) => (s.key === key ? { ...s, loading: true, error: null } : s));
    try {
      const data = await cacheFetch(key, fetcherRef.current, ttl);
      if (keyRef.current !== key) return; // a newer key took over
      setState({ key, data, loading: false, error: null, isStale: false });
      return data;
    } catch (e) {
      if (keyRef.current !== key) return;
      setState((s) => ({ ...s, key, loading: false, error: e.message }));
    }
  }, [key, ttl]);

  useEffect(() => {
    if (!enabled) return undefined;
    const entry = cacheGet(key);
    if (!entry || entry.isExpired) fetch(false);
    else if (entry.isStale) fetch(true);

    // Update when another component fetches the same key
    return cacheSubscribe(key, (data) => {
      if (keyRef.current === key) setState({ key, data, loading: false, error: null, isStale: false });
    });
  }, [key, enabled, fetch]);

  /** Manual refetch — always hits the network */
  const refetch = useCallback(() => fetch(false), [fetch]);

  const view = state.key === key ? state : stateFromCache(key);
  return { data: view.data, loading: view.loading, error: view.error, isStale: view.isStale, refetch };
}
