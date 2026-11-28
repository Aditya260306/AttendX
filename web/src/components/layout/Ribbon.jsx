import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { springBouncy, springSoft, popIn } from '../../lib/motion';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { useShell, useRibbonAction } from './ShellContext';
import { signOut, useAuth } from '../../auth/AuthProvider';
import { currentMonth } from '../../lib/format';

// Office-style ribbon: File · Home · View tabs over a strip of grouped commands.
// Double-click a tab (or Ctrl+F1) to collapse it to just the tabs.

function LargeButton({ item, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={item.disabled}
      title={item.title || item.label}
      aria-pressed={item.active ?? undefined}
      className={`flex flex-col items-center gap-1 pt-1.5 pb-1 px-2 min-w-[52px] rounded-control text-body font-medium whitespace-nowrap transition-colors
        disabled:text-text-disabled disabled:pointer-events-none
        ${item.primary || item.active ? 'bg-brand-subtle text-text hover:bg-[#d6edff]' : 'text-text hover:bg-hover active:bg-pressed'}`}
    >
      <Icon name={item.icon} size={20} />
      <span>{item.label}</span>
    </button>
  );
}

function SmallButton({ item, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={item.disabled}
      title={item.title || item.label}
      aria-pressed={item.active ?? undefined}
      className={`flex items-center gap-1.5 h-6 px-1.5 rounded-control text-body font-medium whitespace-nowrap transition-colors
        disabled:text-text-disabled disabled:pointer-events-none
        ${item.active ? 'bg-brand-subtle' : 'hover:bg-hover active:bg-pressed'}`}
    >
      <Icon name={item.icon} size={16} />
      {item.label}
    </button>
  );
}

function Group({ group, onItem }) {
  // Consecutive small items stack in columns of three, like Office.
  const columns = [];
  group.items.forEach((item, ii) => {
    if (item.hidden) return;
    const last = columns[columns.length - 1];
    if (item.size === 'small' && last?.small && last.items.length < 3) last.items.push([item, ii]);
    else columns.push({ small: item.size === 'small', items: [[item, ii]] });
  });
  return (
    <div className="flex flex-col items-center shrink-0 px-1.5 border-r border-border last:border-r-0">
      <div className="flex items-start gap-0.5 h-[58px]">
        {columns.map((col, ci) => (col.small ? (
          <div key={ci} className="flex flex-col justify-center gap-0.5 h-full">
            {col.items.map(([item, ii]) => <SmallButton key={ii} item={item} onClick={(e) => onItem(ii, e)} />)}
          </div>
        ) : col.items.map(([item, ii]) => <LargeButton key={ii} item={item} onClick={(e) => onItem(ii, e)} />)))}
      </div>
      <div className="hidden md:block text-caption text-text-tertiary pt-0.5 pb-1">{group.label}</div>
    </div>
  );
}

function FileMenu({ onClose }) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const ref = useRef(null);
  useEffect(() => {
    const onDown = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [onClose]);
  const month = currentMonth();
  const go = (fn) => () => { onClose(); fn(); };
  const items = [
    { icon: 'salary-slip', label: 'Print salary slips…', hint: 'This month, one per page', run: () => window.open(`/print/slips?month=${month}`, '_blank') },
    { icon: 'print', label: 'Print attendance register…', hint: 'This month, A4 landscape', run: () => window.open(`/print/register?month=${month}`, '_blank') },
    { icon: 'settings', label: 'Settings', hint: 'Rules, holidays, company leave', run: () => navigate('/settings') },
    { icon: 'power', label: 'Sign out', hint: session?.user?.email || '', run: () => signOut() },
  ];
  return (
    <motion.div ref={ref} role="menu" {...popIn} style={{ transformOrigin: 'top left' }}
      className="absolute left-2 top-[30px] z-50 w-[280px] py-1.5 bg-surface border border-border rounded-card shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      {items.map((it) => (
        <button key={it.label} role="menuitem" type="button" onClick={go(it.run)}
          className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-hover">
          <Icon name={it.icon} size={20} />
          <span className="min-w-0">
            <span className="block text-body font-medium">{it.label}</span>
            {it.hint && <span className="block text-caption text-text-tertiary truncate">{it.hint}</span>}
          </span>
        </button>
      ))}
    </motion.div>
  );
}

