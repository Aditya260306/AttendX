import { Card } from './Card';

export function StatCard({ label, value, numericValue, sub, icon: Icon, onClick, loading }) {
  const isNumeric = typeof numericValue === 'number';

  return (
    <Card hoverable={!!onClick} onClick={onClick} className="p-6 flex flex-col gap-4 min-w-0">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-medium text-ink-muted tracking-[0.01em]">{label}</span>
        {Icon && <Icon size={15} strokeWidth={1.5} className="text-ink-muted" />}
      </div>

      {loading ? (
        <div className="h-9 w-28 rounded bg-[var(--color-hairline)] animate-pulse" />
      ) : (
        <div className="font-serif text-[30px] leading-none text-ink" style={{ fontOpticalSizing: 'auto' }}>
          {isNumeric ? numericValue.toLocaleString('en-IN') : value}
        </div>
      )}

      {sub && <div className="text-[12.5px] text-ink-muted">{sub}</div>}
    </Card>
  );
}
