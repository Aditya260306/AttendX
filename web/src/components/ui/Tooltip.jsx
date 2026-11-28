import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

const TOOLTIP_HEIGHT_ESTIMATE = 120; // px — generous upper bound for the tallest tooltip
const GAP = 8;

export function Tooltip({ visible, position, children, width = 200 }) {
  if (!position) return null;

  // Clamp horizontal so it never overflows left or right edge
  const x = Math.min(Math.max(GAP, position.x), window.innerWidth - width - GAP);

  // Determine whether to show above or below the anchor point.
  // position.y is the bottom of the cell (we want to show below by default).
  // position.cellTop is the top of the cell (used when flipping above).
  const spaceBelow = window.innerHeight - position.y;
  const flip = spaceBelow < TOOLTIP_HEIGHT_ESTIMATE + GAP;

  const y = flip
    ? (position.cellTop ?? position.y) - TOOLTIP_HEIGHT_ESTIMATE - GAP  // above cell
    : position.y;                                                         // below cell

  const clampedY = Math.max(GAP, y);

  return createPortal(
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: flip ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: flip ? 2 : -2 }}
          transition={{ duration: 0.12 }}
          style={{ left: x, top: clampedY, width }}
          className="fixed z-50 pointer-events-none p-3 rounded-[14px] border border-[var(--color-hairline-strong)] glass shadow-[0_12px_32px_rgba(23,22,15,0.16)]"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
