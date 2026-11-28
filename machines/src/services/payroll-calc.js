// Pure payroll calculation — no database access, so it can be unit-tested.
//
// Rules (BSIPL):
// - Salary is earned per calendar day: base × paid_days ÷ days_in_month.
//   A full month present always pays the full base salary, in any month length.
// - Weekly offs and holidays are paid. Future days (month still running) are paid provisionally.
// - Absent days and days before the joining date are unpaid. A half-day is half paid.
// - A weekly off is unpaid if the employee was absent more than 5 working days in a row around it.
// - Company leave (festivals etc.) is paid unless the leave is marked unpaid; never "absent".
// - Overtime: hours beyond `otThresholdHours` (default 8) a day, at least `otMinHours`
//   (default 0.5), paid at (base ÷ 30 ÷ threshold) × `otRate` per hour — only if the employee
//   is overtime-eligible AND their device counts overtime, and not on "discard overtime" days.
// - No PF, no professional tax: net pay = total earnings.

const { addDays, dayName, normaliseStatus } = require('../utils/attendance-utils');

const DEFAULT_OT = { otThresholdHours: 8, otMinHours: 0.5, otRate: 1 };
const PENALTY_STREAK = 5;

const round2 = (n) => Math.round(n * 100) / 100;
const inr = (n) => `₹${round2(n).toLocaleString('en-IN')}`;

/**
 * Decide what each day of the month counts as for one employee.
 * statusByDate covers the month plus a look-back/look-ahead window (for the streak rule).
 */
function classifyDays({ bounds, statusByDate, weekendDays, holidaySet, joiningDate, today, knownStart, knownEnd, leaveDays = new Map() }) {
  const kindOf = (date) => {
    if (joiningDate && date < joiningDate) return 'not-joined';
    const stored = normaliseStatus(statusByDate[date]);
    if (stored === 'present' || stored === 'half-day') return stored;
    const lv = leaveDays.get(date);
    if (lv) return lv.paid === false ? 'unpaid-leave' : 'leave';
    if (stored === 'leave') return 'leave';
    if (date > today) return holidaySet.has(date) || weekendDays.has(dayName(date)) ? 'weekend' : 'future';
    if (holidaySet.has(date)) return 'holiday';
    if (stored === 'absent') return 'absent';
    if (stored === 'holiday') return 'holiday';
    if (weekendDays.has(dayName(date)) || stored === 'weekend') return 'weekend';
    return 'absent'; // working day with no record
  };

  const days = [];
  for (let i = 0; i < bounds.days; i++) {
    const date = addDays(bounds.start, i);
    days.push({ date, kind: kindOf(date) });
  }

  // Weekly-off penalty: count consecutive absences touching this off day on either side.
  const absentRun = (from, step) => {
    let n = 0;
    for (let d = addDays(from, step), guard = 0; guard < 40; d = addDays(d, step), guard++) {
      if (d < (knownStart || bounds.start) || d > (knownEnd || bounds.end)) break; // no data loaded there
      const k = kindOf(d);
      if (k === 'absent') n++;
      else if (k === 'weekend' || k === 'holiday') continue; // other days off don't break the run
      else break;
    }
    return n;
  };
  for (const day of days) {
    if (day.kind !== 'weekend') continue;
    const streak = absentRun(day.date, -1) + absentRun(day.date, 1);
    if (streak > PENALTY_STREAK) day.kind = 'weekend-penalised';
  }
  return days;
}

/**
 * Compute one employee's payroll row.
 * @returns {{ record, overtimeDays }}
 */
