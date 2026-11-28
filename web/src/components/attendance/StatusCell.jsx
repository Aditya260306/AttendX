import { memo } from 'react';
import { normaliseStatus, statusColor } from '../../lib/attendanceStatus';

function cellDotStyle(record, isWeekend) {
  if (!record) {
    if (isWeekend) return { background: 'var(--color-hairline)', border: 'none' };
    return { background: 'transparent', border: '1.5px dashed var(--color-hairline-strong)' };
  }
  const key = normaliseStatus(record.status);
  
  // Modified state is now handled via a yellow dashed ring in the component render

  const color = statusColor(key);
  if (color) return { background: color, border: 'none' };
  return { background: 'transparent', border: '1.5px dashed var(--color-hairline-strong)' };
}

// Memoised: a cell re-renders only when its own data or selection changes.
// `handlers` is a stable object from the grid; it always calls the grid's latest handlers.
export const StatusCell = memo(function StatusCell({ record, isWeekend, isFuture, notJoined, isSelected, employee, rowIdx, day, colIdx, handlers }) {
  if (isFuture) return <div className="w-full h-full" />;
  if (notJoined) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[11px] text-ink-muted select-none" title="Not joined yet">
        –
      </div>
    );
  }

  const dotStyle = cellDotStyle(record, isWeekend);
  // Show late badge only on non-absent records
  const isLate = record?.is_late && normaliseStatus(record.status) !== 'absent';

  return (
    <button
      type="button"
      onClick={(e) => handlers.click(e, employee, rowIdx, day, colIdx, record)}
      onDoubleClick={() => handlers.doubleClick(employee, day, record)}
      onContextMenu={(e) => handlers.contextMenu(e, employee, day, record)}
      onMouseEnter={(e) => handlers.hoverStart(e, day, record)}
      onMouseLeave={handlers.hoverEnd}
      className="relative w-full h-full flex items-center justify-center group/cell">
      <span
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          flexShrink: 0,
          boxShadow: isSelected ? '0 0 0 2px var(--color-surface-solid), 0 0 0 4px var(--color-ink)' : 'none',
          transition: 'box-shadow 0.2s ease',
          ...dotStyle,
        }}
      >
        {/* Modified badge — dashed yellow ring */}
        {record?.is_modified && (
          <span
            style={{
              position: 'absolute',
              inset: -4,
              borderRadius: '50%',
              border: '2px dashed #eab308',
              pointerEvents: 'none',
            }}
          />
        )}
        {/* Late badge — dashed mauve ring (only if not modified, to prevent overlap, or let it stack if desired. we will just show late if not modified or show late outside) */}
        {isLate && !record?.is_modified && (
          <span
            style={{
              position: 'absolute',
              inset: -4,
              borderRadius: '50%',
              border: '2px dashed var(--color-mauve)',
              pointerEvents: 'none',
            }}
          />
        )}
      </span>
    </button>
  );
});
