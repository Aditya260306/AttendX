export function formatCurrency(value, currency = 'INR') {
  const n = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatNumber(value) {
  return new Intl.NumberFormat('en-IN').format(Number(value) || 0);
}

// Local (IST) calendar dates — toISOString() is UTC and would return yesterday before 05:30.
const pad2 = (n) => String(n).padStart(2, '0');

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function currentMonth() {
  return todayISO().slice(0, 7);
}

export function formatMonthLabel(month) {
  if (!month) return '';
  const [y, m] = month.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatDateLabel(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatTime(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function daysInMonth(month, weekendDays = ['Sunday']) {
  if (!month) return [];
  const [y, m] = month.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  const lowerWeekends = (weekendDays || ['Sunday']).map(w => String(w).toLowerCase());
  return Array.from({ length: count }, (_, i) => {
    const dayNum = i + 1;
    const dateObj = new Date(y, m - 1, dayNum);
    const iso = `${month}-${String(dayNum).padStart(2, '0')}`;
    const dayName = WEEKDAY_LONG[dateObj.getDay()].toLowerCase();
    return {
      iso,
      dayNum,
      weekday: WEEKDAY_SHORT[dateObj.getDay()],
      isWeekend: lowerWeekends.includes(dayName),
      isFuture: dateObj > new Date(),
    };
  });
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function monthBounds(month) {
  const [y, m] = month.split('-').map(Number);
  return { start: toISODate(new Date(y, m - 1, 1)), end: toISODate(new Date(y, m, 0)) };
}

export function daysInRange(startISO, endISO, weekendDays = ['Sunday']) {
  if (!startISO || !endISO) return [];
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lowerWeekends = (weekendDays || ['Sunday']).map(w => String(w).toLowerCase());
  const out = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    const dayName = WEEKDAY_LONG[cursor.getDay()].toLowerCase();
    out.push({
      iso: toISODate(cursor),
      dayNum: cursor.getDate(),
      weekday: WEEKDAY_SHORT[cursor.getDay()],
      monthLabel: cursor.toLocaleDateString('en-US', { month: 'short' }),
      isWeekend: lowerWeekends.includes(dayName),
      isFuture: cursor > today,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

export function enumerateMonths(startISO, endISO) {
  if (!startISO || !endISO) return [];
  const [sy, sm] = startISO.split('-').map(Number);
  const [ey, em] = endISO.split('-').map(Number);
  const months = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function formatDateRangeLabel(startISO, endISO) {
  if (!startISO || !endISO) return '';
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (startISO === endISO) {
    return start.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const sameYear = start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
  const endLabel = end.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${startLabel} – ${endLabel}`;
}

export function relativeTime(dateStr) {
  if (!dateStr) return 'Never';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
