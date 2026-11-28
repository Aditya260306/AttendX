// Company-declared days off (festivals, shutdowns…) — see database/008.
// A leave applies to everyone, or only to listed departments / devices / employees.
const { supabase } = require('../config/supabase');
const { addDays } = require('../utils/attendance-utils');

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST116']);

/** Leaves overlapping [start, end]. Returns [] if migration 008 hasn't been run yet. */
async function loadLeaves(start, end) {
  const { data, error } = await supabase.from('company_leaves')
    .select('id, name, start_date, end_date, paid, scope, scope_values')
    .lte('start_date', end).gte('end_date', start);
  if (error) {
    if (MISSING_TABLE.has(error.code) || /company_leaves/.test(error.message || '')) return [];
    throw error;
  }
  return data || [];
}

/** Does this leave cover this employee? employee needs id, department, primary_device_id. */
function appliesTo(leave, employee) {
  const values = (leave.scope_values || []).map(String);
  switch (leave.scope) {
    case 'all': return true;
    case 'departments': return values.includes(String(employee.department || ''));
    case 'devices': return values.includes(String(employee.primary_device_id || ''));
    case 'employees': return values.includes(String(employee.id)) || values.includes(String(employee.enroll_number));
    default: return false;
  }
}

/** Map date → leave for one employee, limited to [start, end]. */
function leaveDaysFor(leaves, employee, start, end) {
  const days = new Map();
  for (const lv of leaves) {
    if (!appliesTo(lv, employee)) continue;
    const from = String(lv.start_date).slice(0, 10) > start ? String(lv.start_date).slice(0, 10) : start;
    const to = String(lv.end_date).slice(0, 10) < end ? String(lv.end_date).slice(0, 10) : end;
    for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, lv);
  }
  return days;
}

module.exports = { loadLeaves, appliesTo, leaveDaysFor };
