import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { usePersistentState } from '../lib/usePersistentState';
import { MonthGrid } from '../components/attendance/MonthGrid';
import { SyncAttendanceModal } from '../components/attendance/SyncAttendanceModal';
import { MissingPunchBanner } from '../components/attendance/MissingPunchBanner';
import { EditAttendanceModal } from '../components/attendance/EditAttendanceModal';
import { BulkPunchModal } from '../components/attendance/BulkPunchModal';
import { ManualPunchModal } from '../components/attendance/ManualPunchModal';
import { IconButton } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { Icon } from '../components/ui/Icon';
import { Popover } from '../components/ui/Popover';
import { Menu, useMenu } from '../components/ui/Menu';
import { usePageChrome } from '../components/layout/ShellContext';
import { api, CK } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { CODES, LEGEND, dayCode, editableStatus, rowTotals } from '../lib/attendanceCodes';
import { exportRegisterExcel } from '../lib/registerExport';
import { currentMonth, daysInRange, monthBounds, parseISODate, shiftMonth, toISODate } from '../lib/format';

// Attendance — month grid (Figma "Attendance — month", variant A) with a week view.

const SORTS = [
  { value: 'name', label: 'Name' },
  { value: 'id', label: 'Employee ID' },
  { value: 'department', label: 'Department' },
  { value: 'absences', label: 'Most absences' },
  { value: 'late', label: 'Most late days' },
];

function mondayOf(iso) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toISODate(d);
}
const addDaysIso = (iso, n) => { const d = parseISODate(iso); d.setDate(d.getDate() + n); return toISODate(d); };

