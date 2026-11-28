// Run: node --test testing/payroll-calc.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeEmployeePayroll, currentSalary } = require('../machines/src/services/payroll-calc');
const { monthBounds, weekendSet, addDays, dayName, localDateStr } = require('../machines/src/utils/attendance-utils');

const emp = (extra = {}) => ({ id: 'e1', enroll_number: 101, overtime_eligible: true, ...extra });
const sundays = new Set(['sunday']);

/** Build a month of attendance: every non-Sunday 'Present' 9h unless overridden. */
function month(ym, overrides = {}) {
  const b = monthBounds(ym);
  const rows = [];
  for (let i = 0; i < b.days; i++) {
    const d = addDays(b.start, i);
    if (overrides[d] === null) continue;
    const status = overrides[d] ?? (dayName(d) === 'sunday' ? 'Weekend' : 'Present');
    rows.push({ work_date: d, status, total_hours: status === 'Present' ? 9 : 0 });
  }
  return { b, rows };
}

function run(ym, rows, { base = 30000, employee = emp(), holidays = [], today = '2099-01-01', leaveDays, ot, deviceOtEnabled } = {}) {
  const b = monthBounds(ym);
  return computeEmployeePayroll({
    employee, salary: { base_salary: base }, attendance: rows, bounds: b,
    weekendDays: sundays, holidaySet: new Set(holidays), today, monthDate: b.start, leaveDays, ot, deviceOtEnabled,
  }).record;
}

test('month bounds are local, last day included', () => {
  assert.deepEqual(monthBounds('2026-01'), { yearMonth: '2026-01', start: '2026-01-01', end: '2026-01-31', days: 31 });
  assert.equal(monthBounds('2026-02').end, '2026-02-28');
  assert.equal(monthBounds('2028-02').end, '2028-02-29');
  assert.equal(monthBounds('2026-11').end, '2026-11-30');
});

test('basic pay divides salary by 30 in 28, 30 and 31-day months', () => {
  for (const ym of ['2026-02', '2026-11', '2026-12']) {
    const { rows } = month(ym);
    const r = run(ym, rows);
    assert.equal(r.one_day_salary, 1000, ym);
    assert.equal(r.base_salary_earned, 1000 * monthBounds(ym).days, ym);
    assert.match(r.notes, /÷ 30 days/);
    assert.equal(r.days_absent, 0, ym);
  }
});

test('₹24,000 with 29.5 paid days in a 31-day month earns ₹23,600 basic pay', () => {
  const { rows } = month('2026-12', { '2026-12-02': 'Half Day', '2026-12-03': 'Absent' });
  const r = run('2026-12', rows, { base: 24000 });
  assert.equal(r.total_days, 31);
  assert.equal(r.one_day_salary, 800);
  assert.equal(r.base_salary_earned, 23600);
  assert.match(r.notes, /÷ 30 days × 29\.5 paid days/);
});

test('"Half Day" (system spelling) is half paid', () => {
  const { rows } = month('2026-11', { '2026-11-03': 'Half Day' });
  const r = run('2026-11', rows);
  assert.equal(r.days_half, 1);
  assert.equal(r.base_salary_earned, 30000 - 500);
});

test('last day of the month is read (no off-by-one)', () => {
  const { rows } = month('2026-12', { '2026-12-31': 'Present' });
  const r = run('2026-12', rows);
  assert.equal(r.days_absent, 0);
});

test('absent all month pays zero, even in February', () => {
  const ov = {};
  const b = monthBounds('2026-02');
  for (let i = 0; i < b.days; i++) { const d = addDays(b.start, i); if (dayName(d) !== 'sunday') ov[d] = 'Absent'; }
  const r = run('2026-02', month('2026-02', ov).rows);
  assert.equal(r.base_salary_earned, 0);
});

test('Sunday on the 1st is not penalised for days outside the month', () => {
  // Nov 2026 starts on a Sunday; previous month not loaded → no penalty.
  const r = run('2026-11', month('2026-11').rows);
  assert.equal(r.days_absent, 0);
  assert.equal(r.base_salary_earned, 30000);
});

