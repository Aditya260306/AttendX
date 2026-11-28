// Phase 4 features: payslip editing, company leave, monthly register, paging helper.
// Run: node --test testing/features.test.cjs   (no database needed — Supabase is stubbed)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// ── Stub Supabase before any module that imports it is loaded ──────────────────────
const tables = {};
const writes = {};
function query(table) {
  let single = false;
  let range = null;
  let result;
  const q = {
    select() { return q; }, eq() { return q; }, neq() { return q; }, gte() { return q; }, lte() { return q; },
    order() { return q; }, limit() { return q; }, or() { return q; },
    maybeSingle() { single = true; return q; },
    range(from, to) { range = [from, to]; return q; },
    upsert(rows) {
      writes[table] = rows;
      result = rows.map((row) => ({ id: `slip-${row.employee_id}`, ...row }));
      return q;
    },
    delete() { result = []; return q; },
    in() { return q; },
    then(resolve, reject) {
      let data = result ?? tables[table] ?? [];
      if (range) data = data.slice(range[0], range[1] + 1);
      if (single) data = data[0] ?? null;
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    },
  };
  return q;
}
const supabasePath = path.join(__dirname, '../machines/src/config/supabase.js');
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: { supabase: { from: query } } };

const { buildPayslipPatch } = require('../machines/src/services/payslip-edit');
const { appliesTo, leaveDaysFor } = require('../machines/src/services/company-leaves');
const { buildRegister } = require('../machines/src/services/register');
const { recomputeRange } = require('../machines/src/services/attendance-calc');
const { computePayroll } = require('../machines/src/controllers/payroll.controller');
const { fetchAll, monthBounds, normaliseStatus } = require('../machines/src/utils/attendance-utils');

test('attendance recalculation applies separate reporting times and late cutoffs', async () => {
  const date = '2026-11-13';
  tables.attendance_rules = [{ shift_start: '09:00:00', grace_period_minutes: 15 }];
  tables.devices = [
    { id: 'factory', shift_start: '09:00:00', late_after: '09:10:00' },
    { id: 'office', shift_start: '10:00:00', late_after: '10:10:00' },
    { id: 'legacy', shift_start: '09:00:00' },
  ];
  tables.employees = ['factory', 'office', 'legacy'].map((id, index) => ({ enroll_number: index + 1, primary_device_id: id }));
  tables.raw_punches = ['09:10:01', '10:10:00', '09:11:00'].map((time, index) => ({
    enroll_number: index + 1, punch_time: `${date} ${time}`,
  }));
  const { preview } = await recomputeRange(date, date, { dryRun: true });
  assert.deepEqual(preview.map((row) => [row.is_late, row.late_by_mins]), [[true, 10], [false, 10], [false, 11]]);
});

// ── Payslip editing ───────────────────────────────────────────────────────────────
const slip = (extra = {}) => ({
  id: 's1', locked: false, base_salary_earned: 10000, overtime_amount: 500, overtime_hours: 5,
  total_earnings: 10500, net_pay: 10500, extra_lines: [], is_edited: false, ...extra,
});

test('payslip edit: reason is required', () => {
  assert.match(buildPayslipPatch(slip(), { base_salary_earned: 9000 }).error, /reason/);
});

test('payslip edit: locked slip cannot be edited', () => {
  assert.match(buildPayslipPatch(slip({ locked: true }), { reason: 'x', base_salary_earned: 1 }).error, /locked/);
});

test('payslip edit: totals recalculated, net = earnings, no deductions', () => {
  const r = buildPayslipPatch(slip(), {
    reason: 'bonus', base_salary_earned: 9000.456,
    extra_lines: [{ label: 'Diwali bonus', amount: 1000 }, { label: 'Advance recovery', amount: -250 }],
  });
  assert.equal(r.error, undefined);
  assert.equal(r.patch.base_salary_earned, 9000.46);
  assert.equal(r.patch.total_earnings, 10250.46);
  assert.equal(r.patch.net_pay, 10250.46);
  assert.equal(r.patch.total_deductions, 0);
  assert.equal(r.patch.is_edited, true);
  assert.deepEqual(r.changes.map((c) => c[0]).sort(), ['base_salary_earned', 'extra_lines', 'net_pay', 'total_earnings']);
});

test('payslip edit: rejects bad numbers and bad lines', () => {
  assert.match(buildPayslipPatch(slip(), { reason: 'x', overtime_hours: -1 }).error, /overtime_hours/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x', overtime_hours: 'abc' }).error, /overtime_hours/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x', overtime_hours: '' }).error, /overtime_hours/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x', extra_lines: [{ label: '', amount: 5 }] }).error, /label/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x', extra_lines: [{ label: 'a', amount: '' }] }).error, /amount/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x', extra_lines: Array(21).fill({ label: 'a', amount: 1 }) }).error, /max 20/);
  assert.match(buildPayslipPatch(slip(), { reason: 'x' }).error, /Nothing/);
});

