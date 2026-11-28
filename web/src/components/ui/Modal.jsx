import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from './Icon';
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
            className="absolute inset-0 bg-black/30"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={springSoft}
            style={{ width }}
            className="relative flex flex-col max-w-full max-h-[90vh] rounded-card border border-border bg-surface shadow-[0_16px_48px_rgba(0,0,0,0.2)] overflow-hidden"
          >
            {/* Pinned header — never scrolls away */}
            <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 shrink-0 border-b border-border">
              <div className="min-w-0">
                <h3 className="text-title-lg font-semibold text-text">{title}</h3>
                {subtitle && <p className="text-body text-text-secondary mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                title="Close (Esc)"
                className="size-7 shrink-0 rounded-control flex items-center justify-center text-text-secondary hover:bg-hover transition-colors"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
