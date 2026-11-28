/**
 * Normalise any status string coming from the DB into a canonical key.
 *
 * DB stores:  "Present", "Present (No Out)", "Half Day", "Absent"
 * We map all of these to: present | half-day | absent | none
 */
export function normaliseStatus(raw) {
  if (!raw) return 'none';
  const s = raw.toLowerCase().trim();
  if (s === 'present' || s === 'present (no out)') return 'present';
  if (s === 'half day' || s === 'half-day' || s === 'halfday') return 'half-day';
  if (s === 'absent') return 'absent';
  if (s === 'leave' || s.startsWith('leave')) return 'leave';
  if (s === 'holiday') return 'holiday';
  return 'none';
}

export const STATUS_LABELS = {
  present:    'Present',
  'half-day': 'Half-day',
  absent:     'Absent',
  weekend:    'Weekend',
  leave:      'Company leave',
  holiday:    'Holiday',
  none:       'No record',
};

/**
 * Theme-aware color for each status.
 * Uses CSS variables so light/dark mode works automatically.
 */
export function statusColor(status) {
  switch (status) {
    case 'present':   return 'var(--color-sage)';
    case 'half-day':  return 'color-mix(in oklab, var(--color-sage) 55%, var(--color-mauve))';
    case 'absent':    return 'var(--color-mauve)';
    case 'leave':     return 'color-mix(in oklab, var(--color-sage) 35%, white)';
    case 'holiday':   return 'color-mix(in oklab, var(--color-sage) 35%, white)';
    default:          return null;
  }
}

export const STATUS_LEGEND = [
  {
    status: 'present',
    label: 'Present',
    swatchStyle: {
      background: 'var(--color-sage)',
      borderRadius: '50%', width: 10, height: 10, display: 'inline-block', flexShrink: 0,
    },
  },
  {
    status: 'half-day',
    label: 'Half-day',
    swatchStyle: {
      background: 'color-mix(in oklab, var(--color-sage) 55%, var(--color-mauve))',
      borderRadius: '50%', width: 10, height: 10, display: 'inline-block', flexShrink: 0,
    },
  },
  {
    status: 'absent',
    label: 'Absent',
    swatchStyle: {
      background: 'var(--color-mauve)',
      borderRadius: '50%', width: 10, height: 10, display: 'inline-block', flexShrink: 0,
    },
  },
  {
    status: 'none',
    label: 'No record',
    swatchStyle: {
      border: '1.5px dashed var(--color-hairline-strong)',
      borderRadius: '50%', width: 10, height: 10, background: 'transparent', display: 'inline-block', flexShrink: 0,
    },
  },
  {
    status: 'late',
    label: 'Late',
    swatchStyle: {
      background: 'var(--color-sage)',
      borderRadius: '50%', width: 10, height: 10, display: 'inline-block', flexShrink: 0,
      outline: '2px dashed var(--color-mauve)',
      outlineOffset: '2px',
    },
  },
  {
    status: 'leave',
    label: 'Leave / holiday',
    swatchStyle: {
      background: 'color-mix(in oklab, var(--color-sage) 35%, white)',
      borderRadius: '50%', width: 10, height: 10, display: 'inline-block', flexShrink: 0,
    },
  },
];

/** True when the date is before the employee's date of joining (no attendance expected). */
export function beforeJoining(employee, isoDate) {
  const doj = employee?.joining_date ? String(employee.joining_date).slice(0, 10) : null;
  return !!doj && isoDate < doj;
}
