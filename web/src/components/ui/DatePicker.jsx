import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { springSnappy } from '../../lib/motion';
import { useAnchoredPosition } from '../../lib/useAnchoredPosition';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function toISO(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseISO(value) {
  if (!value) return null;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function buildGrid(viewYear, viewMonth) {
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const startOffset = firstOfMonth.getDay();
  const daysInThisMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInThisMonth; d++) cells.push(d);
  return cells;
}

export function DatePicker({ value, onChange, placeholder = 'Select date', className = '' }) {
  const [open, setOpen] = useState(false);
  const selected = parseISO(value);
  const [viewDate, setViewDate] = useState(selected || new Date());
  const triggerRef = useRef(null);
  const panelRef = useRef(null);

  const viewYear = viewDate.getFullYear();
  const viewMonth = viewDate.getMonth();

  const { style, close } = useAnchoredPosition({
    open,
    triggerRef,
    panelRef,
    width: 280,
    onClose: () => setOpen(false),
    recalcKey: `${viewYear}-${viewMonth}`,
  });

  const openPanel = () => {
    setViewDate(selected || new Date());
    setOpen(true);
  };

  const cells = buildGrid(viewYear, viewMonth);
  const today = new Date();

  const pick = (day) => {
    onChange(toISO(viewYear, viewMonth, day));
    close();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPanel}
        className={`flex items-center justify-between gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] text-[13.5px] text-ink hover:bg-[var(--color-hairline)] transition-colors ${className}`}
      >
        <span className={selected ? 'text-ink' : 'text-ink-muted'}>
          {selected ? selected.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : placeholder}
        </span>
        <Calendar size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, scale: 0.96, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -2 }}
              transition={springSnappy}
              style={style}
              className="fixed z-[110] p-3 rounded-[16px] border border-[var(--color-hairline-strong)] glass shadow-[0_16px_40px_rgba(23,22,15,0.14)]"
            >
              <div className="flex items-center justify-between px-1 pb-2">
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(viewYear, viewMonth - 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-ink-secondary hover:bg-[var(--color-hairline)] transition-colors"
                >
                  <ChevronLeft size={14} strokeWidth={1.75} />
                </button>
                <span className="font-serif text-[14.5px] text-ink">
                  {viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </span>
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(viewYear, viewMonth + 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-ink-secondary hover:bg-[var(--color-hairline)] transition-colors"
                >
                  <ChevronRight size={14} strokeWidth={1.75} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 px-1 pb-1">
                {WEEKDAY_LETTERS.map((w, i) => (
                  <div key={i} className="h-6 flex items-center justify-center text-[11px] font-medium text-ink-muted">
                    {w}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 px-1">
                {cells.map((day, i) => {
                  if (!day) return <div key={i} className="h-8" />;
                  const isSelected =
                    selected && selected.getFullYear() === viewYear && selected.getMonth() === viewMonth && selected.getDate() === day;
                  const isToday =
                    today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === day;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => pick(day)}
                      className={`h-8 rounded-[10px] text-[12.5px] font-medium transition-colors hover:bg-[var(--color-hairline)] ${
                        isSelected
                          ? 'bg-sage text-white hover:bg-sage'
                          : isToday
                          ? 'bg-mauve-soft text-ink'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
