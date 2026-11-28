// One letter per day in the attendance grid, the Excel export and the totals.
// P present · L late · H half-day · A absent · LV company leave · HO holiday · W weekly off · – not joined
import { beforeJoining } from './attendanceStatus';

export const CODES = {
  P: { label: 'Present', chip: 'bg-success-bg text-success', xlsx: ['FFEEF8F2', 'FF1E8E55'] },
  L: { label: 'Late', chip: 'bg-warning-bg text-warning', xlsx: ['FFFBF5E6', 'FF946510'] },
  H: { label: 'Half-day', chip: 'bg-info-bg text-info', xlsx: ['FFEDF5FC', 'FF1A6FB5'] },
  A: { label: 'Absent', chip: 'bg-danger-bg text-danger', xlsx: ['FFFCF0EE', 'FFC4412B'] },
  LV: { label: 'Company leave', chip: 'bg-brand-subtle text-link', xlsx: ['FFE5F4FF', 'FF0A6FC2'] },
  HO: { label: 'Holiday', chip: 'bg-brand-subtle text-link', xlsx: ['FFE5F4FF', 'FF0A6FC2'] },
  W: { label: 'Weekly off', chip: 'text-text-tertiary', xlsx: [null, 'FF8C8C8C'] },
  '–': { label: 'Not joined', chip: 'text-text-disabled', xlsx: [null, 'FFB3B3B3'] },
  '': { label: '', chip: '', xlsx: [null, null] },
};

export const LEGEND = ['P', 'L', 'H', 'A', 'LV'];

function kind(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'none';
  if (s.startsWith('present')) return 'present';
  if (s.startsWith('half')) return 'half';
  if (s === 'absent') return 'absent';
  if (s.startsWith('leave')) return 'leave';
  if (s === 'holiday') return 'holiday';
  if (s === 'weekend' || s === 'weekly off') return 'weekend';
  return 'none';
}

/** The code shown for one employee on one day (day comes from daysInRange). */
export function dayCode(record, day, employee) {
  if (beforeJoining(employee, day.iso) && !record?.in_time) return '–';
  // Future days are never counted (any row stored for them is ignored, as in payroll).
  if (day.isFuture) return day.isWeekend ? 'W' : '';
  switch (kind(record?.status)) {
    case 'present': return record.is_late ? 'L' : 'P';
    case 'half': return 'H';
    case 'absent': return 'A';
    case 'leave': return 'LV';
    case 'holiday': return 'HO';
    case 'weekend': return 'W';
    default: return day.isWeekend ? 'W' : 'A'; // a past working day with no record is an absence
  }
}

/** Row totals: P counts present + late + half a day per half-day. */
export function rowTotals(codes) {
  let p = 0; let l = 0; let a = 0;
  for (const c of codes) {
    if (c === 'P') p += 1;
    else if (c === 'L') { p += 1; l += 1; } else if (c === 'H') p += 0.5;
    else if (c === 'A') a += 1;
  }
  return { p, l, a };
}

/** Status values the API accepts when a day is edited. */
export function editableStatus(record) {
  const k = kind(record?.status);
  return k === 'half' ? 'half-day' : k === 'absent' ? 'absent' : k === 'present' ? 'present' : null;
}
