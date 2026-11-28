import { relativeTime } from '../../lib/format';

export function ActivityFeed({ items, loading }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!items?.length) {
    return <div className="py-8 text-center text-[13px] text-ink-muted">No recent activity</div>;
  }

  return (
    <div className="flex flex-col gap-0.5">
      {items.map((item, i) => {
        const ok = item.status === 'success' || item.status === 'completed';
        return (
          <div key={item.id || i} className="flex items-start gap-3 py-2 px-1">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5"
              style={{ background: ok ? 'var(--color-sage)' : 'var(--color-mauve)' }}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-ink">
                <span className="font-medium">{item.device_name || 'System'}</span>{' '}
                <span className="text-ink-secondary">
                  {item.action?.replace(/_/g, ' ') || 'sync'}
                  {item.records_count != null ? ` · ${item.records_count} records` : ''}
                </span>
              </div>
              <div className="text-[11px] text-ink-muted">{relativeTime(item.created_at)}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
