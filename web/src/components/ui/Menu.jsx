import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { springSnappy } from '../../lib/motion';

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

export function Menu({ open, onClose, position, items, width = 200 }) {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) onClose();
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const adjustedX = Math.min(position.x, window.innerWidth - width - 12);
  const adjustedY = Math.min(position.y, window.innerHeight - items.length * 36 - 24);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          role="menu"
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -2 }}
          transition={springSnappy}
          style={{ left: adjustedX, top: adjustedY, width }}
          className="fixed z-50 p-1.5 rounded-[16px] border border-[var(--color-hairline-strong)] glass shadow-[0_16px_40px_rgba(23,22,15,0.14)]"
        >
          {items.map((item, i) =>
            item.type === 'separator' ? (
              <div key={i} className="my-1.5 h-px bg-[var(--color-hairline)]" />
            ) : (
              <button
                key={i}
                role="menuitem"
                onClick={() => {
                  onClose();
                  item.onClick?.();
                }}
                disabled={item.disabled}
                className={`w-full flex items-center gap-2.5 px-3.5 h-9 mb-0.5 last:mb-0 rounded-[10px] text-[13px] font-medium text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  item.danger ? 'text-[#8a4a68] hover:bg-mauve-soft' : 'text-ink hover:bg-[var(--color-hairline)]'
                }`}
              >
                {item.icon && <item.icon size={14} strokeWidth={1.75} />}
                {item.label}
              </button>
            )
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
