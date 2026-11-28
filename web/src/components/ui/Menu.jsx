import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { springSnappy } from '../../lib/motion';
import { Icon as BsiplIcon } from './Icon';

export function useMenu() {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const triggerRef = useRef(null);

  const openAt = (x, y) => {
    setPosition({ x, y });
    setOpen(true);
  };

  const openFromTrigger = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.bottom + 6 });
    setOpen(true);
  };

  return { open, setOpen, position, openAt, openFromTrigger, triggerRef };
}

export function useContextMenu() {
  const { open, setOpen, position, openAt } = useMenu();
  const [items, setItems] = useState([]);

  const openFor = (event, actions) => {
    if (event.defaultPrevented || !actions.length) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const selection = window.getSelection();
    if (selection?.toString() && selection.containsNode(event.target, true)) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setItems(actions);
    if (event.clientX || event.clientY) openAt(event.clientX, event.clientY);
    else openAt(rect.left, rect.bottom);
  };

  return {
    openFor,
    menuProps: {
      open,
      onClose: () => setOpen(false),
      position,
      items,
      focusOnOpen: true,
    },
  };
}

export function Menu({ open, onClose, position, items, width = 200, focusOnOpen = false }) {
  const menuRef = useRef(null);
  const returnFocus = useRef(null);

  useEffect(() => {
    if (!open || !focusOnOpen) return;
    const menu = menuRef.current;
    if (!menu?.contains(document.activeElement)) returnFocus.current = document.activeElement;
    menu?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [open, position, focusOnOpen]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) onClose();
    };
    const handleKey = (e) => {
      const menu = menuRef.current;
      if (e.key === 'Escape') {
        if (focusOnOpen && menu?.contains(document.activeElement)) {
          e.stopPropagation();
          returnFocus.current?.focus({ preventScroll: true });
        }
        onClose();
        return;
      }
      if (!menu?.contains(document.activeElement) || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const buttons = [...menu.querySelectorAll('button:not(:disabled)')];
      if (!buttons.length) return;
      e.preventDefault();
      e.stopPropagation();
      const current = buttons.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
        : (current + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [open, onClose, focusOnOpen]);

  const adjustedX = Math.max(8, Math.min(position.x, window.innerWidth - width - 8));
  const adjustedY = Math.max(8, Math.min(position.y, window.innerHeight - items.length * 32 - 16));

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          role="menu"
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -2 }}
          transition={springSnappy}
          style={{ left: adjustedX, top: adjustedY, width }}
          className="fixed z-50 max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] overflow-auto p-1 bg-surface border border-border rounded-card shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
        >
          {items.map((item, i) =>
            item.type === 'separator' ? (
              <div key={i} className="my-1 h-px bg-border" />
            ) : (
              <button
                key={i}
                role="menuitem"
                onClick={() => {
                  onClose();
                  item.onClick?.();
                }}
                disabled={item.disabled}
                className={`w-full flex items-center gap-2 px-2 h-8 rounded-control text-body font-medium text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  item.danger ? 'text-danger hover:bg-danger-bg' : 'text-text hover:bg-hover'
                }`}
              >
                {item.icon && (typeof item.icon === 'string' ? <BsiplIcon name={item.icon} size={16} /> : <item.icon size={14} strokeWidth={1.75} />)}
                <span className="flex-1 truncate">{item.label}</span>
                {item.shortcut && <span className="text-caption text-text-tertiary">{item.shortcut}</span>}
              </button>
            )
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
