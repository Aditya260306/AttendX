import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, RotateCcw, History, Calculator } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Field, Input, Textarea } from '../ui/Input';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';
import { formatCurrency } from '../../lib/format';

/**
 * EditPayrollModal — edit everything on a draft payslip.
 *
 * - Every number can be changed (days, day rate, basic earned, overtime hours/amount).
 * - Add your own lines: bonus, incentive, arrears… or an adjustment (use a minus amount).
 * - Net pay = basic earned + overtime + extra lines (no PF / tax). The server recalculates it.
 * - A reason is required; every change is kept in the slip's history.
 * - Recomputing payroll refreshes calculated fields. "Reset to calculated" also removes extra lines.
 * Locked/finalised slips must be unlocked first.
 */
const NUM_FIELDS = ['total_days', 'days_attended', 'days_half', 'days_absent', 'one_day_salary',
  'base_salary_earned', 'overtime_hours', 'overtime_amount'];

const FIELD_LABELS = {
  total_days: 'Days in month', days_attended: 'Days attended', days_half: 'Half-days', days_absent: 'Days absent',
  one_day_salary: 'Day rate', base_salary_earned: 'Basic earned', overtime_hours: 'Overtime hours',
  overtime_amount: 'Overtime amount', extra_lines: 'Extra lines', notes: 'Notes', total_earnings: 'Total earnings',
  net_pay: 'Net pay', reset: 'Reset to calculated',
};

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v) => Math.round(n(v) * 100) / 100;