test('payslip edit: net pay cannot go below zero', () => {
  assert.match(buildPayslipPatch(slip(), { reason: 'x', extra_lines: [{ label: 'recovery', amount: -20000 }] }).error, /below zero/);
});

test('payslip edit: extra lines need migration 008', () => {
  const old = slip();
  delete old.extra_lines;
  assert.match(buildPayslipPatch(old, { reason: 'x', extra_lines: [] }).error, /008/);
});

test('payroll recomputes an older draft with the updated salary and leaves finalised slips locked', async () => {
  tables.employees = ['draft', 'final', 'locked'].map((id, i) => ({ id, enroll_number: i + 1, is_active: true }));
  tables.payroll = [
    slip({ employee_id: 'draft', is_edited: true, extra_lines: [{ label: 'Bonus', amount: 250 }] }),
    slip({ employee_id: 'final', status: 'finalized' }),
    slip({ employee_id: 'locked', locked: true }),
  ];
  tables.salary_structure = [
    { employee_id: 'draft', base_salary: 15000, effective_from: '2023-01-01', effective_to: '2024-01-31' },
    { employee_id: 'draft', base_salary: 24000, effective_from: '2024-02-01' },
  ];
  tables.daily_attendance = [{ enroll_number: 1, work_date: '2024-01-01', status: 'Present', total_hours: 8 }];
  tables.attendance_rules = [{ weekend_days: [] }];
  tables.company_leaves = [];
  let result;
  const res = { status() { return this; }, json(body) { result = body; } };
  const body = { month: '2024-01' };

  await computePayroll({ body }, res);
  assert.equal(result.success, true);
  assert.equal(result.skipped.locked, 2);
  assert.equal(writes.payroll.length, 1);
  const [draft] = writes.payroll;
  assert.equal(draft.employee_id, 'draft');
  assert.equal(draft.one_day_salary, 800);
  assert.equal(draft.base_salary_earned, 800);
  assert.equal(draft.net_pay, 1050);
  assert.equal(draft.is_edited, false);
  assert.deepEqual(draft.extra_lines, [{ label: 'Bonus', amount: 250 }]);

  await computePayroll({ body: { ...body, preserve_edited: true } }, res);
  assert.equal(result.count, 0);
  assert.equal(result.skipped.edited, 1);
});

// ── Company leave ────────────────────────────────────────────────────────────────
const emp = { id: 'e1', enroll_number: 7, department: 'Ops', primary_device_id: 'd1' };

test('company leave: scope rules', () => {
  assert.equal(appliesTo({ scope: 'all' }, emp), true);
  assert.equal(appliesTo({ scope: 'departments', scope_values: ['Ops'] }, emp), true);
  assert.equal(appliesTo({ scope: 'departments', scope_values: ['Sales'] }, emp), false);
  assert.equal(appliesTo({ scope: 'devices', scope_values: ['d1'] }, emp), true);
  assert.equal(appliesTo({ scope: 'employees', scope_values: ['e1'] }, emp), true);
  assert.equal(appliesTo({ scope: 'employees', scope_values: [7] }, emp), true);
  assert.equal(appliesTo({ scope: 'employees', scope_values: ['e2'] }, emp), false);
  assert.equal(appliesTo({ scope: 'bogus' }, emp), false);
});

test('company leave: days clipped to the requested window', () => {
  const lv = { scope: 'all', start_date: '2026-10-30', end_date: '2026-11-02' };
  assert.deepEqual([...leaveDaysFor([lv], emp, '2026-11-01', '2026-11-30').keys()], ['2026-11-01', '2026-11-02']);
  assert.equal(leaveDaysFor([{ ...lv, scope: 'departments', scope_values: ['Sales'] }], emp, '2026-11-01', '2026-11-30').size, 0);
});

// ── Paging helper ────────────────────────────────────────────────────────────────
test('fetchAll: reads every page past the 1,000-row cap', async () => {
  tables.big = Array.from({ length: 4321 }, (_, i) => ({ i }));
  const rows = await fetchAll(() => query('big'), 1000, 2);
  assert.equal(rows.length, 4321);
  assert.equal(rows[4320].i, 4320);
});

test('monthBounds and normaliseStatus', () => {
  assert.deepEqual(monthBounds('2026-02'), { yearMonth: '2026-02', start: '2026-02-01', end: '2026-02-28', days: 28 });
  assert.equal(normaliseStatus('Present (no out)'), 'present');
  assert.equal(normaliseStatus('Half Day'), 'half-day');
  assert.equal(normaliseStatus('Leave - Diwali'), 'leave');
  assert.equal(normaliseStatus(null), 'none');
});

