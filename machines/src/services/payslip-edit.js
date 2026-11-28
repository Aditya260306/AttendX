// Rules for editing a payslip by hand (PUT /api/payroll/:id). Pure — no database.
// Totals are always recalculated: total earnings = basic earned + overtime + extra lines,
// net pay = total earnings (no PF / tax).

const EDITABLE_NUMBERS = ['total_days', 'days_attended', 'days_absent', 'days_half', 'one_day_salary',
  'base_salary_earned', 'overtime_hours', 'overtime_amount'];
const MAX_LINES = 20;
const round2 = (n) => Math.round(Number(n) * 100) / 100;

/**
 * @param existing  the current payroll row
 * @param body      request body: numbers, notes, extra_lines, reason
 * @returns {{error: string}} or {{patch: object, changes: [field, old, new][], reason: string}}
 */
function buildPayslipPatch(existing, body = {}) {
  if (existing.locked) return { error: 'This slip is finalised and locked. Unlock it before editing.' };
  const reason = String(body.reason || '').trim();
  if (!reason) return { error: 'Please give a reason for the change' };

  const patch = {};
  for (const key of EDITABLE_NUMBERS) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (body[key] === null || body[key] === '' || !Number.isFinite(n) || n < 0) return { error: `${key} must be a number ≥ 0` };
    patch[key] = round2(n);
  }
  if (body.notes !== undefined) patch.notes = String(body.notes ?? '').slice(0, 4000);

  if (body.extra_lines !== undefined) {
    if (!('extra_lines' in existing)) return { error: 'Extra payslip lines need database update 008 — run it in Supabase first.' };
    const lines = body.extra_lines;
    if (!Array.isArray(lines) || lines.length > MAX_LINES) return { error: `extra_lines must be a list (max ${MAX_LINES})` };
    const clean = [];
    for (const l of lines) {
      const label = String(l?.label || '').trim().slice(0, 60);
      const amount = Number(l?.amount);
      if (!label || l?.amount === '' || l?.amount == null || !Number.isFinite(amount)) {
        return { error: 'Each extra line needs a label and an amount' };
      }
      clean.push({ label, amount: round2(amount) });
    }
    patch.extra_lines = clean;
  }
  if (!Object.keys(patch).length) return { error: 'Nothing to change' };

  const merged = { ...existing, ...patch };
  const extras = (merged.extra_lines || []).reduce((sum, l) => sum + Number(l.amount || 0), 0);
  const total = round2(Number(merged.base_salary_earned || 0) + Number(merged.overtime_amount || 0) + extras);
  if (total < 0) return { error: 'Net pay can’t be below zero' };
  patch.total_earnings = total;
  patch.total_deductions = 0;
  patch.net_pay = total;
  if ('is_edited' in existing) patch.is_edited = true;

  const same = (a, b) => (typeof b === 'number' ? Number(a) === b : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
  const changes = Object.keys(patch)
    .filter((k) => !['is_edited', 'total_deductions'].includes(k) && !same(existing[k], patch[k]))
    .map((k) => [k, existing[k], patch[k]]);

  return { patch, changes, reason };
}

module.exports = { buildPayslipPatch, EDITABLE_NUMBERS, round2 };