export default function Attendance() {
  const [mode, setMode] = usePersistentState('attendance:mode', 'month');
  const [month, setMonth] = useState(currentMonth());
  const [weekStart, setWeekStart] = useState(() => mondayOf(toISODate(new Date())));
  const [search, setSearch] = useState('');
  const [department, setDepartment] = usePersistentState('attendance:department', '');
  const [deviceFilter, setDeviceFilter] = usePersistentState('attendance:deviceFilter', '');
  const [empStatus, setEmpStatus] = usePersistentState('attendance:empStatus', 'active');
  const [dayFilter, setDayFilter] = usePersistentState('attendance:dayFilter', '');
  const [sortBy, setSortBy] = usePersistentState('attendance:sortBy', 'name');
  const [sortDesc, setSortDesc] = usePersistentState('attendance:sortDesc', false);

  const [employees, setEmployees] = useState([]);
  const [devices, setDevices] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const loadVersion = useRef(0);

  const [selected, setSelected] = useState(new Set());
  const [editing, setEditing] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const traySync = searchParams.get('sync') === 'device';
  const [syncOpen, setSyncOpen] = useState(false);
  const [punchOpen, setPunchOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [filterPos, setFilterPos] = useState(null);
  const markMenu = useMenu();
  const sortMenu = useMenu();
  const monthInput = useRef(null);

  const { data: rulesRes } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const rules = rulesRes?.data;

  const range = mode === 'week' ? { start: weekStart, end: addDaysIso(weekStart, 6) } : monthBounds(month);
  const days = useMemo(() => daysInRange(range.start, range.end, rules?.weekend_days || ['Sunday']), [range.start, range.end, rules?.weekend_days]);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError(null);
    try {
      const [empRes, devRes, rangeRes] = await Promise.all([
        api.getEmployees({}),
        api.getDevices(),
        api.getAttendanceRange(range.start, range.end),
      ]);
      if (version !== loadVersion.current) return;
      const map = {};
      for (const rec of rangeRes.data || []) {
        const day = String(rec.work_date).slice(0, 10);
        (map[rec.enroll_number] ||= {})[day] = { ...rec, work_date: day };
      }
      // ~1,000 cells: render as an interruptible transition so animations and input stay smooth.
      startTransition(() => {
        setEmployees(empRes.data || []);
        setDevices(devRes.data || []);
        setAttendanceMap(map);
        setLoading(false);
      });
    } catch (e) {
      if (version === loadVersion.current) { setError(e.message); setLoading(false); }
    }
  }, [range.start, range.end]);

  useEffect(() => { load(); return () => { loadVersion.current++; }; }, [load]);
  useEffect(() => { setSelected(new Set()); }, [range.start, range.end]);

  // ── Filter + sort ──
  const departments = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    let list = employees.filter((e) => {
      if (e.is_deleted) return false;
      if (term && !`${e.name} ${e.enroll_number} ${e.department || ''}`.toLowerCase().includes(term)) return false;
      if (department && e.department !== department) return false;
      if (deviceFilter === 'none' ? e.primary_device_id : deviceFilter && e.primary_device_id !== deviceFilter) return false;
      if (empStatus === 'active' && e.is_active === false) return false;
      if (empStatus === 'inactive' && e.is_active !== false) return false;
      return true;
    });
    const codesFor = (e) => days.map((d) => dayCode(attendanceMap[e.enroll_number]?.[d.iso], d, e));
    if (dayFilter) list = list.filter((e) => codesFor(e).some((c) => (dayFilter === 'late' ? c === 'L' : dayFilter === 'half' ? c === 'H' : c === 'A')));
    const dir = sortDesc ? -1 : 1;
    const by = {
      name: (a, b) => a.name.localeCompare(b.name),
      id: (a, b) => a.enroll_number - b.enroll_number,
      department: (a, b) => (a.department || '').localeCompare(b.department || '') || a.name.localeCompare(b.name),
      absences: (a, b) => rowTotals(codesFor(b)).a - rowTotals(codesFor(a)).a,
      late: (a, b) => rowTotals(codesFor(b)).l - rowTotals(codesFor(a)).l,
    }[sortBy] || ((a, b) => a.name.localeCompare(b.name));
    return [...list].sort((a, b) => dir * by(a, b));
  }, [employees, attendanceMap, days, search, department, deviceFilter, empStatus, dayFilter, sortBy, sortDesc]);

  // ── Saving ──
  const applyLocal = useCallback((updates) => {
    setAttendanceMap((prev) => {
      const next = { ...prev };
      for (const { enroll_number, work_date, record } of updates) {
        next[enroll_number] = { ...(next[enroll_number] || {}), [work_date]: { ...(next[enroll_number]?.[work_date] || {}), is_modified: true, ...record } };
      }
      return next;
    });
  }, []);

  const afterSave = useCallback((dates) => {
    // Draft payroll follows attendance: recompute every month touched, in the background.
    for (const m of new Set(dates.map((d) => d.slice(0, 7)))) api.computePayroll(`${m}-01`, { preserveEdited: true }).catch(() => {});
  }, []);

  const shiftFor = (employee) => {
    const dev = devices.find((d) => d.id === employee?.primary_device_id);
    return { start: dev?.shift_start || rules?.shift_start || '09:00:00', end: dev?.shift_end || rules?.shift_end || '18:00:00' };
  };

  const markCells = async (cells, status) => {
    if (!cells.length) return;
    const updates = cells.map(({ employee, iso }) => {
      const { start, end } = shiftFor(employee);
      return {
        enroll_number: employee.enroll_number,
        work_date: iso,
        record: {
          status,
          in_time: status === 'absent' ? null : `${iso}T${start}`,
          out_time: status === 'absent' ? null : `${iso}T${end}`,
          total_hours: status === 'absent' ? 0 : status === 'half-day' ? 4 : 9,
          is_late: false,
        },
      };
    });
    applyLocal(updates);
    setBusy(true);
    const results = await Promise.all(updates.map((u) => api.upsertDailyAttendance({ enroll_number: u.enroll_number, work_date: u.work_date, ...u.record }).then(() => true, () => false)));
    setBusy(false);
    const failed = results.filter((ok) => !ok).length;
    afterSave(updates.filter((_, i) => results[i]).map((u) => u.work_date));
    if (failed) { toast.error(`${failed} of ${updates.length} day(s) could not be saved`); load(); } else if (updates.length > 1) toast.success(`${updates.length} days marked ${status}`);
  };

  const discardOt = async ({ employee, iso, record }) => {
    const status = editableStatus(record);
    if (!status) return;
    const body = { enroll_number: employee.enroll_number, work_date: iso, status, in_time: record.in_time, out_time: record.out_time, total_hours: record.total_hours, is_late: record.is_late, discard_overtime: !record.discard_overtime };
    applyLocal([{ enroll_number: employee.enroll_number, work_date: iso, record: { discard_overtime: body.discard_overtime } }]);
    try { await api.upsertDailyAttendance(body); afterSave([iso]); toast.success(body.discard_overtime ? 'Overtime will not be paid for this day' : 'Overtime counts again for this day'); } catch (e) { toast.error(e.message); load(); }
  };

  const rewind = async ({ employee, iso }) => {
    try { await api.rewindAttendance({ enroll_number: employee.enroll_number, work_date: iso }); afterSave([iso]); toast.success('Last edit undone'); load(); } catch (e) { toast.error(e.message); }
  };

  const selectedCells = useMemo(() => [...selected].map((k) => {
    const [en, iso] = k.split(':');
    const employee = rows.find((e) => String(e.enroll_number) === en);
    return employee ? { employee, iso, record: attendanceMap[employee.enroll_number]?.[iso] || null } : null;
  }).filter(Boolean), [selected, rows, attendanceMap]);

  // ── Export ──
  const exportGrid = async () => {
    const [{ default: ExcelJS }, { saveAs }] = await Promise.all([import('exceljs'), import('file-saver')]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Attendance', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
    ws.columns = [
      { header: 'ID', key: 'id', width: 8 }, { header: 'Employee', key: 'name', width: 26 }, { header: 'Department', key: 'dept', width: 18 },
      ...days.map((d) => ({ header: `${d.weekday[0]} ${d.dayNum}`, key: d.iso, width: 5 })),
      { header: 'P', key: 'p', width: 6 }, { header: 'L', key: 'l', width: 6 }, { header: 'A', key: 'a', width: 6 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const e of rows) {
      const codes = days.map((d) => dayCode(attendanceMap[e.enroll_number]?.[d.iso], d, e));
      const t = rowTotals(codes);
      const row = ws.addRow({ id: e.enroll_number, name: e.name, dept: e.department || '', ...Object.fromEntries(days.map((d, i) => [d.iso, codes[i]])), p: t.p, l: t.l, a: t.a });
      days.forEach((d, i) => {
        const cell = row.getCell(4 + i);
        const [bg, fg] = CODES[codes[i]]?.xlsx || [];
        cell.alignment = { horizontal: 'center' };
        if (fg) cell.font = { bold: true, color: { argb: fg } };
        if (bg) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      });
    }
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `attendance-${range.start}-to-${range.end}.xlsx`);
  };

  const monthlyReport = async () => {
    setBusy(true);
    try { await exportRegisterExcel(range.start.slice(0, 7), department || undefined); } catch (e) { toast.error(`Report failed: ${e.message}`); } finally { setBusy(false); }
  };

  // ── Header ──
  const title = mode === 'week'
    ? `${parseISODate(range.start).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${parseISODate(range.end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : parseISODate(range.start).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const step = (dir) => (mode === 'week' ? setWeekStart((w) => addDaysIso(w, dir * 7)) : setMonth((m) => shiftMonth(m, dir)));
  const extraFilters = [empStatus !== 'active' && 'status', dayFilter && 'days'].filter(Boolean).length;
  const rangeLabel = mode === 'week' ? title : `${parseISODate(range.start).toLocaleDateString('en-IN', { month: 'short' })} 1 – ${days.length}`;
  const anchorOf = (e) => { const r = e?.currentTarget?.getBoundingClientRect?.(); return r ? { x: r.left, y: r.bottom + 4 } : { x: 200, y: 160 }; };

  usePageChrome({
    status: `${rows.length} employees · ${rangeLabel}${selected.size > 1 ? ` · ${selected.size} days selected` : ''}`,
    busy: busy || loading,
    groups: [
      { label: 'Sync', items: [{ label: 'Sync', icon: 'refresh', primary: true, onClick: () => setSyncOpen(true), title: 'Pull punches from the devices or recalculate days' }] },
      { label: 'Edit', items: [
        { label: 'Manual punch', icon: 'manual-punch', onClick: () => setPunchOpen(true) },
        { label: 'Mark day', icon: 'calendar-check', size: 'small', disabled: !selectedCells.length, title: 'Mark the selected day(s) — or press P, H or A', onClick: (e) => { const p = anchorOf(e); markMenu.openAt(p.x, p.y); } },
        { label: 'Bulk edit', icon: 'sheet', size: 'small', disabled: !selectedCells.length, title: 'Set in/out times for the selected days', onClick: () => setBulkOpen(true) },
      ] },
      { label: 'View', items: [
        { label: 'Month', icon: 'calendar', size: 'small', active: mode === 'month', onClick: () => setMode('month') },
        { label: 'Week', icon: 'list', size: 'small', active: mode === 'week', onClick: () => { setWeekStart(mondayOf(month === currentMonth() ? toISODate(new Date()) : `${month}-01`)); setMode('week'); } },
        { label: extraFilters ? `Filter (${extraFilters})` : 'Filter', icon: 'filter', size: 'small', active: extraFilters > 0, onClick: (e) => setFilterPos(anchorOf(e)) },
        { label: 'Sort', icon: 'sort', size: 'small', onClick: (e) => { const p = anchorOf(e); sortMenu.openAt(p.x, p.y); } },
      ] },
      { label: 'Share', items: [
        { label: 'Export', icon: 'sheet', size: 'small', title: 'This grid as an Excel file', onClick: exportGrid, disabled: !rows.length },
        { label: 'Monthly report', icon: 'reports', size: 'small', title: 'Register with totals, in-out times and department summary (Excel)', onClick: monthlyReport },
        { label: 'Print', icon: 'print', size: 'small', title: 'Printable register — save as PDF from the print dialog', onClick: () => window.open(`/print/register?month=${range.start.slice(0, 7)}${department ? `&department=${encodeURIComponent(department)}` : ''}`, '_blank') },
      ] },
    ],
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 @container">
      <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 pt-4 pb-3">
        <div className="flex items-center gap-1 mr-2">
          <IconButton icon="chevron-left" onClick={() => step(-1)} title={mode === 'week' ? 'Previous week' : 'Previous month'} />
          <button type="button" onClick={() => monthInput.current?.showPicker?.()} title="Pick a month"
            className="relative text-display font-semibold px-1 rounded-control hover:bg-hover whitespace-nowrap">
            <span key={title} className="inline-block animate-rise">{title}</span>
            <input ref={monthInput} type={mode === 'week' ? 'date' : 'month'} tabIndex={-1} aria-hidden
              value={mode === 'week' ? weekStart : month}
              onChange={(e) => { if (!e.target.value) return; if (mode === 'week') setWeekStart(mondayOf(e.target.value)); else setMonth(e.target.value); }}
              className="absolute inset-0 opacity-0 pointer-events-none" />
          </button>
          <IconButton icon="chevron-right" onClick={() => step(1)} title={mode === 'week' ? 'Next week' : 'Next month'} />
        </div>

        <label className="flex items-center gap-1.5 h-7 w-full max-w-[220px] px-2 rounded-control bg-input focus-within:ring-1 focus-within:ring-brand">
          <Icon name="search" size={16} className="text-text-secondary" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find employee"
            className="flex-1 min-w-0 bg-transparent outline-none text-body placeholder:text-text-tertiary" />
          {search && <button type="button" onClick={() => setSearch('')} title="Clear"><Icon name="close" size={16} className="text-text-secondary" /></button>}
        </label>
        <Dropdown value={department} onChange={setDepartment} width={200}
          options={[{ value: '', label: 'Department: All' }, ...departments.map((d) => ({ value: d, label: d }))]} />
        <Dropdown value={deviceFilter} onChange={setDeviceFilter} width={180}
          options={[{ value: '', label: 'Device: All' }, ...devices.map((d) => ({ value: d.id, label: d.name })), { value: 'none', label: 'No device' }]} />

        <div className="hidden @4xl:flex items-center gap-3 ml-auto">
          {LEGEND.map((c) => (
            <span key={c} className="flex items-center gap-1.5 text-body text-text-secondary">
              <span className={`inline-flex items-center justify-center h-4 min-w-4 px-0.5 rounded-[3px] text-caption font-semibold ${CODES[c].chip}`}>{c}</span>{CODES[c].label === 'Company leave' ? 'Leave' : CODES[c].label}
            </span>
          ))}
        </div>
      </div>

      <div className="px-4 sm:px-6">
        <MissingPunchBanner onSyncComplete={load} />
        {error && (
          <div className="mb-3 flex items-center gap-2 px-3 py-2 rounded-control bg-danger-bg text-danger text-body">
            <Icon name="alert" size={16} /> {error}
            <button type="button" onClick={load} className="ml-auto font-semibold underline">Try again</button>
          </div>
        )}
      </div>

      <MonthGrid
        className="flex-1 min-h-0 mx-4 sm:mx-6 mb-4"
        employees={rows}
        days={days}
        devices={devices}
        rules={rules}
        attendanceMap={attendanceMap}
        loading={loading}
        week={mode === 'week'}
        selected={selected}
        onSelectionChange={setSelected}
        onEdit={setEditing}
        onMark={markCells}
        onDiscardOt={discardOt}
        onRewind={rewind}
      />

      <Menu open={markMenu.open} onClose={() => markMenu.setOpen(false)} position={markMenu.position} width={190}
        items={[
          { label: 'Present', icon: 'check', shortcut: 'P', onClick: () => markCells(selectedCells, 'present') },
          { label: 'Half-day', icon: 'half-day', shortcut: 'H', onClick: () => markCells(selectedCells, 'half-day') },
          { label: 'Absent', icon: 'calendar-x', shortcut: 'A', onClick: () => markCells(selectedCells, 'absent') },
        ]} />
      <Menu open={sortMenu.open} onClose={() => sortMenu.setOpen(false)} position={sortMenu.position} width={200}
        items={[
          ...SORTS.map((s) => ({ label: s.label, icon: sortBy === s.value ? (sortDesc ? 'sort-desc' : 'sort-asc') : undefined, onClick: () => { if (sortBy === s.value) setSortDesc((v) => !v); else { setSortBy(s.value); setSortDesc(false); } } })),
        ]} />
      <Popover open={Boolean(filterPos)} onClose={() => setFilterPos(null)} position={filterPos} width={240}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-title font-semibold">Filter</span>
            {extraFilters > 0 && <button type="button" className="text-body text-link" onClick={() => { setEmpStatus('active'); setDayFilter(''); }}>Reset</button>}
          </div>
          <label className="flex flex-col gap-1 text-body text-text-secondary">Employees
            <Dropdown value={empStatus} onChange={setEmpStatus} className="w-full" options={[{ value: 'active', label: 'Active only' }, { value: 'inactive', label: 'Inactive only' }, { value: '', label: 'Everyone' }]} />
          </label>
          <label className="flex flex-col gap-1 text-body text-text-secondary">Show only people with
            <Dropdown value={dayFilter} onChange={setDayFilter} className="w-full" options={[{ value: '', label: 'Any days' }, { value: 'absent', label: 'An absence' }, { value: 'late', label: 'A late day' }, { value: 'half', label: 'A half-day' }]} />
          </label>
        </div>
      </Popover>

      {(syncOpen || traySync) && <SyncAttendanceModal isOpen
        initialMode={traySync ? 'sync' : 'recompute'}
        onClose={() => {
          setSyncOpen(false);
          if (traySync) setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            next.delete('sync');
            return next;
          }, { replace: true });
        }}
        devices={devices} onDone={load} />}
      <ManualPunchModal open={punchOpen} onClose={() => setPunchOpen(false)} employees={rows.filter((e) => e.is_active !== false)}
        attendanceFor={(emp, date) => attendanceMap[emp.enroll_number]?.[date] || null}
        onSaved={() => load()} />
      <EditAttendanceModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        employee={editing?.employee}
        date={editing?.date}
        existingRecord={editing?.record}
        onSaved={(updated) => {
          if (updated && editing) applyLocal([{ enroll_number: editing.employee.enroll_number, work_date: editing.date, record: updated }]);
          if (editing) afterSave([editing.date]);
          load();
        }}
      />
      <BulkPunchModal open={bulkOpen} onClose={() => setBulkOpen(false)} selectedCells={selected}
        onSaved={() => { afterSave(selectedCells.map((c) => c.iso)); setSelected(new Set()); load(); }} />
    </div>
  );
}
