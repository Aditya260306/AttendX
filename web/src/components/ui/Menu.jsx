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
  const adjustedY = Math.min(position.y, window.innerHeight - items.length * 32 - 16);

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
          className="fixed z-50 p-1 bg-surface border border-border rounded-card shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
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