export function EditPayrollModal({ open, onClose, row, onSaved }) {
  const [form, setForm] = useState({});
  const [lines, setLines] = useState([]);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!row || !open) return;
    setForm(Object.fromEntries([...NUM_FIELDS, 'notes'].map((k) => [k, row[k] ?? (k === 'notes' ? '' : 0)])));
    setLines(Array.isArray(row.extra_lines) ? row.extra_lines.map((l) => ({ ...l })) : []);
    setReason('');
    setError(null);
    setHistory(null);
    let current = true; // ignore a late answer for a slip that is no longer open
    api.getPayrollHistory(row.id)
      .then((r) => { if (current) setHistory(r.data || []); })
      .catch(() => { if (current) setHistory([]); });
    return () => { current = false; };
  }, [row, open]);

  const supportsLines = row && 'extra_lines' in row; // after database update 008
  const extrasTotal = lines.reduce((s, l) => s + n(l.amount), 0);
  const netPay = round2(n(form.base_salary_earned) + n(form.overtime_amount) + extrasTotal);
  const paidDays = Math.max(0, n(form.total_days) - n(form.days_absent) - n(form.days_half) * 0.5);
  // The slip's day rate uses calendar days, so reconstruct its monthly salary for OT.
  const hourlyRate = n(form.one_day_salary) * n(form.total_days) / 30 / 9;

  const changedFields = useMemo(() => {
    if (!row) return [];
    const changed = NUM_FIELDS.filter((k) => round2(form[k]) !== round2(row[k]));
    if ((form.notes ?? '') !== (row.notes ?? '')) changed.push('notes');
    if (supportsLines && JSON.stringify(lines.map((l) => ({ label: l.label, amount: round2(l.amount) })))
      !== JSON.stringify((row.extra_lines || []).map((l) => ({ label: l.label, amount: round2(l.amount) })))) changed.push('extra_lines');
    return changed;
  }, [form, lines, row, supportsLines]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setLine = (i, key, value) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [key]: value } : l)));

  const badLine = lines.some((l) => !String(l.label || '').trim() || !Number.isFinite(Number(l.amount)) || String(l.amount).trim() === '');
  // A blank or negative number must never be saved as 0 by accident.
  const badNumber = NUM_FIELDS.some((k) => String(form[k] ?? '').trim() === '' || !Number.isFinite(Number(form[k])) || Number(form[k]) < 0);
  const canSave = changedFields.length && reason.trim() && !badLine && !badNumber && netPay >= 0;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = { reason: reason.trim() };
      for (const k of changedFields) {
        if (k === 'extra_lines') body.extra_lines = lines.map((l) => ({ label: l.label.trim(), amount: n(l.amount) }));
        else if (k === 'notes') body.notes = form.notes;
        else body[k] = n(form[k]);
      }
      await api.updatePayroll(row.id, body);
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Throw away the manual changes on this slip and recalculate it from attendance?')) return;
    setSaving(true);
    setError(null);
    try {
      await api.resetPayroll(row.id, reason.trim() || 'Reset to calculated');
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!row) return null;

  return (
    <Modal open={open} onClose={onClose} title="Edit payslip" subtitle={`${row.employee?.name || 'Employee'} · ${String(row.payroll_month).slice(0, 7)}${row.is_edited ? ' · edited' : ''}`} width={720}>
      <div className="flex flex-col gap-5">

        <section>
          <div className="text-caption font-medium text-ink-muted uppercase tracking-wide mb-3">Attendance</div>
          <div className="grid grid-cols-4 gap-3">
            <Field label="Days in month"><Input type="number" min={0} step="0.5" value={form.total_days ?? 0} onChange={set('total_days')} /></Field>
            <Field label="Days attended"><Input type="number" min={0} step="0.5" value={form.days_attended ?? 0} onChange={set('days_attended')} /></Field>
            <Field label="Half-days"><Input type="number" min={0} value={form.days_half ?? 0} onChange={set('days_half')} /></Field>
            <Field label="Days absent"><Input type="number" min={0} step="0.5" value={form.days_absent ?? 0} onChange={set('days_absent')} /></Field>
          </div>
          <div className="text-caption text-ink-muted mt-2">Paid days from these numbers: {round2(paidDays)}</div>
        </section>

        <section>
          <div className="text-caption font-medium text-ink-muted uppercase tracking-wide mb-3">Earnings</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Day rate (₹)"><Input type="number" min={0} step="0.01" value={form.one_day_salary ?? 0} onChange={set('one_day_salary')} /></Field>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Basic earned (₹)"><Input type="number" min={0} step="0.01" value={form.base_salary_earned ?? 0} onChange={set('base_salary_earned')} /></Field>
              </div>
              <Button variant="secondary" icon={Calculator} title="Day rate × paid days"
                onClick={() => setForm((f) => ({ ...f, base_salary_earned: round2(n(f.one_day_salary) * paidDays) }))}>
                Recalculate
              </Button>
            </div>
            <Field label="Overtime hours"><Input type="number" min={0} step="0.01" value={form.overtime_hours ?? 0} onChange={set('overtime_hours')} /></Field>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Overtime amount (₹)"><Input type="number" min={0} step="0.01" value={form.overtime_amount ?? 0} onChange={set('overtime_amount')} /></Field>
              </div>
              <Button variant="secondary" icon={Calculator} title={`Hours × ${formatCurrency(hourlyRate)}/h`}
                onClick={() => setForm((f) => ({ ...f, overtime_amount: round2(n(f.overtime_hours) * hourlyRate) }))}>
                Recalculate
              </Button>
            </div>
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="text-caption font-medium text-ink-muted uppercase tracking-wide">Extra lines</div>
            {supportsLines && (
              <Button variant="ghost" size="sm" icon={Plus} onClick={() => setLines((ls) => [...ls, { label: '', amount: '' }])}>Add line</Button>
            )}
          </div>
          {!supportsLines && <div className="text-body text-ink-muted">Bonus and adjustment lines become available after database update 008.</div>}
          {supportsLines && !lines.length && <div className="text-body text-ink-muted">Add a bonus, incentive or arrears line. Use a minus amount for an adjustment (e.g. advance recovery).</div>}
          <div className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input className="flex-1" placeholder="e.g. Diwali bonus" value={l.label} onChange={(e) => setLine(i, 'label', e.target.value)} />
                <Input className="w-40" type="number" step="0.01" placeholder="Amount ₹" value={l.amount} onChange={(e) => setLine(i, 'amount', e.target.value)} />
                <button type="button" title="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                  className="w-9 h-9 flex items-center justify-center rounded-control text-ink-muted hover:bg-mauve-soft hover:text-mauve"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </section>

        <div className="flex items-stretch gap-4 p-4 rounded-control bg-[var(--color-paper)] border border-[var(--color-hairline)]">
          {[['Basic', form.base_salary_earned], ['Overtime', form.overtime_amount], ['Extra lines', extrasTotal]].map(([label, v]) => (
            <div key={label} className="flex-1 text-center">
              <div className="text-caption text-ink-muted mb-0.5">{label}</div>
              <div className="font-semibold text-title text-ink">{formatCurrency(v)}</div>
            </div>
          ))}
          <div className="w-px bg-[var(--color-hairline)]" />
          <div className="flex-1 text-center">
            <div className="text-caption text-ink-muted mb-0.5">Net pay · no deductions</div>
            <div className={`font-semibold text-display ${netPay < 0 ? 'text-mauve' : 'text-sage'}`}>{formatCurrency(netPay)}</div>
          </div>
        </div>

        <Field label="Reason for the change (required — saved in history)">
          <Textarea rows={2} placeholder="e.g. Overtime corrected — 26 Nov out-punch added" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Notes shown on the slip record">
          <Textarea rows={2} value={form.notes ?? ''} onChange={set('notes')} />
        </Field>

        {history?.length > 0 && (
          <details className="rounded-control border border-[var(--color-hairline)] px-4 py-3">
            <summary className="cursor-pointer text-body font-medium text-ink flex items-center gap-2"><History size={14} /> Change history ({history.length})</summary>
            <div className="mt-3 flex flex-col gap-2 max-h-48 overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="text-body text-ink-secondary">
                  <span className="text-ink font-medium">{FIELD_LABELS[h.field] || h.field}</span>
                  {h.field !== 'reset' && <>: {h.old_value ?? '—'} → {h.new_value ?? '—'}</>}
                  <span className="text-ink-muted"> · {h.reason} · {h.edited_by || 'unknown'} · {new Date(h.edited_at).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          </details>
        )}

        {error && <div className="px-4 py-3 rounded-control bg-mauve-soft text-body text-mauve">{error}</div>}

        <div className="flex items-center gap-2 pt-1">
          {(row.is_edited || row.extra_lines?.length > 0) && <Button variant="ghost" icon={RotateCcw} onClick={handleReset} disabled={saving}>Reset to calculated</Button>}
          <div className="flex-1 text-caption text-ink-muted">
            {changedFields.length ? `${changedFields.length} change(s)` : 'No changes yet'}{!reason.trim() && changedFields.length ? ' · add a reason to save' : ''}
          </div>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving || !canSave}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </div>
    </Modal>
  );
}
