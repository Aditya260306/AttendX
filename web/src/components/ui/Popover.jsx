import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { springSnappy } from '../../lib/motion';

export function Popover({ open, onClose, position, children, width = 220 }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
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

  if (!position) return null;
  const adjustedX = Math.min(position.x, window.innerWidth - width - 12);
  const adjustedY = Math.min(position.y, window.innerHeight - 160);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -2 }}
          transition={springSnappy}
          style={{ left: adjustedX, top: adjustedY, width }}
          className="fixed z-50 p-4 rounded-[16px] border border-[var(--color-hairline-strong)] glass shadow-[0_16px_40px_rgba(23,22,15,0.14)]"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
