import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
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
        className={`flex items-center justify-between gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] text-[13.5px] text-ink hover:bg-[var(--color-hairline)] transition-colors ${className}`}
      >
        <span className="truncate">{selected?.label}</span>
        <ChevronDown size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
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
              className="fixed z-[110] p-1.5 rounded-[16px] border border-[var(--color-hairline-strong)] glass shadow-[0_16px_40px_rgba(23,22,15,0.14)] max-h-64 overflow-y-auto"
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
                  className={`w-full flex items-center gap-2.5 px-3.5 h-9 mb-0.5 last:mb-0 rounded-[10px] text-[13px] font-medium text-left transition-colors hover:bg-[var(--color-hairline)] ${
                    o.value === value ? 'text-ink' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <Check
                    size={13}
                    strokeWidth={2.25}
                    className={o.value === value ? 'text-sage' : 'invisible'}
                  />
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
