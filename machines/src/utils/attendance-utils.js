// Shared helpers for dates, attendance statuses and Supabase paging.
// All dates are plain 'YYYY-MM-DD' strings in local (IST) calendar terms —
// never use Date#toISOString() for calendar dates, it shifts IST dates back a day.

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date of a Date object as YYYY-MM-DD. */
function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse YYYY-MM-DD into a local Date at noon (noon avoids DST/offset edge cases). */
function parseDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** Add n days to a YYYY-MM-DD string. */
function addDays(str, n) {
  const d = parseDate(str);
  d.setDate(d.getDate() + n);
  return localDateStr(d);
}

/** Day-of-week name (lowercase) for a YYYY-MM-DD string. */
function dayName(str) {
  return DAY_NAMES[parseDate(str).getDay()];
}

/** { start, end, days, yearMonth } for 'YYYY-MM' or 'YYYY-MM-DD'. */
function monthBounds(month) {
  const yearMonth = String(month).slice(0, 7);
  const [y, m] = yearMonth.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  return { yearMonth, start: `${yearMonth}-01`, end: `${yearMonth}-${pad(days)}`, days };
}

/** Normalise weekend_days config (names or 0–6 numbers) into a Set of lowercase names. */
function weekendSet(raw) {
  const list = Array.isArray(raw) && raw.length ? raw : ['Sunday'];
  return new Set(list.map((d) => (typeof d === 'number' ? DAY_NAMES[d] : String(d).toLowerCase().trim())));
}

/**
 * Canonical status for any stored spelling.
 * Returns one of: present | half-day | absent | weekend | holiday | leave | none
 */
function normaliseStatus(raw) {
  if (!raw) return 'none';
  const s = String(raw).toLowerCase().trim();
  if (s === 'present' || s === 'present (no out)' || s === 'present-no-out') return 'present';
  if (s === 'half day' || s === 'half-day' || s === 'halfday') return 'half-day';
  if (s === 'absent') return 'absent';
  if (s === 'weekend' || s === 'weekly off') return 'weekend';
  if (s === 'holiday') return 'holiday';
  if (s.startsWith('leave')) return 'leave';
  return 'none';
}

/**
 * Fetch every row of a Supabase query (PostgREST caps each response at 1,000 rows).
 * Pages are requested `parallel` at a time, so a month of attendance (~1,300 rows) costs one
 * round trip instead of two. `build()` must return a fresh query builder with a stable .order().
 */
async function fetchAll(build, pageSize = 1000, parallel = 4) {
  const rows = [];
  for (let from = 0; ; from += pageSize * parallel) {
    const batch = await Promise.all(Array.from({ length: parallel }, (_, i) =>
      build(false).range(from + i * pageSize, from + (i + 1) * pageSize - 1)));
    for (const { data, error } of batch) {
      if (error) throw error;
      rows.push(...(data || []));
    }
    if (batch.some(({ data }) => !data || data.length < pageSize)) return rows;
  }
}

module.exports = { DAY_NAMES, localDateStr, parseDate, addDays, dayName, monthBounds, weekendSet, normaliseStatus, fetchAll };

/** Copy only allowed keys that are present in obj. */
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
  return out;
}
module.exports.pick = pick;
