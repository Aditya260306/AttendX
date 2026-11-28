import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from './Icon';
import { springSnappy } from '../../lib/motion';

export function Dropdown({ value, onChange, options, className = '', width }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const triggerRef = useRef(null);
  const listRef = useRef(null);

  const selected = options.find((o) => o.value === value) || options[0];

  const openMenu = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.bottom + 6, w: rect.width });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (
        listRef.current && !listRef.current.contains(e.target) &&
        triggerRef.current && !triggerRef.current.contains(e.target)
      ) setOpen(false);
    };
    const handleKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const menuWidth = width || position.w || 180;
  const adjustedX = Math.min(position.x, window.innerWidth - menuWidth - 12);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openMenu}
        className={`flex items-center justify-between gap-1.5 h-7 pl-2.5 pr-1.5 rounded-control border border-border-strong bg-surface text-body font-medium text-text hover:bg-hover transition-colors ${className}`}
      >
        <span className="truncate">{selected?.label}</span>
        <Icon name="chevron-down" size={16} className="text-text-secondary" />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={listRef}
              role="listbox"
              initial={{ opacity: 0, scale: 0.96, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -2 }}
              transition={springSnappy}
              style={{ left: adjustedX, top: position.y, width: menuWidth }}
              className="fixed z-[110] p-1 bg-surface border border-border rounded-card shadow-[0_8px_24px_rgba(0,0,0,0.12)] max-h-72 overflow-y-auto"
            >
              {options.map((o) => (
                <button
                  key={o.value}
                  role="option"
                  aria-selected={o.value === value}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-2 h-8 rounded-control text-body font-medium text-left transition-colors hover:bg-hover ${
                    o.value === value ? 'text-text bg-selected' : 'text-text'
                  }`}
                >
                  <Icon name="check" size={16} className={o.value === value ? 'text-brand' : 'invisible'} />
                  <span className="truncate">{o.label}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
