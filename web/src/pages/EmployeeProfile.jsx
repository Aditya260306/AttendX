import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import { Button, IconButton } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Tag } from '../components/ui/Tag';
import { Avatar } from '../components/ui/Avatar';
import { Field, Input } from '../components/ui/Input';
import { Menu, useContextMenu, useMenu } from '../components/ui/Menu';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmployeeFormModal } from '../components/employees/EmployeeFormModal';
import { EditAttendanceModal } from '../components/attendance/EditAttendanceModal';
import { usePageChrome, useMediaQuery } from '../components/layout/ShellContext';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { springBouncy, rowDelay } from '../lib/motion';
import { CODES, dayCode, rowTotals } from '../lib/attendanceCodes';
import { currentMonth, daysInRange, formatCurrency, monthBounds, shiftMonth, todayISO } from '../lib/format';
import { downloadCSV, toCSV } from '../lib/csv';

// Employee profile (Figma "Employee profile · Overview / Attendance / Salary").

const TABS = ['Overview', 'Attendance', 'Salary'];
const hm = (t) => (t ? String(t).slice(0, 5) : null);
const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : null);
const n = (v) => Number(v) || 0;
const longMonth = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dayLabel = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', opts);
const TONE = { P: 'success', L: 'warning', H: 'info', A: 'danger', LV: 'brand', HO: 'brand', W: 'neutral' };
const CODE_ICON = { P: 'calendar-check', L: 'late', H: 'half-day', A: 'calendar-x', LV: 'holiday', HO: 'holiday', W: 'weekend' };

/** Month data for one employee: daily records, codes, totals and the payroll slip. */
function useMonth(employee, month, weekendDays, rev = 0) {
  const [state, setState] = useState({ loading: true, records: {}, slip: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!employee) return undefined;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    Promise.all([
      api.getEmployeeAttendance(employee.enroll_number, month).catch(() => ({ data: [] })),
      api.getEmployeePayroll(employee.id, month).catch(() => ({ data: [] })),
    ]).then(([att, pay]) => {
      if (!live) return;
      const records = Object.fromEntries((att.data || []).map((r) => [String(r.work_date).slice(0, 10), r]));
      setState({ loading: false, records, slip: (pay.data || [])[0] || null });
    });
    return () => { live = false; };
  }, [employee, month, tick, rev]);
  const bounds = monthBounds(month);
  const days = useMemo(() => daysInRange(bounds.start, bounds.end, weekendDays), [bounds.start, bounds.end, weekendDays]);
  const codes = useMemo(() => days.map((d) => (employee ? dayCode(state.records[d.iso], d, employee) : '')), [days, state.records, employee]);
  return { ...state, days, codes, totals: rowTotals(codes), reload: () => setTick((t) => t + 1) };
}

// ── Overview ──────────────────────────────────────────────────────────────
function DetailRow({ icon, label, value }) {
  return (
    <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-border last:border-b-0">
      <Icon name={icon} size={16} className="text-text-secondary" />
      <span className="text-body text-text-secondary">{label}</span>
      <span className="ml-auto text-body font-medium text-right truncate max-w-[60%]">{value || '—'}</span>
    </div>
  );
}

function Kpi({ label, icon, value, sub, tone = 'text-text', index }) {
  return (
    <div style={rowDelay(index, 50)} className="lift animate-rise flex flex-col gap-1 px-3.5 py-3 rounded-card border border-border bg-surface min-w-0">
      <div className="flex items-center justify-between text-body text-text-secondary">{label}<Icon name={icon} size={16} /></div>
      <span key={value} className={`animate-pop inline-block text-display-lg font-semibold tabular-nums tracking-[-1px] ${tone}`}>{value}</span>
      <span className="text-caption text-text-tertiary truncate">{sub}</span>
    </div>
  );
}

