// Daily attendance calculation (pure) + a range runner that loads everything once.
//
// Rules:
// - Future dates are never written (no "Absent" ahead of time).
// - Holiday with no punches → 'Holiday'. Holiday with punches → worked normally (hours/OT count).
// - Company leave (festival etc.) with no punches → 'Leave'.
// - No punches → 'Weekend' on a weekly off, else 'Absent'.
// - One punch → 'Present (No Out)' (flagged; hours unknown).
// - 2+ punches → hours = last − first; under the half-day threshold → 'Half Day', else 'Present'.
// - Use the primary device's late cutoff when set, otherwise reporting time + company grace.
// - Days edited by hand (is_modified) are never overwritten.

const { supabase } = require('../config/supabase');
const { localDateStr, addDays, dayName, weekendSet, fetchAll } = require('../utils/attendance-utils');
const { loadLeaves, leaveDaysFor } = require('./company-leaves');

const HALF_DAY_HOURS = 4.5;

function clockOnPunchDay(inDate, time) {
  const [hours, minutes, seconds] = String(time).split(':').map(Number);
  const clock = new Date(inDate);
  clock.setHours(hours || 0, minutes || 0, seconds || 0, 0);
  return clock;
}

function arrivalLateness(inTime, shiftStart, graceMins, lateAfter) {
  const inDate = new Date(inTime);
  const lateBy = Math.max(0, Math.floor((inDate - clockOnPunchDay(inDate, shiftStart)) / 60000));
  return { lateBy, isLate: lateAfter ? inDate > clockOnPunchDay(inDate, lateAfter) : lateBy > graceMins };
}

/** Pure: compute one employee-day row. punchTimes must be sorted ascending. */
function computeDayRow({ enroll, date, punchTimes, isHoliday, isWeekend, shiftStart, graceMins, lateAfter, leave = null }) {
  let status, inTime = null, outTime = null, totalHours = 0, lateBy = 0, isLate = false;
  if (punchTimes.length === 0) {
    status = isHoliday ? 'Holiday' : leave ? 'Leave' : isWeekend ? 'Weekend' : 'Absent';
  } else {
    inTime = punchTimes[0];
    if (!isHoliday && !isWeekend && !leave) ({ lateBy, isLate } = arrivalLateness(inTime, shiftStart, graceMins, lateAfter));
    if (punchTimes.length === 1) {
      status = 'Present (No Out)';
    } else {
      outTime = punchTimes[punchTimes.length - 1];
      totalHours = Math.round(((new Date(outTime) - new Date(inTime)) / 3600000) * 100) / 100;
      status = totalHours > 0 && totalHours < HALF_DAY_HOURS ? 'Half Day' : 'Present';
    }
  }
  return {
    enroll_number: enroll, work_date: date, in_time: inTime, out_time: outTime,
    total_hours: totalHours, status, is_late: isLate, late_by_mins: lateBy,
    computed_at: new Date().toISOString(),
  };
}

/**
 * Recompute daily_attendance for every date in [startDate, endDate] (capped at today).
 * Loads rules, employees, devices, holidays, punches and existing rows once for the whole range.
 * @returns {{ dates: number, rows: number }}
 */
async function recomputeRange(startDate, endDate, { dryRun = false } = {}) {
  const today = localDateStr();
  const last = endDate > today ? today : endDate;
  if (startDate > last) return { dates: 0, rows: 0 };

  const [rulesRes, employees, devicesRes, holidaysRes, punches, existing] = await Promise.all([
    supabase.from('attendance_rules').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle(),
    fetchAll(() => supabase.from('employees').select('id, enroll_number, department, joining_date, track_attendance, primary_device_id')
      .eq('is_deleted', false).neq('track_attendance', false).order('enroll_number')),
    supabase.from('devices').select('*'),
    supabase.from('holidays').select('holiday_date').gte('holiday_date', startDate).lte('holiday_date', last),
    fetchAll(() => supabase.from('raw_punches').select('id, enroll_number, punch_time, device_id')
      .gte('punch_time', `${startDate} 00:00:00`).lte('punch_time', `${last} 23:59:59`)
      .order('punch_time').order('id')),
    fetchAll(() => supabase.from('daily_attendance').select('id, enroll_number, work_date, is_modified')
      .gte('work_date', startDate).lte('work_date', last).eq('is_modified', true).order('id')),
  ]);
  for (const r of [rulesRes, devicesRes, holidaysRes]) if (r.error) throw r.error;
  const leaves = await loadLeaves(startDate, last);
  const leaveDays = new Map(employees.map((e) => [e.enroll_number, leaveDaysFor(leaves, e, startDate, last)]));

  const rules = rulesRes.data || {};
  const defaultShift = rules.shift_start || rules.late_arrival_time || '09:00:00';
  const graceMins = rules.grace_period_minutes ?? rules.grace_period_mins ?? 15;
  const weekendDays = weekendSet(rules.weekend_days);
  const holidaySet = new Set((holidaysRes.data || []).map((h) => String(h.holiday_date).slice(0, 10)));
  const devicesById = Object.fromEntries((devicesRes.data || []).map((d) => [d.id, d]));
  const modified = new Set(existing.map((r) => `${r.enroll_number}|${String(r.work_date).slice(0, 10)}`));

  // punches[date][enroll] = [{time, device}]
  const byDay = {};
  for (const p of punches) {
    const date = String(p.punch_time).slice(0, 10);
    ((byDay[date] ||= {})[p.enroll_number] ||= []).push(p);
  }

  const rows = [];
  let dates = 0;
  for (let date = startDate; date <= last; date = addDays(date, 1)) {
    dates++;
    const isHoliday = holidaySet.has(date);
    const isWeekend = weekendDays.has(dayName(date));
    for (const emp of employees) {
      if (modified.has(`${emp.enroll_number}|${date}`)) continue;
      // Before the date of joining nothing is recorded (not "Absent").
      if (emp.joining_date && String(emp.joining_date).slice(0, 10) > date) continue;
      let list = byDay[date]?.[emp.enroll_number] || [];
      if (emp.primary_device_id) {
        const own = list.filter((p) => p.device_id === emp.primary_device_id);
        if (own.length) list = own;
      }
      const device = devicesById[emp.primary_device_id];
      rows.push(computeDayRow({
        enroll: emp.enroll_number, date, punchTimes: list.map((p) => p.punch_time),
        isHoliday, isWeekend, shiftStart: device?.shift_start || defaultShift, graceMins, lateAfter: device?.late_after,
        leave: leaveDays.get(emp.enroll_number)?.get(date) || null,
      }));
    }
  }

  if (dryRun) return { dates, rows: rows.length, preview: rows };
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('daily_attendance').upsert(rows.slice(i, i + 500), { onConflict: 'enroll_number,work_date' });
    if (error) throw error;
  }
  return { dates, rows: rows.length };
}

module.exports = { arrivalLateness, computeDayRow, recomputeRange, HALF_DAY_HOURS };