// ── Monthly register (Oct 2026, Sundays off) ──────────────────────────────────────
function octoberFixture() {
  const present = (enroll, from, to, hours = {}) => {
    const rows = [];
    for (let d = from; d <= to; d++) {
      const date = `2026-10-${String(d).padStart(2, '0')}`;
      if ([4, 11, 18, 25].includes(d)) continue;
      const h = hours[d] ?? 8;
      if (h === 0) continue; // no record → absent
      rows.push({ id: rows.length + enroll * 100, enroll_number: enroll, work_date: date, status: 'Present',
        total_hours: h, in_time: `${date}T09:00:00`, out_time: `${date}T17:00:00`, is_late: d === 6 });
    }
    return rows;
  };
  tables.employees = [
    { id: 'a', enroll_number: 1, name: 'Asha', department: 'Sales', joining_date: '2026-10-15', primary_device_id: 'd2', is_active: true, overtime_eligible: true },
    { id: 'b', enroll_number: 2, name: 'Bala', department: 'Ops', joining_date: null, primary_device_id: 'd1', is_active: true, overtime_eligible: true },
    { id: 'c', enroll_number: 3, name: 'Chetan', department: 'Ops', joining_date: null, primary_device_id: 'd1', is_active: false, overtime_eligible: true },
  ];
  tables.attendance_rules = [{ weekend_days: ['Sunday'], working_hours_per_day: 8, ot_min_minutes: 30, company_name: 'BSIPL' }];
  tables.daily_attendance = [
    ...present(1, 15, 31, { 16: 10, 20: 0 }),
    ...present(2, 1, 31, { 5: 10, 20: 0 }),
  ];
  tables.holidays = [];
  tables.devices = [{ id: 'd1', name: 'Gate', overtime_enabled: true }, { id: 'd2', name: 'Office', overtime_enabled: false }];
  tables.company_leaves = [{ id: 'l1', name: 'Diwali', start_date: '2026-10-20', end_date: '2026-10-20', paid: true, scope: 'departments', scope_values: ['Ops'] }];
}

test('register: not-joined, company leave, OT eligibility by device, inactive skipped', async () => {
  octoberFixture();
  const reg = await buildRegister('2026-10');
  assert.equal(reg.dates.length, 31);
  assert.deepEqual(reg.rows.map((r) => r.employee.name), ['Asha', 'Bala']);

  const [asha, bala] = reg.rows;
  const code = (row, day) => row.days[day - 1].code;

  // Asha joined on the 15th: never absent before that; absent on the 20th (leave is Ops only).
  assert.equal(code(asha, 1), 'NJ');
  assert.equal(code(asha, 14), 'NJ');
  assert.equal(asha.totals.not_joined, 14);
  assert.equal(code(asha, 20), 'A');
  // Her device has overtime off, so 10 h on the 16th gives no OT.
  assert.equal(asha.days[15].hours, 10);
  assert.equal(asha.totals.ot_hours, 0);

  // Bala: Diwali is a paid company leave for Ops; 10 h on the 5th is 2 h OT; late on the 6th.
  assert.equal(code(bala, 20), 'LV');
  assert.equal(code(bala, 4), 'WO');
  assert.equal(code(bala, 6), 'L');
  assert.equal(bala.totals.ot_hours, 2);
  assert.equal(bala.totals.absent, 0);
  assert.equal(bala.totals.paid_days, 31);
  assert.equal(reg.company, 'BSIPL');
});

test('register: department filter', async () => {
  octoberFixture();
  const reg = await buildRegister('2026-10', { department: 'Ops' });
  assert.deepEqual(reg.rows.map((r) => r.employee.name), ['Bala']);
});

// ── Day rules found in the re-audit ───────────────────────────────────────────────
const { classifyDays } = require('../machines/src/services/payroll-calc');
const { weekendSet } = require('../machines/src/utils/attendance-utils');

test('weekly-off penalty also works with Saturday + Sunday off', () => {
  // Nov 2026: absent every working day from Mon 2nd to Fri 20th (15 working days).
  const bounds = monthBounds('2026-11');
  const statusByDate = {};
  for (let d = 2; d <= 20; d++) if (![7, 8, 14, 15].includes(d)) statusByDate[`2026-11-${String(d).padStart(2, '0')}`] = 'Absent';
  const days = classifyDays({ bounds, statusByDate, weekendDays: weekendSet(['Saturday', 'Sunday']), holidaySet: new Set(),
    today: '2099-01-01', knownStart: bounds.start, knownEnd: bounds.end });
  const kind = (d) => days[d - 1].kind;
  assert.equal(kind(7), 'weekend-penalised'); // Sat 7th: 5 before + 5 after
  assert.equal(kind(15), 'weekend-penalised'); // Sun 15th
});

test('a holiday declared after the day was stored "Absent" is paid', () => {
  const bounds = monthBounds('2026-11');
  const days = classifyDays({ bounds, statusByDate: { '2026-11-09': 'Absent' }, weekendDays: weekendSet(['Sunday']),
    holidaySet: new Set(['2026-11-09']), today: '2099-01-01', knownStart: bounds.start, knownEnd: bounds.end });
  assert.equal(days[8].kind, 'holiday');
});