function Overview({ employee, device, rules, month, onOpenAttendance }) {
  const weekend = rules?.weekend_days;
  const m = useMonth(employee, month, weekend);
  const { data: punchRes } = useQuery(`punches:${employee.enroll_number}:recent`, () => api.getPunches({ enroll_number: employee.enroll_number, limit: 12 }), { ttl: 60_000 });
  const { data: devRaw } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });
  const devName = Object.fromEntries((devRaw?.data || []).map((d) => [d.id, d.name]));

  // First punch of a day is IN, last is OUT, anything between is a punch.
  const punches = useMemo(() => {
    const list = [...(punchRes?.data || [])].sort((a, b) => String(a.punch_time).localeCompare(String(b.punch_time)));
    const byDay = {};
    for (const p of list) (byDay[String(p.punch_time).slice(0, 10)] ||= []).push(p);
    const out = [];
    for (const ps of Object.values(byDay)) ps.forEach((p, i) => out.push({ ...p, kind: i === 0 ? 'IN' : i === ps.length - 1 ? 'OUT' : 'PUNCH' }));
    return out.reverse();
  }, [punchRes]);

  const slip = m.slip;
  const paid = slip && n(slip.one_day_salary) ? Math.round((n(slip.base_salary_earned) / n(slip.one_day_salary)) * 10) / 10 : null;
  const grace = Number.isFinite(Number(rules?.grace_period_minutes)) ? Number(rules.grace_period_minutes) : 15;

  return (
    <div className="grid grid-cols-1 @4xl:grid-cols-[360px_1fr] gap-4 items-start">
      <section className="rounded-card border border-border bg-surface animate-rise">
        <h3 className="px-4 py-3 border-b border-border text-title-lg font-semibold">Details</h3>
        <DetailRow icon="id-card" label="Employee ID" value={`#${employee.enroll_number}`} />
        <DetailRow icon="briefcase" label="Designation" value={employee.designation} />
        <DetailRow icon="department" label="Department" value={employee.department} />
        <DetailRow icon="phone" label="Phone" value={employee.phone} />
        <DetailRow icon="mail" label="Email" value={employee.email} />
        <DetailRow icon="calendar" label="Joined" value={employee.joining_date ? dayLabel(String(employee.joining_date).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) : null} />
        <DetailRow icon="device" label="Device" value={device ? `${device.name} · enrolled as #${employee.enroll_number}` : 'No device'} />
        <DetailRow icon="shift" label="Shift" value={device?.shift_start ? `${hm(device.shift_start)} – ${hm(device.shift_end) || '…'} (from device)` : null} />
        <DetailRow icon="rupee" label="Base salary" value={`${formatCurrency(employee.base_salary)} / month`} />
        <DetailRow icon="overtime" label="Overtime" value={employee.overtime_eligible === false ? 'Not paid' : 'Paid when the device counts it'} />
      </section>

      <div className="flex flex-col gap-4 min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="text-title-lg font-semibold">{longMonth(month)}</span>
          <span className="text-body text-text-tertiary">· month to date</span>
        </div>
        <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-3">
          <Kpi index={0} label={paid != null ? 'Paid days' : 'Present days'} icon="calendar-check" value={m.loading ? '—' : paid ?? m.totals.p} sub={paid != null ? `of ${n(slip.total_days)}` : 'so far this month'} />
          <Kpi index={1} label="Late" icon="late" value={m.loading ? '—' : m.totals.l} sub={device?.late_after ? `after ${hm(device.late_after)}` : `after reporting time + ${grace} min`} tone="text-warning" />
          <Kpi index={2} label="Absent" icon="calendar-x" value={m.loading ? '—' : m.totals.a} sub="days" tone="text-danger" />
          <Kpi index={3} label="Overtime" icon="overtime" value={m.loading ? '—' : `${n(slip?.overtime_hours)} h`} sub={slip ? `${formatCurrency(slip.overtime_amount)} this month` : 'after payroll is computed'} tone="text-link" />
        </div>

        <section className="rounded-card border border-border bg-surface overflow-hidden">
          <div className="flex items-center px-4 py-3 border-b border-border">
            <h3 className="text-title-lg font-semibold">Recent punches</h3>
            <button type="button" onClick={onOpenAttendance} className="ml-auto flex items-center gap-1 text-body font-medium text-link hover:underline">
              Open attendance <Icon name="arrow-right" size={16} />
            </button>
          </div>
          {!punchRes && <div className="p-4"><div className="h-24 rounded bg-hover animate-pulse" /></div>}
          {punchRes && !punches.length && <div className="px-4 py-10 text-center text-body text-text-tertiary">No punches recorded yet</div>}
          {punches.map((p, i) => {
            const manual = String(p.source || '').toLowerCase().includes('manual');
            return (
              <div key={p.id} style={rowDelay(i, 30)} className="animate-rise flex items-center gap-3 px-4 py-2 border-b border-border last:border-b-0">
                <Icon name={p.kind === 'OUT' ? 'punch-out' : 'punch-in'} size={16} />
                <span className={`w-12 text-center rounded text-caption font-semibold ${p.kind === 'IN' ? 'bg-info-bg text-info' : p.kind === 'OUT' ? 'bg-pressed text-text-secondary' : 'bg-input text-text-tertiary'}`}>{p.kind}</span>
                <span className="text-body font-medium tabular-nums">{dayLabel(String(p.punch_time).slice(0, 10))} · {hhmm(p.punch_time)}</span>
                <span className={`ml-auto text-caption ${manual ? 'text-link' : 'text-text-tertiary'}`}>
                  {manual ? `Manual${p.added_by ? ` · ${p.added_by}` : ''}` : devName[p.device_id] || 'Device'}
                </span>
                <Icon name={manual ? 'edit' : 'fingerprint'} size={16} className="text-text-secondary" />
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}

// ── Attendance ────────────────────────────────────────────────────────────
function AttendanceTab({ employee, device, rules, month, setMonth, selectedIso, setSelectedIso, onEdit, onMark, rev }) {
  const dayMenu = useContextMenu();
  const m = useMonth(employee, month, rules?.weekend_days, rev);
  const { data: holRes } = useQuery(CK.holidays(month.slice(0, 4)), () => api.getHolidays(month.slice(0, 4)), { ttl: 10 * 60_000 });
  const holidayName = Object.fromEntries((holRes?.data || []).map((h) => [String(h.holiday_date).slice(0, 10), h.holiday_name]));
  const wide = useMediaQuery('(min-width: 1280px)');
  const today = todayISO();

  const lead = m.days.length ? new Date(`${m.days[0].iso}T00:00:00`).getDay() : 0;
  const sel = m.days.findIndex((d) => d.iso === selectedIso);
  const selDay = sel >= 0 ? m.days[sel] : null;
  const selRec = selDay ? m.records[selDay.iso] : null;
  const selCode = sel >= 0 ? m.codes[sel] : null;

  const cellText = (code, rec, day) => {
    if (day.isFuture) return '';
    if (holidayName[day.iso] && (code === 'HO' || code === 'W' || code === 'A' || code === 'LV')) return holidayName[day.iso];
    if (rec?.in_time && !rec?.out_time && (code === 'P' || code === 'L')) return day.iso === today ? 'Working now' : 'No out-punch';
    if (code === 'L') return rec?.late_by_mins ? `Late ${rec.late_by_mins} m` : 'Late';
    return CODES[code]?.label || '';
  };

  return (
    <div className={`grid gap-4 items-start ${wide ? 'grid-cols-[1fr_300px]' : 'grid-cols-1'}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
          <div className="flex items-center gap-1">
            <IconButton icon="chevron-left" onClick={() => setMonth(shiftMonth(month, -1))} title="Previous month" />
            <span key={month} className="animate-rise text-display font-semibold px-1">{longMonth(month)}</span>
            <IconButton icon="chevron-right" onClick={() => setMonth(shiftMonth(month, 1))} title="Next month" />
          </div>
          <div className="ml-auto flex items-center gap-3 text-body tabular-nums">
            <span className="font-semibold">{m.totals.p} present</span>
            <span className="text-warning font-semibold">{m.totals.l} late</span>
            <span className="text-danger font-semibold">{m.totals.a} absent</span>
            {m.slip && <span className="text-link font-semibold">{n(m.slip.overtime_hours)} h OT</span>}
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="text-caption text-text-tertiary px-1">{d}</div>)}
          {Array.from({ length: lead }, (_, i) => <div key={`pad${i}`} />)}
          {m.days.map((day, i) => {
            const code = m.codes[i];
            const rec = m.records[day.iso];
            const active = day.iso === selectedIso;
            const chip = day.isFuture ? 'bg-surface border border-border text-text-disabled' : code === 'W' || code === '–' ? 'bg-subtle text-text-secondary' : CODES[code]?.chip || 'bg-subtle';
            return (
              <button key={day.iso} type="button" onClick={() => setSelectedIso(day.iso)}
                onContextMenu={(event) => dayMenu.openFor(event, [
                  { label: 'View day details', icon: 'eye', onClick: () => setSelectedIso(day.iso) },
                  ...(!day.isFuture && code !== '–' ? [
                    { label: rec?.in_time ? 'Edit punches' : 'Add punches', icon: 'manual-punch', onClick: () => onEdit(day.iso, rec) },
                    ...(code !== 'P' && code !== 'L' ? [{ label: 'Mark present', icon: 'check', onClick: () => onMark(day.iso, rec, 'present', m.reload) }] : []),
                    ...(code !== 'H' ? [{ label: 'Mark half-day', icon: 'half-day', onClick: () => onMark(day.iso, rec, 'half-day', m.reload) }] : []),
                    ...(code !== 'A' ? [{ label: 'Mark absent', icon: 'calendar-x', onClick: () => onMark(day.iso, rec, 'absent', m.reload) }] : []),
                  ] : []),
                ])}
                style={rowDelay(i, 8, 31)}
                className={`animate-rise relative flex flex-col items-start gap-0.5 min-h-[76px] p-2 rounded-control text-left ${chip} ${active ? 'ring-2 ring-brand' : 'hover:ring-1 hover:ring-border-strong'}`}>
                <div className="flex w-full items-center justify-between">
                  <span className="text-body font-semibold text-text">{day.dayNum}</span>
                  {!day.isFuture && CODE_ICON[code] && <Icon name={CODE_ICON[code]} size={16} className="opacity-80" />}
                </div>
                {rec?.in_time && <span className="text-caption text-text-secondary tabular-nums">{hhmm(rec.in_time)} – {hhmm(rec.out_time) || '…'}</span>}
                <span className="text-caption font-semibold truncate max-w-full">{cellText(code, rec, day)}</span>
                {rec?.is_modified && <span className="absolute top-1.5 right-7 size-1.5 rounded-full bg-warning" title="Edited by hand" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Day panel */}
      <aside className={`rounded-card border border-border bg-surface ${wide ? 'sticky top-0' : ''}`}>
        {!selDay ? (
          <div className="px-4 py-10 text-center text-body text-text-tertiary">Pick a day to see its punches</div>
        ) : (
          <motion.div key={selDay.iso} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={springBouncy}>
            <div className="px-4 pt-4 pb-3 border-b border-border">
              <div className="text-title-lg font-semibold">{dayLabel(selDay.iso, { weekday: 'short', day: 'numeric', month: 'long' })}</div>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {selCode && <Tag tone={TONE[selCode] || 'neutral'}>{cellText(selCode, selRec, selDay) || CODES[selCode]?.label}</Tag>}
                {device?.shift_start && <Tag tone="neutral">Shift {hm(device.shift_start)}–{hm(device.shift_end) || '…'}</Tag>}
              </div>
            </div>
            {selRec?.in_time ? (
              <div className="py-1">
                <div className="flex items-center gap-2.5 px-4 py-2"><Icon name="punch-in" size={16} /><span className="w-10 text-center rounded bg-info-bg text-info text-caption font-semibold">IN</span><span className="text-title tabular-nums">{hhmm(selRec.in_time)}</span><span className="ml-auto text-caption text-text-tertiary">{device?.name}</span></div>
                {selRec.out_time && <div className="flex items-center gap-2.5 px-4 py-2"><Icon name="punch-out" size={16} /><span className="w-10 text-center rounded bg-pressed text-text-secondary text-caption font-semibold">OUT</span><span className="text-title tabular-nums">{hhmm(selRec.out_time)}</span><span className="ml-auto text-caption text-text-tertiary">{n(selRec.total_hours).toFixed(1)} h</span></div>}
              </div>
            ) : <div className="px-4 py-4 text-body text-text-secondary">{selDay.isFuture ? 'This day hasn’t happened yet.' : 'No punches recorded.'}</div>}
            {selRec?.in_time && !selRec.out_time && selDay.iso !== today && (
              <div className="flex gap-2 px-4 py-2.5 bg-info-bg text-info text-caption"><Icon name="punch-out" size={16} />Out-punch missing — hours can’t be counted until it’s added.</div>
            )}
            {!selDay.isFuture && selCode !== '–' && (
              <div className="flex flex-col gap-2 p-4">
                {selRec?.in_time && !selRec.out_time
                  ? <Button variant="primary" icon="punch-out" onClick={() => onEdit(selDay.iso, selRec)}>Add out-punch</Button>
                  : <Button variant="primary" icon="manual-punch" onClick={() => onEdit(selDay.iso, selRec)}>{selRec?.in_time ? 'Edit punches' : 'Add punches'}</Button>}
                {selCode !== 'H' && <Button variant="secondary" icon="half-day" onClick={() => onMark(selDay.iso, selRec, 'half-day', m.reload)}>Mark as half-day</Button>}
                {selCode !== 'P' && selCode !== 'L' && <Button variant="secondary" icon="check" onClick={() => onMark(selDay.iso, selRec, 'present', m.reload)}>Mark present</Button>}
                {selCode !== 'A' && <Button variant="ghost" icon="calendar-x" onClick={() => onMark(selDay.iso, selRec, 'absent', m.reload)}>Mark absent</Button>}
              </div>
            )}
          </motion.div>
        )}
      </aside>
      <Menu {...dayMenu.menuProps} />
    </div>
  );
}

// ── Salary ────────────────────────────────────────────────────────────────
function SalaryTab({ employee, onSaved }) {
  const slipMenu = useContextMenu();
  const navigate = useNavigate();
  const [base, setBase] = useState(String(employee.base_salary ?? ''));
  const [saving, setSaving] = useState(false);
  const { data: histRes, refetch: refetchHist } = useQuery(`salary-history:${employee.id}`, () => api.getSalaryHistory(employee.id), { ttl: 60_000 });
  const { data: slipsRes } = useQuery(`slips:${employee.id}`, () => api.getEmployeePayroll(employee.id), { ttl: 60_000 });
  useEffect(() => { setBase(String(employee.base_salary ?? '')); }, [employee.base_salary]);

  const value = Number(base);
  const valid = base.trim() !== '' && Number.isFinite(value) && value >= 0;
  const changed = valid && value !== n(employee.base_salary);
  const thisMonth = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSalaryStructure(employee.id, { base_salary: value });
      invalidate.employees();
      toast.success(`Salary saved — ${formatCurrency(value)} from this month`);
      refetchHist();
      onSaved();
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  const slips = slipsRes?.data || [];
  const history = histRes?.data || [];

  return (
    <div className="grid grid-cols-1 @4xl:grid-cols-[400px_1fr] gap-4 items-start">
      <div className="flex flex-col gap-4">
        <section className="rounded-card border border-border bg-surface p-4 flex flex-col gap-3 animate-rise">
          <h3 className="text-title-lg font-semibold">Salary</h3>
          <Field label="Monthly base salary (₹)" hint={valid ? `Salary ÷ 30 · about ${formatCurrency(value / 30)} per paid day` : 'Enter an amount'}>
            <Input type="number" min={0} value={base} onChange={(e) => setBase(e.target.value)} />
          </Field>
          <div className="text-caption text-text-tertiary">A change applies from this payroll month ({thisMonth.split(' ').slice(1).join(' ')}). Earlier months keep the old salary.</div>
          <div className="flex items-center gap-2 text-body text-text-secondary">
            <Icon name="overtime" size={16} />
            {employee.overtime_eligible === false ? 'No overtime for this employee' : `Overtime paid at ${formatCurrency((valid ? value : n(employee.base_salary)) / 30 / 9)} / h (monthly salary ÷ 30 ÷ 9)`}
          </div>
          <div className="flex items-center gap-2 px-3 py-2 rounded-control bg-success-bg text-success text-body font-medium">
            <Icon name="success" size={16} /> No deductions — net pay = basic for paid days + overtime
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={!changed || saving} onClick={() => setBase(String(employee.base_salary ?? ''))}>Cancel</Button>
            <Button variant="primary" icon="check" disabled={!changed || saving} onClick={save}>{saving ? 'Saving…' : 'Save salary'}</Button>
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface overflow-hidden animate-rise" style={rowDelay(1, 60)}>
          <h3 className="px-4 py-3 border-b border-border text-title-lg font-semibold">Salary history</h3>
          {!history.length && <div className="px-4 py-6 text-body text-text-tertiary">{histRes ? 'No salary recorded yet' : 'Loading…'}</div>}
          {history.map((h) => (
            <div key={h.id} className="flex items-center px-4 py-2.5 border-b border-border last:border-b-0">
              <div>
                <div className="text-body font-semibold tabular-nums">{formatCurrency(h.base_salary)}</div>
                <div className="text-caption text-text-tertiary">{h.effective_to ? `until ${dayLabel(String(h.effective_to).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}` : 'current'}</div>
              </div>
              <div className="ml-auto text-body text-text-secondary">from {dayLabel(String(h.effective_from).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}</div>
            </div>
          ))}
        </section>
      </div>

      <section className="rounded-card border border-border bg-surface overflow-hidden animate-rise" style={rowDelay(2, 60)}>
        <div className="flex items-center px-4 py-3 border-b border-border">
          <h3 className="text-title-lg font-semibold">Salary slips</h3>
          <Menu {...slipMenu.menuProps} />
          {slips.length > 0 && <Button className="ml-auto" variant="ghost" size="sm" icon="print" onClick={() => window.open(`/print/slips?employee=${employee.id}`, '_blank')}>Print all</Button>}
        </div>
        <table className="w-full text-body">
          <thead>
            <tr className="bg-subtle text-text-secondary text-left">
              <th className="font-medium px-4 py-2">Month</th>
              <th className="font-medium px-2 py-2 text-right">Paid days</th>
              <th className="font-medium px-2 py-2 text-right hidden @2xl:table-cell">Overtime</th>
              <th className="font-medium px-2 py-2 text-right">Net pay</th>
              <th className="font-medium px-2 py-2">Status</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {!slips.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-text-tertiary">{slipsRes ? 'No salary slips yet' : 'Loading…'}</td></tr>}
            {slips.map((s, i) => {
              const ym = String(s.payroll_month).slice(0, 7);
              const final = s.locked || s.status === 'finalized';
              const paid = n(s.one_day_salary) ? Math.round((n(s.base_salary_earned) / n(s.one_day_salary)) * 10) / 10 : '—';
              return (
                <tr key={s.id}
                  onContextMenu={(event) => slipMenu.openFor(event, [
                    { label: 'Open in Payroll', icon: 'eye', onClick: () => navigate('/payroll?month=' + ym + '&slip=' + s.id) },
                    { label: 'Print salary slip', icon: 'print', onClick: () => window.open('/print/slip/' + s.id, '_blank') },
                  ])}
                  style={rowDelay(i, 30)} className="animate-rise border-t border-border hover:bg-subtle">
                  <td className="px-4 py-2.5 font-medium">{longMonth(ym)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{paid}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums hidden @2xl:table-cell">{n(s.overtime_hours)} h</td>
                  <td className="px-2 py-2.5 text-right tabular-nums font-semibold">{formatCurrency(s.net_pay)}</td>
                  <td className="px-2 py-2.5"><Tag tone={final ? 'success' : s.is_edited ? 'info' : 'warning'}>{final ? 'Finalised' : s.is_edited ? 'Edited' : 'Draft'}</Tag></td>
                  <td className="pr-3 py-2.5 text-right whitespace-nowrap">
                    <IconButton icon="eye" title="Open in Payroll" onClick={() => navigate(`/payroll?month=${ym}&slip=${s.id}`)} />
                    <IconButton icon="print" title="Print this slip" onClick={() => window.open(`/print/slip/${s.id}`, '_blank')} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────
export default function EmployeeProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('Overview');
  const [month, setMonth] = useState(currentMonth());
  const [selectedIso, setSelectedIso] = useState(null);
  const [rev, setRev] = useState(0); // bump to reload the month after an edit
  const [editOpen, setEditOpen] = useState(false);
  const [dayEdit, setDayEdit] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [working, setWorking] = useState(false);
  const markMenu = useMenu();

  const { data: rulesRes } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const { data: devRaw } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });
  const rules = rulesRes?.data;

  const load = useCallback(async () => {
    try { const res = await api.getEmployee(id); setEmployee(res.data); } catch { setEmployee(null); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { setLoading(true); load(); }, [load]);

  const device = (devRaw?.data || []).find((d) => d.id === employee?.primary_device_id);

  const markDay = async (iso, rec, status, after) => {
    const start = device?.shift_start || rules?.shift_start || '09:00:00';
    const end = device?.shift_end || rules?.shift_end || '18:00:00';
    const keep = rec?.in_time && status !== 'absent';
    try {
      await api.upsertDailyAttendance({
        enroll_number: employee.enroll_number, work_date: iso, status,
        in_time: status === 'absent' ? null : keep ? rec.in_time : `${iso}T${start}`,
        out_time: status === 'absent' ? null : keep ? (rec.out_time || `${iso}T${end}`) : `${iso}T${end}`,
        total_hours: status === 'absent' ? 0 : status === 'half-day' ? 4 : keep ? n(rec.total_hours) || 9 : 9,
        is_late: status === 'absent' ? false : Boolean(rec?.is_late),
      });
      api.computePayroll(`${iso.slice(0, 7)}-01`).catch(() => {});
      toast.success(`${dayLabel(iso)} marked ${status}`);
      after?.();
    } catch (e) { toast.error(e.message); }
  };

  const setActive = async () => {
    setWorking(true);
    try { await api.updateEmployee(employee.id, { is_active: employee.is_active === false }); invalidate.employees(); await load(); toast.success(employee.is_active === false ? 'Activated' : 'Deactivated'); } catch (e) { toast.error(e.message); } finally { setWorking(false); }
  };
  const remove = async () => {
    setWorking(true);
    try { await api.deleteEmployee(employee.id); invalidate.employees(); toast.success(`${employee.name} removed — attendance history is kept`); navigate('/employees'); } catch (e) { toast.error(e.message); setWorking(false); }
  };

  const printThisMonth = async () => {
    try {
      const res = await api.getEmployeePayroll(employee.id, month);
      const slip = (res.data || [])[0];
      if (!slip) { toast.error(`No ${longMonth(month)} slip yet — compute payroll first`); return; }
      window.open(`/print/slip/${slip.id}`, '_blank');
    } catch (e) { toast.error(e.message); }
  };

  const monthCsv = async () => {
    const res = await api.getEmployeeAttendance(employee.enroll_number, month);
    const rows = [...(res.data || [])].sort((a, b) => String(a.work_date).localeCompare(String(b.work_date)));
    downloadCSV(`${employee.name.replace(/\s+/g, '-')}-${month}.csv`, toCSV(rows, [
      { label: 'date', value: (r) => String(r.work_date).slice(0, 10) }, { label: 'status', value: (r) => r.status },
      { label: 'in', value: (r) => hhmm(r.in_time) }, { label: 'out', value: (r) => hhmm(r.out_time) },
      { label: 'hours', value: (r) => r.total_hours }, { label: 'late', value: (r) => (r.is_late ? 'yes' : '') },
      { label: 'edited', value: (r) => (r.is_modified ? 'yes' : '') },
    ]));
  };

  const anchorOf = (e) => { const r = e?.currentTarget?.getBoundingClientRect?.(); return r ? { x: r.left, y: r.bottom + 4 } : { x: 300, y: 160 }; };
  const inactive = employee?.is_active === false;

  usePageChrome({
    status: employee ? `${employee.name} · #${employee.enroll_number}` : 'Employee',
    busy: working || loading,
    groups: employee ? [
      { label: 'Employee', items: [
        { label: 'Edit details', icon: 'edit', onClick: () => setEditOpen(true) },
        { label: inactive ? 'Activate' : 'Deactivate', icon: inactive ? 'user-check' : 'user-minus', size: 'small', onClick: setActive },
        { label: 'Delete', icon: 'trash', size: 'small', onClick: () => setConfirmDelete(true) },
      ] },
      { label: 'Attendance', items: [
        { label: 'Add punch', icon: 'punch-in', onClick: () => setDayEdit({ iso: selectedIso || todayISO(), rec: null }) , title: 'Add or correct punches for a day' },
        { label: 'Mark day', icon: 'calendar-check', size: 'small', disabled: tab !== 'Attendance' || !selectedIso, title: 'Pick a day on the Attendance tab first', onClick: (e) => { const p = anchorOf(e); markMenu.openAt(p.x, p.y); } },
        { label: 'Month report', icon: 'sheet', size: 'small', onClick: monthCsv, title: `${longMonth(month)} day by day (CSV)` },
      ] },
      { label: 'Payroll', items: [{ label: 'Salary slip', icon: 'salary-slip', onClick: printThisMonth, title: `Print the ${longMonth(month)} slip` }] },
    ] : [],
  });

  if (loading && !employee) return <div className="flex-1 flex items-center justify-center text-body text-text-tertiary">Loading…</div>;
  if (!employee) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-body text-text-secondary">
        Employee not found
        <Button icon="back" onClick={() => navigate('/employees')}>Back to employees</Button>
      </div>
    );
  }

  const meta = [`#${employee.enroll_number}`, employee.designation, employee.department, device && `${device.name} device`, device?.shift_start && `Shift ${hm(device.shift_start)} – ${hm(device.shift_end) || '…'}`].filter(Boolean);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto @container">
      <div className="px-4 sm:px-6 pt-4 pb-6 flex flex-col gap-4">
        <nav className="flex items-center gap-1.5 text-body">
          <button type="button" onClick={() => navigate('/employees')} className="flex items-center gap-1 text-link font-medium hover:underline"><Icon name="back" size={16} />Employees</button>
          <Icon name="chevron-right" size={16} className="text-text-tertiary" />
          <span className="text-text-secondary truncate">{employee.name}</span>
        </nav>

        <header className="flex flex-wrap items-center gap-4">
          <Avatar name={employee.name} size={64} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-display-lg font-semibold tracking-[-0.5px] truncate">{employee.name}</h1>
              {inactive ? <Tag tone="neutral">Inactive</Tag> : <Tag tone="success">Active</Tag>}
            </div>
            <div className="text-body text-text-secondary truncate">{meta.join(' · ')}</div>
          </div>
          <div className="flex items-center gap-2">
            <Button icon="edit" onClick={() => setEditOpen(true)}>Edit details</Button>
            <Button icon="salary-slip" onClick={printThisMonth}>Salary slip</Button>
          </div>
        </header>

        <div role="tablist" className="flex items-end gap-1 border-b border-border">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`relative px-2.5 pb-2 pt-1 text-body font-medium ${tab === t ? 'text-text' : 'text-text-secondary hover:text-text'}`}>
              {t}
              {tab === t && <motion.span layoutId="profile-tab" transition={springBouncy} className="absolute left-1 right-1 -bottom-px h-[2px] rounded bg-brand" />}
            </button>
          ))}
        </div>

        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={springBouncy}>
          {tab === 'Overview' && <Overview employee={employee} device={device} rules={rules} month={currentMonth()} onOpenAttendance={() => setTab('Attendance')} />}
          {tab === 'Attendance' && (
            <AttendanceTab employee={employee} device={device} rules={rules} month={month} setMonth={setMonth}
              selectedIso={selectedIso} setSelectedIso={setSelectedIso}
              onEdit={(iso, rec) => setDayEdit({ iso, rec })}
              onMark={markDay} rev={rev} />
          )}
          {tab === 'Salary' && <SalaryTab employee={employee} onSaved={load} />}
        </motion.div>
      </div>

      <Menu open={markMenu.open} onClose={() => markMenu.setOpen(false)} position={markMenu.position} width={170}
        items={['present', 'half-day', 'absent'].map((s) => ({ label: s === 'half-day' ? 'Half-day' : s[0].toUpperCase() + s.slice(1), icon: s === 'present' ? 'check' : s === 'half-day' ? 'half-day' : 'calendar-x',
          onClick: () => markDay(selectedIso, null, s, () => setRev((r) => r + 1)) }))} />
      <EmployeeFormModal open={editOpen} onClose={() => setEditOpen(false)} employee={employee} onSaved={() => { invalidate.employees(); load(); }} />
      <EditAttendanceModal
        open={Boolean(dayEdit)}
        onClose={() => setDayEdit(null)}
        employee={employee}
        date={dayEdit?.iso}
        existingRecord={dayEdit?.rec}
        onSaved={() => { const iso = dayEdit?.iso; setDayEdit(null); if (iso) api.computePayroll(`${iso.slice(0, 7)}-01`).catch(() => {}); setRev((r) => r + 1); }}
      />
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Delete ${employee.name}?`}
        message="They are removed from the company list. Attendance history and device fingerprints are kept."
        confirmLabel="Delete" danger loading={working} onConfirm={remove} />
    </div>
  );
}
