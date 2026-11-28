// Monthly attendance register — one row per employee, one code per day, plus totals.
// Uses the same day rules as payroll (services/payroll-calc.js), so the report and the
// salary always agree.
//
// Codes: P present · L late · H half-day · A absent · LV company leave (paid) · UL unpaid leave
//        WO weekly off · WX weekly off not paid (absence streak) · HO holiday · NJ not joined · '' future
const { supabase } = require('../config/supabase');
const { monthBounds, localDateStr, addDays, weekendSet, normaliseStatus, fetchAll } = require('../utils/attendance-utils');
const { classifyDays } = require('./payroll-calc');
const { loadLeaves, leaveDaysFor } = require('./company-leaves');

const CODE = {
  present: 'P', 'half-day': 'H', absent: 'A', leave: 'LV', 'unpaid-leave': 'UL', weekend: 'WO',
  'weekend-penalised': 'WX', holiday: 'HO', 'not-joined': 'NJ', future: '',
};

async function buildRegister(month, { department = null } = {}) {
  const bounds = monthBounds(month);
  const today = localDateStr();
  const windowStart = addDays(bounds.start, -14);
  const windowEnd = addDays(bounds.end, 14);

  const [employees, rulesRes, attendance, holidaysRes, devicesRes, leaves] = await Promise.all([
    fetchAll(() => supabase.from('employees')
      .select('id, enroll_number, name, department, designation, joining_date, primary_device_id, is_active, overtime_eligible')
      .eq('is_deleted', false).order('name')),
    supabase.from('attendance_rules').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle(),
    fetchAll(() => supabase.from('daily_attendance')
      .select('id, enroll_number, work_date, status, in_time, out_time, total_hours, is_late, discard_overtime')
      .gte('work_date', windowStart).lte('work_date', windowEnd).order('work_date').order('id')),
    supabase.from('holidays').select('holiday_date, holiday_name').gte('holiday_date', bounds.start).lte('holiday_date', bounds.end),
    supabase.from('devices').select('*'),
    loadLeaves(windowStart, windowEnd),
  ]);
  for (const r of [rulesRes, holidaysRes, devicesRes]) if (r.error) throw r.error;

  const rules = rulesRes.data || {};
  const weekendDays = weekendSet(rules.weekend_days);
  const holidaySet = new Set((holidaysRes.data || []).map((h) => String(h.holiday_date).slice(0, 10)));
  const otThreshold = Number(rules.working_hours_per_day) > 0 ? Number(rules.working_hours_per_day) : 8;
  const otMin = (Number.isFinite(Number(rules.ot_min_minutes)) ? Number(rules.ot_min_minutes) : 30) / 60;
  const deviceOt = Object.fromEntries((devicesRes.data || []).map((d) => [d.id, d.overtime_enabled !== false]));
  const deviceName = Object.fromEntries((devicesRes.data || []).map((d) => [d.id, d.name]));

  const byEnroll = {};
  for (const a of attendance) (byEnroll[a.enroll_number] ||= []).push(a);

  const dates = Array.from({ length: bounds.days }, (_, i) => addDays(bounds.start, i));
  const rows = [];
  for (const emp of employees) {
    if (department && emp.department !== department) continue;
    const recs = byEnroll[emp.enroll_number] || [];
    const inMonth = recs.filter((a) => a.work_date >= bounds.start && a.work_date <= bounds.end);
    const worked = inMonth.some((a) => ['present', 'half-day'].includes(normaliseStatus(a.status)));
    if (!emp.is_active && !worked) continue;
    if (emp.joining_date && String(emp.joining_date).slice(0, 10) > bounds.end) continue;

    const statusByDate = Object.fromEntries(recs.map((a) => [a.work_date, a.status]));
    const recByDate = Object.fromEntries(inMonth.map((a) => [a.work_date, a]));
    const days = classifyDays({
      bounds, statusByDate, weekendDays, holidaySet,
      joiningDate: emp.joining_date ? String(emp.joining_date).slice(0, 10) : null,
      today, knownStart: windowStart, knownEnd: windowEnd < today ? windowEnd : today,
      leaveDays: leaveDaysFor(leaves, emp, windowStart, windowEnd),
    });

    const otAllowed = emp.overtime_eligible !== false && (!emp.primary_device_id || deviceOt[emp.primary_device_id] !== false);
    const t = { present: 0, late: 0, half: 0, absent: 0, leave: 0, weekly_off: 0, holiday: 0, not_joined: 0, paid_days: 0, hours: 0, ot_hours: 0 };
    const cells = days.map(({ date, kind }) => {
      const r = recByDate[date];
      let code = CODE[kind] ?? '';
      if (kind === 'present' && r?.is_late) code = 'L';
      if (kind === 'present') { t.present++; if (r?.is_late) t.late++; }
      if (kind === 'half-day') t.half++;
      if (kind === 'absent' || kind === 'weekend-penalised') t.absent++;
      if (kind === 'leave' || kind === 'unpaid-leave') t.leave++;
      if (kind === 'weekend') t.weekly_off++;
      if (kind === 'holiday') t.holiday++;
      if (kind === 'not-joined') t.not_joined++;
      const hrs = Number(r?.total_hours) || 0;
      t.hours += hrs;
      if (otAllowed && !r?.discard_overtime && hrs - otThreshold >= otMin) t.ot_hours += hrs - otThreshold;
      return { date, code, in: r?.in_time ? String(r.in_time).slice(11, 16) : null, out: r?.out_time ? String(r.out_time).slice(11, 16) : null, hours: hrs || null };
    });
    const unpaid = t.absent + t.not_joined + days.filter((d) => d.kind === 'unpaid-leave').length + t.half * 0.5;
    t.paid_days = Math.max(0, bounds.days - unpaid);
    t.hours = Math.round(t.hours * 100) / 100;
    t.ot_hours = Math.round(t.ot_hours * 100) / 100;

    rows.push({
      employee: { id: emp.id, enroll_number: emp.enroll_number, name: emp.name, department: emp.department || 'Unassigned', designation: emp.designation, device: deviceName[emp.primary_device_id] || null, joining_date: emp.joining_date },
      days: cells, totals: t,
    });
  }
  return {
    month: bounds.yearMonth, start: bounds.start, end: bounds.end, dates,
    weekend_days: [...weekendDays], holidays: holidaysRes.data || [],
    leaves: leaves.filter((l) => String(l.end_date) >= bounds.start && String(l.start_date) <= bounds.end),
    company: rules.company_name || null, rows,
  };
}

module.exports = { buildRegister, CODE };
