import { formatNumber } from '../../lib/format';

export function OvertimeList({ items, loading }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-11 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!items?.length) {
    return <div className="py-8 text-center text-[13px] text-ink-muted">No overtime recorded this month</div>;
  }

  const max = Math.max(...items.map((i) => i.overtime_hours || 0), 1);

  return (
    <div className="flex flex-col gap-3.5">
      {items.map((item) => (
        <div key={item.employee_id} className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-full bg-mauve-soft flex items-center justify-center text-[11px] font-serif shrink-0 text-mauve">
            {item.name?.[0]?.toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[13px] mb-1.5">
              <span className="font-medium text-ink truncate">{item.name || 'Unknown'}</span>
              <span className="text-ink-secondary tabular-nums shrink-0 ml-2">{formatNumber(item.overtime_hours)}h</span>
            </div>
            <div className="h-[3px] rounded-full bg-[var(--color-hairline)] overflow-hidden">
              <div
                style={{ width: `${Math.max(8, (item.overtime_hours / max) * 100)}%` }}
                className="h-full rounded-full bg-mauve"
              />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
