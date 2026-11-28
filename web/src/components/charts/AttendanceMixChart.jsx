import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts';

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const label = payload[0]?.payload?.label;
  const map = { present: ['Present', 'bg-sage'], half: ['Half-day', 'bg-mauve'], absent: ['Absent', 'bg-ink'] };
  return (
    <div className="rounded-[14px] border border-[var(--color-hairline-strong)] glass shadow-[0_12px_32px_rgba(23,22,15,0.14)] px-3.5 py-2.5">
      <div className="text-[13px] font-medium text-ink mb-1">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
          <span className={`w-2 h-2 rounded-full ${map[p.dataKey][1]}`} />
          {map[p.dataKey][0]}: {p.value} day{p.value === 1 ? '' : 's'}
        </div>
      ))}
    </div>
  );
}

export function AttendanceMixChart({ data, loading }) {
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
        <Bar dataKey="present" stackId="a" fill="var(--color-sage)" radius={[6, 0, 0, 6]} maxBarSize={16} animationDuration={700} />
        <Bar dataKey="half" stackId="a" fill="var(--color-mauve)" maxBarSize={16} animationDuration={700} />
        <Bar dataKey="absent" stackId="a" fill="var(--color-ink)" radius={[0, 6, 6, 0]} maxBarSize={16} animationDuration={700} />
      </BarChart>
    </ResponsiveContainer>
  );
}