test('weekly off is unpaid after more than 5 consecutive absences', () => {
  const ov = {};
  for (const d of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']) ov[d] = 'Absent';
  const r = run('2026-11', month('2026-11', ov).rows);
  // Existing BSIPL rule: a weekly off touching the streak on either side is unpaid,
  // so both Sunday 1st and Sunday 8th are deducted.
  assert.equal(r.days_absent, 8);
});

test('holiday with no record is paid', () => {
  const { rows } = month('2026-11', { '2026-11-09': null });
  const r = run('2026-11', rows, { holidays: ['2026-11-09'] });
  assert.equal(r.days_absent, 0);
});

test('days before joining are unpaid but not absent', () => {
  const ov = {};
  for (let d = '2026-11-01'; d < '2026-11-16'; d = addDays(d, 1)) ov[d] = null;
  const r = run('2026-11', month('2026-11', ov).rows, { employee: emp({ joining_date: '2026-11-16' }) });
  assert.equal(r.days_absent, 0);
  assert.equal(r.base_salary_earned, 15000); // 15 of 30 days
});

test('future days are not deducted, even if an "Absent" row exists', () => {
  const { rows } = month('2026-11', { '2026-11-30': 'Absent' });
  const r = run('2026-11', rows, { today: '2026-11-28' });
  assert.equal(r.days_absent, 0);
});

test('overtime: >8h, min 30 min, eligible only', () => {
  const { rows } = month('2026-11');
  rows.find((x) => x.work_date === '2026-11-03').total_hours = 10;   // +2h
  rows.find((x) => x.work_date === '2026-11-04').total_hours = 8.25; // below 30 min → 0
  const r = run('2026-11', rows);
  assert.equal(r.overtime_hours, 4 * 0 + 2 + rows.filter((x) => x.total_hours === 9).length);
  const none = run('2026-11', rows, { employee: emp({ overtime_eligible: false }) });
  assert.equal(none.overtime_hours, 0);
  assert.equal(r.net_pay, r.total_earnings); // no deductions
});

test('draft payroll uses the latest salary effective today', () => {
  const s = currentSalary([
    { base_salary: 20000, effective_from: '2025-01-01', effective_to: '2026-06-30' },
    { base_salary: 26000, effective_from: '2026-07-01', effective_to: null },
    { base_salary: 30000, effective_from: '2026-08-01', effective_to: null },
  ], '2026-07-15');
  assert.equal(s.base_salary, 26000);
});

test('weekendSet accepts names and numbers', () => {
  assert.deepEqual([...weekendSet(['Sunday', 6])], ['sunday', 'saturday']);
  assert.match(localDateStr(), /^\d{4}-\d{2}-\d{2}$/);
});

test('company leave (no punches) is paid and never absent', () => {
  const lv = new Map([['2026-11-09', { paid: true }], ['2026-11-10', { paid: true }]]);
  const { rows } = month('2026-11', { '2026-11-09': 'Absent', '2026-11-10': null });
  const r = run('2026-11', rows, { leaveDays: lv });
  assert.equal(r.days_absent, 0);
  assert.equal(r.base_salary_earned, 30000);
});

test('unpaid company leave is unpaid but not counted as absent', () => {
  const lv = new Map([['2026-11-09', { paid: false }]]);
  const r = run('2026-11', month('2026-11', { '2026-11-09': null }).rows, { leaveDays: lv });
  assert.equal(r.days_absent, 0);
  assert.equal(r.base_salary_earned, 29000);
});

test('working on a company leave day counts as present (overtime rules apply)', () => {
  const lv = new Map([['2026-11-09', { paid: true }]]);
  const r = run('2026-11', month('2026-11').rows, { leaveDays: lv });
  assert.equal(r.days_absent, 0);
  assert.equal(r.base_salary_earned, 30000);
});

test('overtime settings: threshold and minimum decide which hours qualify', () => {
  const { rows } = month('2026-11');
  for (const x of rows) x.total_hours = x.status === 'Present' ? 9 : 0; // +1 h on 25 days at 8 h threshold
  const r9 = run('2026-11', rows, { ot: { otThresholdHours: 9 } });
  assert.equal(r9.overtime_hours, 0);                       // 9 h day, threshold 9 → none
  const rMin = run('2026-11', rows, { ot: { otMinHours: 1.5 } });
  assert.equal(rMin.overtime_hours, 0);                     // 1 h below 1.5 h minimum
});

test('overtime uses salary divided by 30 and 9 in months of different lengths', () => {
  for (const ym of ['2026-02', '2026-11', '2026-12']) {
    const rows = [{ work_date: `${ym}-03`, status: 'Present', total_hours: 12 }];
    for (const threshold of [8, 9]) {
      const r = run(ym, rows, { base: 15000, ot: { otThresholdHours: threshold } });
      assert.equal(r.overtime_hours, 12 - threshold);
      assert.equal(r.overtime_amount, threshold === 8 ? 222.22 : 166.67);
    }
  }
});

test('no overtime when the device does not count overtime', () => {
  const { rows } = month('2026-11');
  const r = run('2026-11', rows, { deviceOtEnabled: false });
  assert.equal(r.overtime_hours, 0);
  assert.equal(r.net_pay, r.base_salary_earned);
});
