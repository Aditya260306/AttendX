import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from 'recharts';
import { formatCurrency } from '../../lib/format';

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-[14px] border border-[var(--color-hairline-strong)] glass shadow-[0_12px_32px_rgba(23,22,15,0.14)] px-3.5 py-2.5">
      <div className="text-[13px] font-medium text-ink">{p.payload.label}</div>
      <div className="text-[12px] text-ink-secondary">{formatCurrency(p.value)}</div>
    </div>
  );
}

export function NetPayByEmployeeChart({ data, loading }) {
  if (loading) {
    return <div className="h-[200px] rounded-control bg-[var(--color-hairline)] animate-pulse" />;
  }
  if (!data?.length) {
    return (
      <div className="h-[200px] flex items-center justify-center text-[13px] text-ink-muted">
        No payroll records yet
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 42)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 0 }}>
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="label"
          width={100}
          tick={{ fontSize: 12, fill: 'var(--color-ink-secondary)' }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--color-hairline)' }} />
        <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={16} animationDuration={700} animationEasing="ease-out">
          {data.map((_, i) => (
            <Cell key={i} fill="var(--color-sage)" />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
