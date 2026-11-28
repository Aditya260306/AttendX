/**
 * usePersistentState.js
 *
 * A drop-in replacement for useState that reads its initial value from
 * localStorage and writes every update back, so UI preferences survive
 * hard reloads and new tabs.
 *
 * Usage:
 *   const [sortBy, setSortBy] = usePersistentState('employees:sortBy', 'name');
 *
 * Notes:
 *   - Serialises values with JSON.stringify / JSON.parse, so any
 *     JSON-serialisable value (string, number, boolean, plain object /
 *     array) is supported.
 *   - Passes a function initialiser straight through to useState so lazy
 *     initialisers work exactly as expected.
 *   - If the stored value is corrupt / unreadable, falls back to the
 *     provided default and cleans up the bad entry.
 */
import { useCallback, useState } from 'react';

export function usePersistentState(key, defaultValue) {
  const [state, setStateRaw] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored !== null) return JSON.parse(stored);
    } catch {
      localStorage.removeItem(key); // clean up corrupted entry
    }
    // Support function initialisers just like React's own useState
    return typeof defaultValue === 'function' ? defaultValue() : defaultValue;
  });

  const setState = useCallback(
    (valueOrUpdater) => {
      setStateRaw((prev) => {
        const next =
          typeof valueOrUpdater === 'function'
            ? valueOrUpdater(prev)
            : valueOrUpdater;
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // localStorage may be unavailable in private mode – fail silently
        }
        return next;
      });
    },
    [key]
  );

  return [state, setState];
}
