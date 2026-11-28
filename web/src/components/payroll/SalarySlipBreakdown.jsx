import { Pencil, LockOpen, Printer } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatCurrency, formatNumber } from '../../lib/format';

function Line({ label, value, muted, strong }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className={`text-[12.5px] ${muted ? 'text-ink-muted' : 'text-ink-secondary'}`}>{label}</span>
      <span className={`text-[13px] tabular-nums ${strong ? 'font-serif text-[15px] text-ink' : 'text-ink'}`}>
        {value}
      </span>
    </div>
  );
}

export function SalarySlipBreakdown({ slip, loading, locked, onEdit, onUnlock }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2 py-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-4 rounded bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!slip) {
    return <div className="py-4 text-[12.5px] text-ink-muted">Couldn't load breakdown for this record.</div>;
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-4">
      <div>
        <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide mb-1.5">Attendance</div>
        <Line label="Days attended" value={slip.days_attended} />
        <Line label="Half days" value={slip.days_half} />
        <Line label="Days absent" value={slip.days_absent} />
        <Line label="One day salary" value={formatCurrency(slip.one_day_salary)} muted />
      </div>

      <div>
        <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide mb-1.5">Earnings</div>
        <Line label="Base earned" value={formatCurrency(slip.base_salary_earned)} />
        <Line label="Overtime" value={`${formatNumber(slip.overtime_hours)}h · ${formatCurrency(slip.overtime_amount)}`} />
        {(slip.extra_lines || []).map((l, i) => (
          <Line key={i} label={l.label} value={formatCurrency(l.amount)} />
        ))}
        <Line label="Total earnings" value={formatCurrency(slip.total_earnings)} strong />
        {slip.is_edited && <div className="text-[11.5px] text-[var(--color-mauve)] mt-1">Edited by hand — kept when payroll is recomputed</div>}
      </div>

      <div>
        <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide mb-1.5">Net pay</div>
        <Line label="Net pay" value={formatCurrency(slip.net_pay)} strong />
        <div className="text-[11.5px] text-ink-muted mt-1">Equal to total earnings — no deductions.</div>
      </div>

      <div className="md:col-span-3 border-t border-[var(--color-hairline)] pt-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide">Per-day overtime</div>
          {slip.overtime_details?.length > 0 && (
            <div className="text-[11px] text-ink-muted">
              {slip.overtime_details.length} day{slip.overtime_details.length === 1 ? '' : 's'}
            </div>
          )}
        </div>
        {slip.overtime_details?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {[...slip.overtime_details]
              .sort((a, b) => a.work_date.localeCompare(b.work_date))
              .map((d) => {
                const dayNum = Number(d.work_date.slice(8, 10));
                const heavy = d.overtime_hours > 2;
                return (
                  <div
                    key={d.id}
                    title={`${d.work_date} · ${formatNumber(d.overtime_hours)}h overtime · ${formatCurrency(d.overtime_amount)}`}
                    className={`flex flex-col items-center justify-center w-9 h-9 rounded-[10px] shrink-0 ${
                      heavy ? 'bg-mauve text-white' : 'bg-mauve-soft text-mauve'
                    }`}
                  >
                    <span className="text-[10px] font-medium leading-none tabular-nums">{dayNum}</span>
                    <span className="text-[9px] leading-none mt-0.5 tabular-nums opacity-80">
                      {formatNumber(d.overtime_hours)}h
                    </span>
                  </div>
                );
              })}
          </div>
        ) : (
          <div className="text-[12px] text-ink-muted">No per-day overtime breakdown recorded for this month.</div>
        )}
      </div>
      
      {slip.notes && (
        <div className="md:col-span-3 border-t border-[var(--color-hairline)] pt-3 mt-1">
          <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide mb-2">Calculation Notes</div>
          <div className="text-[12.5px] text-ink-secondary whitespace-pre-wrap leading-relaxed bg-[var(--color-paper)] border border-[var(--color-hairline)] rounded-md p-3">
            {slip.notes}
          </div>
        </div>
      )}

      {/* Action strip — contextual based on lock state */}
      {(onEdit || onUnlock) && (
        <div className="md:col-span-3 flex items-center justify-end gap-2 pt-3 border-t border-[var(--color-hairline)]">
          <Button variant="ghost" size="sm" icon={Printer} onClick={() => window.open(`/print/slip/${slip.id}`, '_blank')}>
            Print slip
          </Button>
          {!locked && onEdit && (
            <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>
              Edit payslip
            </Button>
          )}
          {locked && onUnlock && (
            <Button variant="secondary" size="sm" icon={LockOpen} onClick={onUnlock}>
              Unlock &amp; edit
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