export function Ribbon() {
  const shell = useShell();
  const runAction = useRibbonAction();
  const [tab, setTab] = useState('home');
  const [fileOpen, setFileOpen] = useState(false);
  const cfg = shell.chrome?.ref.current;

  const homeGroups = cfg?.groups ?? [];
  // View tab: frame toggles first, then anything the page adds.
  const frameGroup = {
    label: 'Show',
    items: [
      { label: 'Navigation', icon: 'list', size: 'small', active: !shell.navCollapsed, disabled: shell.navAutoCollapsed, title: shell.navAutoCollapsed ? 'The window is too narrow — widen it to show the full navigation' : 'Show or hide navigation labels', onClick: shell.toggleNav },
      ...(cfg?.attention ? [{ label: 'Needs attention', icon: 'panelright', size: 'small', active: shell.attentionOpen, onClick: () => shell.setAttentionOpen((v) => !v) }] : []),
      { label: 'Collapse ribbon', icon: 'chevron-up', size: 'small', title: 'Ctrl+F1', onClick: () => shell.setRibbonCollapsed(true) },
    ],
  };
  const groups = tab === 'view' ? [frameGroup, ...(cfg?.viewGroups ?? [])] : homeGroups;

  const tabBtn = (id, label) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => { if (id === 'file') { setFileOpen((v) => !v); return; } setTab(id); if (shell.ribbonCollapsed) shell.setRibbonCollapsed(false); }}
      onDoubleClick={() => id !== 'file' && shell.setRibbonCollapsed((v) => !v)}
      className={`relative h-[30px] px-2.5 text-body font-medium transition-colors
        ${id === 'file' ? 'text-brand hover:bg-hover rounded-t' : tab === id ? 'text-text' : 'text-text-secondary hover:text-text'}`}
    >
      {label}
      {id !== 'file' && tab === id && !shell.ribbonCollapsed && (
        <motion.span layoutId="ribbon-tab-underline" transition={springBouncy} className="absolute left-2.5 right-2.5 bottom-0 h-[2px] rounded bg-brand" />
      )}
    </button>
  );

  return (
    <div data-shell-chrome className="shrink-0 bg-surface border-b border-border relative">
      <div role="tablist" className="flex items-end gap-0.5 pl-2.5 pr-2">
        {tabBtn('file', 'File')}
        {tabBtn('home', 'Home')}
        {tabBtn('view', 'View')}
        <div className="flex-1" />
        {shell.ribbonCollapsed && (
          <button type="button" onClick={() => shell.setRibbonCollapsed(false)} title="Show the ribbon (Ctrl+F1)"
            className="h-[26px] mb-0.5 px-1.5 rounded-control text-text-secondary hover:bg-hover">
            <Icon name="chevron-down" size={16} />
          </button>
        )}
      </div>
      <AnimatePresence>{fileOpen && <FileMenu onClose={() => setFileOpen(false)} />}</AnimatePresence>
      <AnimatePresence initial={false}>
        {!shell.ribbonCollapsed && (
          <motion.div
            key="strip"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={springSoft}
            className="overflow-hidden border-t border-border"
          >
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={springSoft}
              className="flex items-stretch px-1.5 pt-1.5 overflow-x-auto [scrollbar-width:none]"
            >
              {groups.length ? groups.map((g, gi) => (
                <Group key={`${tab}-${gi}`} group={g} onItem={(ii, e) => (tab === 'view' && gi === 0 ? g.items[ii].onClick?.(e) : runAction(tab, tab === 'view' ? gi - 1 : gi, ii, e))} />
              )) : <div className="h-[58px] md:h-[78px]" />}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