function computeEmployeePayroll({ employee, salary, attendance, bounds, weekendDays, holidaySet, today, monthDate, knownStart, knownEnd, leaveDays, ot = {}, deviceOtEnabled = true }) {
  const { otThresholdHours, otMinHours, otRate } = { ...DEFAULT_OT, ...ot };
  const base = Number(salary.base_salary) || 0;
  const statusByDate = {};
  for (const a of attendance) statusByDate[a.work_date] = a.status;

  const days = classifyDays({
    bounds, statusByDate, weekendDays, holidaySet,
    joiningDate: employee.joining_date ? String(employee.joining_date).slice(0, 10) : null,
    today, knownStart, knownEnd, leaveDays,
  });

  const count = (k) => days.filter((d) => d.kind === k).length;
  const absent = count('absent');
  const half = count('half-day');
  const penalised = count('weekend-penalised');
  const notJoined = count('not-joined');
  const future = count('future');
  const present = count('present');

  const leave = count('leave');
  const unpaidLeave = count('unpaid-leave');
  const unpaid = absent + penalised + notJoined + unpaidLeave + half * 0.5;
  const paidDays = Math.max(0, bounds.days - unpaid);
  const perDay = base / bounds.days;
  const baseEarned = perDay * paidDays;

  // Overtime
  const hourlyRate = (base / 30 / otThresholdHours) * otRate;
  let otHours = 0;
  const overtimeDays = [];
  if (employee.overtime_eligible !== false && deviceOtEnabled !== false) {
    for (const a of attendance) {
      if (a.work_date < bounds.start || a.work_date > bounds.end || a.discard_overtime) continue;
      const hrs = Number(a.total_hours) || 0;
      const excess = hrs - otThresholdHours;
      if (excess >= otMinHours) {
        otHours += excess;
        overtimeDays.push({
          work_date: a.work_date,
          enroll_number: employee.enroll_number,
          hours_worked: hrs,
          overtime_hours: round2(excess),
          hourly_rate: round2(hourlyRate),
          overtime_amount: round2(excess * hourlyRate),
        });
      }
    }
  }
  const otAmount = otHours * hourlyRate;
  const totalEarnings = baseEarned + otAmount;

  const notes = [`Base ${inr(base)} ÷ ${bounds.days} days × ${round2(paidDays)} paid days = ${inr(baseEarned)}`];
  if (absent) notes.push(`${absent} day(s) absent`);
  if (half) notes.push(`${half} half-day(s)`);
  if (penalised) notes.push(`${penalised} weekly off(s) unpaid — more than ${PENALTY_STREAK} days absent in a row`);
  if (notJoined) notes.push(`${notJoined} day(s) before joining`);
  if (leave) notes.push(`${leave} day(s) company leave (paid)`);
  if (unpaidLeave) notes.push(`${unpaidLeave} day(s) company leave (unpaid)`);
  if (employee.overtime_eligible === false) notes.push('Not eligible for overtime');
  else if (deviceOtEnabled === false) notes.push('Overtime not counted at this employee’s device');
  if (future) notes.push(`${future} future day(s) counted as paid (provisional)`);
  if (otHours) notes.push(`+${inr(otAmount)} overtime (${round2(otHours)} h × ${inr(hourlyRate)})`);

  return {
    overtimeDays,
    record: {
      employee_id: employee.id,
      payroll_month: monthDate,
      total_days: bounds.days,
      working_days: bounds.days - count('weekend') - penalised - count('holiday'),
      days_attended: present + half,
      days_absent: absent + penalised,
      days_half: half,
      one_day_salary: round2(perDay),
      base_salary_earned: round2(baseEarned),
      overtime_hours: round2(otHours),
      overtime_amount: round2(otAmount),
      total_earnings: round2(totalEarnings),
      professional_tax: 0,
      provident_fund: 0,
      total_deductions: 0,
      net_pay: round2(totalEarnings),
      status: 'draft',
      locked: false,
      notes: notes.join('\n'),
    },
  };
}

/** Pick the salary structure that applies to the month (latest one starting on/before month end). */
function salaryForMonth(structures, bounds) {
  const byStart = [...structures].sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)));
  const match = byStart.find((s) => String(s.effective_from).slice(0, 10) <= bounds.end
    && (!s.effective_to || String(s.effective_to).slice(0, 10) >= bounds.start));
  // No structure covers the month (e.g. salary was first recorded after it): use the earliest one.
  return match || byStart[byStart.length - 1] || null;
}

module.exports = { computeEmployeePayroll, salaryForMonth, classifyDays };
