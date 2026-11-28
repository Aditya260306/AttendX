import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { springSnappy } from '../../lib/motion';
import { useAnchoredPosition } from '../../lib/useAnchoredPosition';
import { currentMonth, formatDateRangeLabel, monthBounds, parseISODate, shiftMonth, toISODate } from '../../lib/format';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function buildGrid(viewYear, viewMonth) {
  const startOffset = new Date(viewYear, viewMonth, 1).getDay();
  const daysInThisMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInThisMonth; d++) cells.push(d);
  return cells;
}

function isoOf(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const PRESETS = [
  {
    label: 'Today',
    range: () => {
      const t = toISODate(new Date());
      return { start: t, end: t };
    },
  },
  {
    label: 'Last 7 days',
    range: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 6);
      return { start: toISODate(start), end: toISODate(end) };
    },
  },
  {
    label: 'Last 30 days',
    range: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 29);
      return { start: toISODate(start), end: toISODate(end) };
    },
  },
  { label: 'This month', range: () => monthBounds(currentMonth()) },
  { label: 'Last month', range: () => monthBounds(shiftMonth(currentMonth(), -1)) },
  {
    label: 'This year',
    range: () => ({ start: `${new Date().getFullYear()}-01-01`, end: toISODate(new Date()) }),
  },
];

export function DateRangePicker({ value, onChange, className = '' }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const [hoverIso, setHoverIso] = useState(null);
  const [viewDate, setViewDate] = useState(() => parseISODate(value.start));
  const triggerRef = useRef(null);
  const panelRef = useRef(null);

  const viewYear = viewDate.getFullYear();
  const viewMonth = viewDate.getMonth();

  const { style, close } = useAnchoredPosition({
    open,
    triggerRef,
    panelRef,
    width: 460,
    onClose: () => {
      setOpen(false);
      setAnchor(null);
    },
    recalcKey: `${viewYear}-${viewMonth}`,
  });

  const openPanel = () => {
    setViewDate(parseISODate(value.start));
    setAnchor(null);
    setOpen(true);
  };

  const cells = buildGrid(viewYear, viewMonth);
  const today = toISODate(new Date());

  const previewStart = anchor ? (anchor <= (hoverIso || anchor) ? anchor : hoverIso || anchor) : value.start;
  const previewEnd = anchor ? (anchor <= (hoverIso || anchor) ? hoverIso || anchor : anchor) : value.end;

  const pickDay = (iso) => {
    if (!anchor) {
      setAnchor(iso);
      return;
    }
    const start = anchor <= iso ? anchor : iso;
    const end = anchor <= iso ? iso : anchor;
    onChange({ start, end });
    setAnchor(null);
    close();
  };

  const applyPreset = (preset) => {
    onChange(preset.range());
    setAnchor(null);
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
        <span className="truncate">{formatDateRangeLabel(value.start, value.end) || 'Select range'}</span>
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
              className="fixed z-[110] flex rounded-[16px] border border-[var(--color-hairline-strong)] glass shadow-[0_16px_40px_rgba(23,22,15,0.14)] overflow-hidden"
            >
              <div className="w-[130px] shrink-0 border-r border-[var(--color-hairline)] p-2 flex flex-col gap-0.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="text-left px-2.5 h-8 rounded-[10px] text-[12.5px] font-medium text-ink-secondary hover:bg-[var(--color-hairline)] hover:text-ink transition-colors"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="p-3 w-[330px]">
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

                <div className="grid grid-cols-7 gap-1 px-1" onMouseLeave={() => setHoverIso(null)}>
                  {cells.map((day, i) => {
                    if (!day) return <div key={i} className="h-8" />;
                    const iso = isoOf(viewYear, viewMonth, day);
                    const isStart = iso === previewStart;
                    const isEnd = iso === previewEnd;
                    const inRange = previewStart && previewEnd && iso > previewStart && iso < previewEnd;
                    const isToday = iso === today;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => pickDay(iso)}
                        onMouseEnter={() => setHoverIso(iso)}
                        className={`h-8 text-[12.5px] font-medium transition-colors ${
                          isStart || isEnd
                            ? 'rounded-[10px] bg-sage text-white hover:bg-sage'
                            : inRange
                            ? 'rounded-none bg-sage-soft text-ink hover:bg-sage-soft'
                            : isToday
                            ? 'rounded-[10px] bg-mauve-soft text-ink hover:bg-mauve-soft'
                            : 'rounded-[10px] text-ink-secondary hover:bg-[var(--color-hairline)] hover:text-ink'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>

                <div className="px-1 pt-2 text-[11.5px] text-ink-muted">
                  {anchor ? 'Pick an end date…' : 'Click a date to start a range'}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
