import { useEffect, useLayoutEffect, useState } from 'react';

/**
 * Positions a portal-rendered panel against a trigger element, clamped
 * horizontally to the viewport and flipped above the trigger when there
 * isn't enough room below — so panels near the bottom edge never get cut off.
 * Also wires up the standard outside-click / Escape-to-close behavior.
 */
export function useAnchoredPosition({ open, triggerRef, panelRef, width, gap = 6, onClose, recalcKey }) {
  const [style, setStyle] = useState({ position: 'fixed', left: 0, top: 0, width });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const panelWidth = width || rect.width;
    let left = Math.min(rect.left, window.innerWidth - panelWidth - 12);
    left = Math.max(left, 12);

    const panelHeight = panelRef.current ? panelRef.current.getBoundingClientRect().height : 0;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;

    let top = rect.bottom + gap;
    if (panelHeight > spaceBelow && spaceAbove > spaceBelow) {
      top = Math.max(rect.top - panelHeight - gap, 12);
    } else if (panelHeight) {
      top = Math.min(top, window.innerHeight - panelHeight - 12);
    }

    setStyle({ position: 'fixed', left, top, width: panelWidth });
  }, [open, recalcKey, width, gap, triggerRef, panelRef]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e) => {
      if (
        panelRef.current && !panelRef.current.contains(e.target) &&
        triggerRef.current && !triggerRef.current.contains(e.target)
      ) onClose();
    };
    const handleKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose, panelRef, triggerRef]);

  return { style, close: onClose };
}
