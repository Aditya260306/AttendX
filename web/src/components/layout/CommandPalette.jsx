import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { springSnappy } from '../../lib/motion';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { useShell } from './ShellContext';
import { api, CK } from '../../lib/api';
import { useQuery } from '../../lib/useQuery';

// Ctrl+K: jump to any page, employee or device.
const PAGES = [
  { label: 'Home', icon: 'home', to: '/' },
  { label: 'Attendance', icon: 'calendar-check', to: '/attendance' },
  { label: 'Employees', icon: 'customers', to: '/employees' },
  { label: 'Devices', icon: 'device', to: '/devices' },
  { label: 'Payroll', icon: 'rupee', to: '/payroll' },
  { label: 'Reports', icon: 'reports', to: '/reports' },
  { label: 'Settings', icon: 'settings', to: '/settings' },
];

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useShell();
  return <AnimatePresence>{paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}</AnimatePresence>;
}

function Palette({ onClose }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef(null);
  const { data: empRaw } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  const { data: devRaw } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const hit = (...parts) => !term || parts.some((p) => String(p ?? '').toLowerCase().includes(term));
    const pages = PAGES.filter((p) => hit(p.label)).map((p) => ({ ...p, kind: 'Page' }));
    const emps = (empRaw?.data ?? [])
      .filter((e) => hit(e.name, e.enroll_number, e.department))
      .slice(0, term ? 30 : 6)
      .map((e) => ({ kind: 'Employee', icon: 'account', label: e.name, hint: [`#${e.enroll_number}`, e.department].filter(Boolean).join(' · '), to: `/employees/${e.id}` }));
    const devs = (devRaw?.data ?? [])
      .filter((d) => hit(d.name, d.ip_address))
      .map((d) => ({ kind: 'Device', icon: 'device', label: d.name, hint: d.ip_address, to: '/devices' }));
    return [...pages, ...emps, ...devs];
  }, [q, empRaw, devRaw]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const open = (r) => { if (!r) return; onClose(); navigate(r.to); };
  const onKey = (e) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') open(results[active]);
  };

  let lastKind = null;
  return (
    <motion.div className="fixed inset-0 z-[60] flex justify-center items-start pt-[12vh] px-4 bg-black/20" onMouseDown={onClose}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
      <motion.div className="w-full max-w-[560px] bg-surface rounded-card border border-border shadow-[0_16px_48px_rgba(0,0,0,0.18)] overflow-hidden"
        initial={{ opacity: 0, scale: 0.96, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: -6 }} transition={springSnappy}
        onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="flex items-center gap-2 h-11 px-3 border-b border-border">
          <Icon name="search" size={20} className="text-text-secondary" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search employees, devices or pages…"
            className="flex-1 bg-transparent outline-none text-title placeholder:text-text-tertiary"
          />
          <kbd className="text-caption text-text-secondary border border-border-strong rounded px-1">Esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto py-1.5">
          {!results.length && <div className="px-4 py-8 text-center text-text-tertiary">Nothing matches “{q}”</div>}
          {results.map((r, i) => {
            const header = r.kind !== lastKind ? (lastKind = r.kind) : null;
            return (
              <div key={`${r.kind}-${r.to}-${r.label}-${i}`}>
                {header && <div className="px-3 pt-2 pb-1 text-caption font-semibold tracking-[0.06em] uppercase text-text-tertiary">{header}s</div>}
                <button
                  type="button"
                  data-idx={i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => open(r)}
                  className={`w-full flex items-center gap-2.5 h-9 px-3 text-left ${i === active ? 'bg-selected' : ''}`}
                >
                  <Icon name={r.icon} size={20} />
                  <span className="text-body font-medium truncate">{r.label}</span>
                  {r.hint && <span className="text-caption text-text-tertiary truncate">{r.hint}</span>}
                  {i === active && <span className="ml-auto text-caption text-text-tertiary">Enter</span>}
                </button>
              </div>
            );
          })}
        </div>
      </motion.div>
    </motion.div>
  );
}
