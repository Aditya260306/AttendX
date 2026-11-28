// Company leave (festivals / declared days off). Requires database/008.
// Every change recalculates attendance for the affected past days, so the grid and payroll update.
const { supabase } = require('../config/supabase');
const { recomputeRange } = require('../services/attendance-calc');
const { localDateStr } = require('../utils/attendance-utils');

const SCOPES = ['all', 'departments', 'devices', 'employees'];
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function validate(body) {
  const name = String(body.name || '').trim();
  if (!name) return 'Name is required';
  if (!isDate(body.start_date) || !isDate(body.end_date)) return 'start_date and end_date must be YYYY-MM-DD';
  if (body.end_date < body.start_date) return 'end_date must be on or after start_date';
  const scope = body.scope || 'all';
  if (!SCOPES.includes(scope)) return `scope must be one of: ${SCOPES.join(', ')}`;
  if (scope !== 'all' && (!Array.isArray(body.scope_values) || !body.scope_values.length)) return 'Choose at least one department, device or employee';
  return null;
}

const clean = (b, user) => ({
  name: String(b.name).trim(),
  start_date: b.start_date,
  end_date: b.end_date,
  paid: b.paid !== false,
  scope: b.scope || 'all',
  scope_values: (b.scope || 'all') === 'all' ? [] : b.scope_values.map(String),
  note: b.note ? String(b.note).slice(0, 500) : null,
  ...(user ? { created_by: user.email || user.id } : {}),
});

async function recomputeFor(...ranges) {
  const today = localDateStr();
  const starts = ranges.filter(Boolean).map((r) => r.start_date);
  const ends = ranges.filter(Boolean).map((r) => r.end_date);
  if (!starts.length) return null;
  const start = starts.sort()[0];
  const end = ends.sort().reverse()[0];
  if (start > today) return null; // nothing recorded yet for future days
  return recomputeRange(start, end > today ? today : end);
}

exports.listLeaves = async (req, res) => {
  try {
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : String(new Date().getFullYear());
    const { data, error } = await supabase.from('company_leaves').select('*')
      .lte('start_date', `${year}-12-31`).gte('end_date', `${year}-01-01`)
      .order('start_date');
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return res.status(503).json({ success: false, error: 'Company leave needs database update 008 — run it in Supabase first.' });
      }
      throw error;
    }
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.createLeave = async (req, res) => {
  try {
    const problem = validate(req.body);
    if (problem) return res.status(400).json({ success: false, error: problem });
    const { data, error } = await supabase.from('company_leaves').insert(clean(req.body, req.user)).select().single();
    if (error) throw error;
    const recomputed = await recomputeFor(data);
    res.status(201).json({ success: true, data, recomputed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.updateLeave = async (req, res) => {
  try {
    const problem = validate(req.body);
    if (problem) return res.status(400).json({ success: false, error: problem });
    const { data: before, error: findErr } = await supabase.from('company_leaves').select('*').eq('id', req.params.id).maybeSingle();
    if (findErr) throw findErr;
    if (!before) return res.status(404).json({ success: false, error: 'Leave not found' });
    const { data, error } = await supabase.from('company_leaves').update(clean(req.body)).eq('id', req.params.id).select().single();
    if (error) throw error;
    const recomputed = await recomputeFor(before, data);
    res.json({ success: true, data, recomputed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.deleteLeave = async (req, res) => {
  try {
    const { data: before, error } = await supabase.from('company_leaves').delete().eq('id', req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!before) return res.status(404).json({ success: false, error: 'Leave not found' });
    const recomputed = await recomputeFor(before);
    res.json({ success: true, recomputed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};
