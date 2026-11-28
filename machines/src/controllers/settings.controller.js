const { supabase } = require('../config/supabase');
const { pick, localDateStr } = require('../utils/attendance-utils');
const { recomputeRange } = require('../services/attendance-calc');

// Holidays and weekly offs decide what a day with no punches is stored as, so past days
// are recalculated when they change. Never fails the request: the change itself is saved.
async function recomputePast(start, end) {
  const today = localDateStr();
  if (!start || start > today) return null;
  try { return await recomputeRange(start, end && end < today ? end : today); } catch (e) { return { error: e.message }; }
}
// There must be exactly one rules row; always read the oldest so every caller sees the same one.
const rulesRow = (cols = '*') => supabase.from('attendance_rules').select(cols).order('created_at', { ascending: true }).limit(1).maybeSingle();

// Get attendance rules
exports.getAttendanceRules = async (req, res) => {
  try {
    const { data, error } = await rulesRow('*');

    if (error && error.code !== 'PGRST116') throw error;

    res.json({
      success: true,
      data: data || {}
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Update attendance rules (only known fields; weekend_days must be day names)
const RULES_EDITABLE = ['late_arrival_time', 'grace_period_minutes', 'weekend_days', 'shift_start', 'shift_end',
  'working_hours_per_day', 'overtime_rate', 'ot_min_minutes'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
exports.updateAttendanceRules = async (req, res) => {
  try {
    const updates = pick(req.body, RULES_EDITABLE);
    if (updates.weekend_days !== undefined) {
      if (!Array.isArray(updates.weekend_days) || !updates.weekend_days.every((d) => DAY_NAMES.includes(d))) {
        return res.status(400).json({ success: false, error: 'weekend_days must be a list of day names, e.g. ["Sunday"]' });
      }
    }
    if (updates.grace_period_minutes !== undefined) {
      const g = Number(updates.grace_period_minutes);
      if (!Number.isInteger(g) || g < 0 || g > 240) return res.status(400).json({ success: false, error: 'grace_period_minutes must be 0–240' });
      updates.grace_period_minutes = g;
    }
    // Overtime settings: OT starts after N hours, minimum OT minutes, pay multiplier.
    const numRules = { working_hours_per_day: [1, 16], overtime_rate: [0, 5], ot_min_minutes: [0, 240] };
    for (const [k, [min, max]] of Object.entries(numRules)) {
      if (updates[k] === undefined) continue;
      const n = Number(updates[k]);
      if (!Number.isFinite(n) || n < min || n > max) return res.status(400).json({ success: false, error: `${k} must be between ${min} and ${max}` });
      updates[k] = k === 'ot_min_minutes' ? Math.round(n) : n;
    }
    for (const k of ['late_arrival_time', 'shift_start', 'shift_end']) {
      if (updates[k] !== undefined && updates[k] !== null && !/^\d{2}:\d{2}(:\d{2})?$/.test(updates[k])) {
        return res.status(400).json({ success: false, error: `${k} must be HH:MM` });
      }
    }
    if (!Object.keys(updates).length) return res.status(400).json({ success: false, error: 'No editable fields provided' });

    const { data: existing, error: findError } = await rulesRow();
    if (findError) throw findError;
    if (!existing) return res.status(404).json({ success: false, error: 'No attendance rules found' });

    const { data, error } = await supabase.from('attendance_rules').update(updates).eq('id', existing.id).select().single();
    if (error) throw error;
    // New weekly offs apply from this month on; earlier months keep how they were stored.
    const recomputed = updates.weekend_days !== undefined
      && JSON.stringify(updates.weekend_days) !== JSON.stringify(existing.weekend_days)
      ? await recomputePast(`${localDateStr().slice(0, 7)}-01`) : null;
    res.json({ success: true, message: 'Attendance rules updated successfully', data, recomputed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// Get holidays
exports.getHolidays = async (req, res) => {
  try {
    const { year } = req.query;

    let query = supabase
      .from('holidays')
      .select('*')
      .order('holiday_date');

    if (year) {
      query = query.gte('holiday_date', `${year}-01-01`)
        .lte('holiday_date', `${year}-12-31`);
    }

    const { data, error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Add holiday
exports.addHoliday = async (req, res) => {
  try {
    const { holiday_date, holiday_name, description, is_optional } = req.body;

    if (!holiday_date || !holiday_name) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: holiday_date, holiday_name'
      });
    }

    const { data, error } = await supabase
      .from('holidays')
      .insert({
        holiday_date,
        holiday_name,
        description,
        is_optional: is_optional || false
      })
      .select()
      .single();

    if (error) throw error;
    const recomputed = await recomputePast(String(data.holiday_date).slice(0, 10), String(data.holiday_date).slice(0, 10));

    res.status(201).json({
      success: true,
      message: 'Holiday added successfully',
      data,
      recomputed
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Delete holiday
exports.deleteHoliday = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('holidays')
      .delete()
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    const recomputed = await recomputePast(String(data.holiday_date).slice(0, 10), String(data.holiday_date).slice(0, 10));

    res.json({
      success: true,
      message: 'Holiday deleted successfully',
      data,
      recomputed
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get company settings
exports.getCompanySettings = async (req, res) => {
  try {
    const { data, error } = await rulesRow('company_name');

    if (error && error.code !== 'PGRST116') throw error;

    res.json({
      success: true,
      data: data || { company_name: '' }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Update company settings
exports.updateCompanySettings = async (req, res) => {
  try {
    const { company_name } = req.body;

    // Get existing record first
    const { data: existing } = await rulesRow('id');

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'No settings found'
      });
    }

    const { data, error } = await supabase
      .from('attendance_rules')
      .update({ company_name })
      .eq('id', existing.id)
      .select()
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: 'Company settings updated successfully',
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};
