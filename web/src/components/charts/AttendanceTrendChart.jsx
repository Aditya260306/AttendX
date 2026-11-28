import { LineChart, Line, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts';

const SERIES = [
  { key: 'present', label: 'Present', color: 'var(--color-sage)' },
  { key: 'late', label: 'Late', color: 'var(--color-mauve)' },
  { key: 'absent', label: 'Absent', color: 'var(--color-ink)' },
];

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-[14px] border border-[var(--color-hairline-strong)] glass shadow-[0_12px_32px_rgba(23,22,15,0.14)] px-3.5 py-3 min-w-[140px]">
      <div className="text-[11.5px] font-medium text-ink-muted mb-1.5">{label}</div>
      <div className="flex flex-col gap-1">
        {payload.map((p) => (
          <div key={p.dataKey} className="flex items-center justify-between gap-4 text-[13px]">
            <span className="flex items-center gap-1.5 text-ink-secondary">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: p.color }} />
              {SERIES.find((s) => s.key === p.dataKey)?.label}
            </span>
            <span className="font-medium text-ink tabular-nums">{p.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AttendanceTrendChart({ data, loading }) {
  return (
    <div className="w-full">
      <div className="flex items-center gap-4 mb-4">
        {SERIES.map((s) => (
          <div key={s.key} className="flex items-center gap-1.5 text-[12px] text-ink-secondary font-medium">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />
            {s.label}
          </div>
        ))}
      </div>

      {loading ? (
        <div className="h-[220px] rounded-control bg-[var(--color-hairline)] animate-pulse" />
      ) : !data?.length ? (
        <div className="h-[220px] flex items-center justify-center text-[13px] text-ink-muted">
          No attendance data for this range
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
            <CartesianGrid vertical={false} stroke="var(--color-hairline)" strokeWidth={1} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11.5, fill: 'var(--color-ink-muted)' }}
              axisLine={{ stroke: 'var(--color-hairline-strong)' }}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fontSize: 11.5, fill: 'var(--color-ink-muted)' }}
              axisLine={false}
              tickLine={false}
              width={28}
              allowDecimals={false}
              domain={[0, (max) => Math.max(4, Math.ceil(max * 1.2))]}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'var(--color-hairline-strong)', strokeWidth: 1 }} />
            {SERIES.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--color-surface-solid)' }}
                animationDuration={700}
                animationEasing="ease-out"
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
