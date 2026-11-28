import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { springSoft } from '../../lib/motion';

export function Modal({ open, onClose, title, subtitle, children, width = 420 }) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-[rgba(23,22,15,0.35)] backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={springSoft}
            style={{ width }}
            className="relative flex flex-col max-h-[90vh] rounded-card border border-[var(--color-hairline-strong)] bg-[var(--color-surface-solid)] shadow-[0_24px_60px_rgba(23,22,15,0.22)] overflow-hidden"
          >
            {/* Pinned header — never scrolls away */}
            <div className="flex items-start justify-between px-6 pt-6 pb-4 shrink-0">
              <div>
                <h3 className="font-serif text-[19px] text-ink">{title}</h3>
                {subtitle && <p className="text-[13px] text-ink-muted mt-1">{subtitle}</p>}
              </div>
              <button
                onClick={onClose}
                className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:bg-[var(--color-hairline)] transition-colors"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>
            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto px-6 pb-6">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
