import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePersistentState } from '../../lib/usePersistentState';

// The app frame (title bar, ribbon, navigation pane, status bar) is shared by every page.
// A page describes its ribbon commands and status-bar text with usePageChrome(); the frame
// re-renders only when the visible parts change (labels, disabled flags), never per keystroke.

const ShellCtx = createContext(null);

export const isDesktopApp = typeof window !== 'undefined' && Boolean(window.desktop?.isDesktop);

export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

export function ShellProvider({ children }) {
  const [chrome, setChrome] = useState(null); // { ref, sig }
  const [navPinnedCollapsed, setNavPinnedCollapsed] = usePersistentState('shell:navCollapsed', false);
  const [ribbonCollapsed, setRibbonCollapsed] = usePersistentState('shell:ribbonCollapsed', false);
  const [attentionOpen, setAttentionOpen] = usePersistentState('shell:attentionOpen', true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const narrow = useMediaQuery('(max-width: 1023px)');

  // Global shortcuts: Ctrl+K search, Ctrl+F1 collapse the ribbon (as in Office).
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); }
      if (e.ctrlKey && e.key === 'F1') { e.preventDefault(); setRibbonCollapsed((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setRibbonCollapsed]);

  const value = useMemo(() => ({
    chrome, setChrome,
    navCollapsed: narrow || navPinnedCollapsed,
    navAutoCollapsed: narrow,
    toggleNav: () => setNavPinnedCollapsed((v) => !v),
    ribbonCollapsed, setRibbonCollapsed,
    attentionOpen, setAttentionOpen,
    paletteOpen, setPaletteOpen,
  }), [chrome, narrow, navPinnedCollapsed, setNavPinnedCollapsed, ribbonCollapsed, setRibbonCollapsed, attentionOpen, setAttentionOpen, paletteOpen]);

  return <ShellCtx.Provider value={value}>{children}</ShellCtx.Provider>;
}

export function useShell() {
  return useContext(ShellCtx);
}

/**
 * Describe this page's ribbon and status bar.
 * config = {
 *   groups: [{ label, items: [{ label, icon, onClick, primary, disabled, active, size: 'large'|'small', title }] }],
 *   viewGroups: [...same shape, shown on the View tab],
 *   attention: true  // page has a "Needs attention" panel (adds a toggle on the View tab)
 *   status: '34 employees',
 * }
 * Handlers are always read fresh at click time, so callers don't need useCallback.
 */
export function usePageChrome(config) {
  const shell = useContext(ShellCtx);
  const ref = useRef(config);
  ref.current = config;
  const sig = JSON.stringify(config, (k, v) => (typeof v === 'function' ? undefined : v));
  const setChrome = shell?.setChrome;
  useEffect(() => { setChrome?.({ ref, sig }); }, [sig, setChrome]);
  useEffect(() => () => setChrome?.(null), [setChrome]);
}

/** Run a ribbon item's handler from the latest page render. */
export function useRibbonAction() {
  const shell = useContext(ShellCtx);
  return useCallback((tab, gi, ii, event) => {
    const cfg = shell?.chrome?.ref.current;
    const groups = tab === 'view' ? cfg?.viewGroups : cfg?.groups;
    groups?.[gi]?.items?.[ii]?.onClick?.(event);
  }, [shell?.chrome]);
}
