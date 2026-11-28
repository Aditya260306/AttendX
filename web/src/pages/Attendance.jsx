import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePersistentState } from '../lib/usePersistentState';
import { ChevronLeft, ChevronRight, Search, ArrowDown, ArrowUp, RefreshCw, Download, Filter, FileSpreadsheet, Printer } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { AttendanceGrid } from '../components/attendance/AttendanceGrid';
import { SyncAttendanceModal } from '../components/attendance/SyncAttendanceModal';
import { MissingPunchBanner } from '../components/attendance/MissingPunchBanner';
import { Button, IconButton } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { DateRangePicker } from '../components/ui/DateRangePicker';
import { Popover } from '../components/ui/Popover';
import { useMenu } from '../components/ui/Menu';
import { api } from '../lib/api';
import { beforeJoining } from '../lib/attendanceStatus';
import { exportRegisterExcel } from '../lib/registerExport';
import {
  currentMonth,
  daysInRange,
  formatDateRangeLabel,
  monthBounds,
  parseISODate,
  shiftMonth,
  toISODate,
} from '../lib/format';

const SORT_OPTIONS = [
  { value: 'id', label: 'ID' },
  { value: 'name', label: 'Name' },
  { value: 'department', label: 'Department' },
  { value: 'salary', label: 'Base salary' },
  { value: 'attendance', label: 'Attendance %' },
  { value: 'absences', label: 'Most absences' },
];

export default function Attendance() {
  const [range, setRange] = usePersistentState('attendance:range', () => monthBounds(currentMonth()));
  const [employees, setEmployees] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = usePersistentState('attendance:search', '');
  const [department, setDepartment] = usePersistentState('attendance:department', '');
  const [deviceFilter, setDeviceFilter] = usePersistentState('attendance:deviceFilter', '');
  const [empStatus, setEmpStatus] = usePersistentState('attendance:empStatus', '');
  const [statusFilter, setStatusFilter] = usePersistentState('attendance:statusFilter', '');
  const [sortBy, setSortBy] = usePersistentState('attendance:sortBy', 'name');
  const [sortDesc, setSortDesc] = usePersistentState('attendance:sortDesc', false);
  const [devices, setDevices] = useState([]);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const loadVersion = useRef(0);

  const filterMenu = useMenu();
  const activeFiltersCount = [department, deviceFilter, empStatus, statusFilter].filter(Boolean).length;

  const days = useMemo(() => daysInRange(range.start, range.end), [range]);

  const shiftRange = (dir) => {
    const startDate = parseISODate(range.start);
    const monthKey = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}`;
    const bounds = monthBounds(monthKey);
    if (range.start === bounds.start && range.end === bounds.end) {
      setRange(monthBounds(shiftMonth(monthKey, dir)));
      return;
    }
    const endDate = parseISODate(range.end);
    const spanDays = Math.round((endDate - startDate) / 86400000) + 1;
    const newStart = new Date(startDate);
    newStart.setDate(newStart.getDate() + dir * spanDays);
    const newEnd = new Date(endDate);
    newEnd.setDate(newEnd.getDate() + dir * spanDays);
    setRange({ start: toISODate(newStart), end: toISODate(newEnd) });
  };

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError(null);
    try {
      // Three requests in parallel: employees, devices and the whole attendance grid.
      const [empRes, devRes, rangeRes] = await Promise.all([
        api.getEmployees({}),
        api.getDevices(),
        api.getAttendanceRange(range.start, range.end),
      ]);
      if (version !== loadVersion.current) return;
      setEmployees(empRes.data || []);
      setDevices(devRes.data || []);

      const map = {};
      for (const rec of rangeRes.data || []) {
        const day = String(rec.work_date).slice(0, 10);
        (map[rec.enroll_number] ||= {})[day] = { ...rec, work_date: day };
      }
      setAttendanceMap(map);
    } catch (e) {
      if (version === loadVersion.current) setError(e.message);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    setLoading(true);
    load();
    return () => { loadVersion.current++; };
  }, [load]);

  const handleOptimisticUpdate = useCallback((updates) => {
    setAttendanceMap(prev => {
      const next = { ...prev };
      for (const { enroll_number, work_date, record } of updates) {
        if (!next[enroll_number]) next[enroll_number] = {};
        next[enroll_number] = { 
          ...next[enroll_number], 
          [work_date]: { ...next[enroll_number][work_date], is_modified: true, ...record } 
        };
      }
      return next;
    });
  }, []);

  const handleDataChanged = useCallback((affectedMonth) => {
    // Auto-compute payroll for the affected month in the background and invalidate reports
    if (affectedMonth) {
      const monthStr = affectedMonth.slice(0, 7) + '-01';
      // Recompute draft payroll in the background; caches refresh when it finishes.
      api.computePayroll(monthStr).catch(() => {});
    }
  }, []);

  const departments = useMemo(
    () => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(),
    [employees]
  );

  const filteredSorted = useMemo(() => {
    let list = employees.filter((e) => {
      if (search && !e.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (department && e.department !== department) return false;
      if (deviceFilter) {
        if (deviceFilter === 'none' && e.primary_device_id) return false;
        if (deviceFilter !== 'none' && e.primary_device_id !== deviceFilter) return false;
      }
      if (empStatus) {
        const isCurrentlyActive = !e.is_deleted && e.is_active !== false;
        if (empStatus === 'active' && !isCurrentlyActive) return false;
        if (empStatus === 'inactive' && isCurrentlyActive) return false;
      }
      return true;
    });

    const statsFor = (e) => {
      const rec = attendanceMap[e.enroll_number] || {};
      let present = 0;
      let absent = 0;
      days.forEach(day => {
        if (day.isFuture) return;
        const r = rec[day.iso];
        if (!r && beforeJoining(e, day.iso)) return; // not joined yet — not an absence
        if (r) {
          const s = r.status.toLowerCase();
          if (s.includes('present') || s.includes('half day')) present++;
          else if (s === 'absent') absent++;
        } else if (!day.isWeekend) {
          absent++; // inferred absence
        }
      });
      const totalWorkdays = present + absent;
      const pct = totalWorkdays > 0 ? (present / totalWorkdays) * 100 : 0;
      return { present, absent, pct };
    };

    if (statusFilter) {
      list = list.filter((e) => {
        const rec = attendanceMap[e.enroll_number] || {};
        return days.some(day => {
          if (day.isFuture) return false;
          const r = rec[day.iso];
          if (!r && beforeJoining(e, day.iso)) return false;
          const s = r ? r.status.toLowerCase() : '';
          if (statusFilter === 'absent') return (r && s === 'absent') || (!r && !day.isWeekend);
          if (statusFilter === 'present') return r && s.includes('present');
          if (statusFilter === 'half-day') return r && s.includes('half day');
          return false;
        });
      });
    }

    if (sortBy === 'id') list = [...list].sort((a, b) => sortDesc ? b.enroll_number - a.enroll_number : a.enroll_number - b.enroll_number);
    else if (sortBy === 'name') list = [...list].sort((a, b) => sortDesc ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
    else if (sortBy === 'department') list = [...list].sort((a, b) => sortDesc ? (b.department || '').localeCompare(a.department || '') : (a.department || '').localeCompare(b.department || ''));
    else if (sortBy === 'salary') list = [...list].sort((a, b) => sortDesc ? a.base_salary - b.base_salary : b.base_salary - a.base_salary);
    else if (sortBy === 'attendance') list = [...list].sort((a, b) => sortDesc ? statsFor(a).pct - statsFor(b).pct : statsFor(b).pct - statsFor(a).pct);
    else if (sortBy === 'absences') list = [...list].sort((a, b) => sortDesc ? statsFor(a).absent - statsFor(b).absent : statsFor(b).absent - statsFor(a).absent);

    return list;
  }, [employees, attendanceMap, search, department, deviceFilter, empStatus, statusFilter, sortBy, sortDesc, days]);

  const handleExport = async () => {
    // Loaded only when exporting (~0.9 MB) so the page itself stays light.
    const [{ default: ExcelJS }, { saveAs }] = await Promise.all([import('exceljs'), import('file-saver')]);
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Attendance');

    const columns = [
      { header: 'Employee ID', key: 'id', width: 15 },
      { header: 'Name', key: 'name', width: 25 },
      { header: 'Department', key: 'department', width: 20 },
      ...days.map(d => ({
        header: `${new Date(d.iso).getDate()}/${new Date(d.iso).getMonth() + 1}`,
        key: d.iso,
        width: 10
      }))
    ];
    worksheet.columns = columns;
    worksheet.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];

    const headerRow = worksheet.getRow(1);
    headerRow.height = 30;
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 11 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    const getXlsxColor = (status) => {
      switch (status) {
        case 'present': 
        case 'present (no out)': return { bg: 'FFF0F9FF', text: 'FF0369A1' };
        case 'absent': return { bg: 'FFFFF1F2', text: 'FFBE123C' };
        case 'half day': return { bg: 'FFFDF2F8', text: 'FFBE185D' };
        case 'holiday': return { bg: 'FFECFDF5', text: 'FF047857' };
        case 'weekend': return { bg: 'FFEEF2FF', text: 'FF4338CA' };
        default: return null;
      }
    };

    filteredSorted.forEach(emp => {
      const rowData = {
        id: emp.enroll_number,
        name: emp.name,
        department: emp.department || 'N/A'
      };
      
      const rec = attendanceMap[emp.enroll_number] || {};

      days.forEach(d => {
        const r = rec[d.iso];
        let content = '';
        if (r && r.status) {
          content = r.status;
        } else if (beforeJoining(emp, d.iso)) {
          content = 'Not joined';
        } else if (d.isWeekend) {
          content = 'Weekend';
        } else if (!d.isFuture) {
          content = 'Absent';
        }
        rowData[d.iso] = content;
      });

      const row = worksheet.addRow(rowData);
      row.height = 25;

      [row.getCell(1), row.getCell(2), row.getCell(3)].forEach((c, i) => {
        c.alignment = { vertical: 'middle' };
        c.font = { size: 10 };
        if (i === 1) c.font.bold = true;
      });

      days.forEach((d, idx) => {
        const cell = row.getCell(idx + 4);
        const r = rec[d.iso];
        let status = '';
        if (r && r.status) status = r.status.toLowerCase();
        else if (beforeJoining(emp, d.iso)) status = '';
        else if (d.isWeekend) status = 'weekend';
        else if (!d.isFuture) status = 'absent';

        const colors = getXlsxColor(status);
        if (colors) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.bg } };
          cell.font = { color: { argb: colors.text }, bold: true, size: 9 };
        } else {
          cell.font = { color: { argb: 'FF94A3B8' }, size: 9 };
        }
        
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveAs(blob, `Attendance_${range.start}_to_${range.end}.xlsx`);
  };

  return (
    <>
      <Topbar title="Attendance" subtitle={formatDateRangeLabel(range.start, range.end)} onRefresh={load} refreshing={loading} />

      <div className="flex-1 flex flex-col min-h-0 p-7 pb-0">
        <MissingPunchBanner onSyncComplete={load} />
        <div className="flex-1 flex flex-col min-h-0 pb-7">
          {/* Filter bar */}
          <div className="flex items-center gap-2 mb-4 flex-nowrap shrink-0">
            <div className="flex items-center gap-1 rounded-control border border-[var(--color-hairline-strong)] p-1 shrink-0">
              <IconButton icon={ChevronLeft} size={32} onClick={() => shiftRange(-1)} />
              <DateRangePicker value={range} onChange={setRange} className="border-0 h-8" />
              <IconButton icon={ChevronRight} size={32} onClick={() => shiftRange(1)} />
            </div>

            <div className="flex items-center gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] w-56 shrink-0">
              <Search size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee…"
                className="bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none w-full"
              />
            </div>

            <Button
              variant={activeFiltersCount > 0 ? 'primary' : 'secondary'}
              icon={Filter}
              onClick={filterMenu.openFromTrigger}
              ref={filterMenu.triggerRef}
            >
              Filters {activeFiltersCount > 0 && `(${activeFiltersCount})`}
            </Button>
            
            {search && (
              <button onClick={() => setSearch('')} className="text-[13px] font-medium text-mauve hover:opacity-75 px-2">
                Clear search
              </button>
            )}

            <div className="flex items-center gap-1.5 ml-auto shrink-0">
              <Button variant="secondary" icon={FileSpreadsheet} disabled={reportBusy} title="Monthly register: code per day, totals, in-out times, department summary"
                onClick={async () => {
                  setReportBusy(true);
                  try { await exportRegisterExcel(range.start.slice(0, 7), department || undefined); }
                  catch (e) { setError(`Report export failed: ${e.message}`); }
                  finally { setReportBusy(false); }
                }}>
                {reportBusy ? 'Preparing…' : 'Monthly report'}
              </Button>
              <Button variant="secondary" icon={Printer} title="Printable register — save as PDF from the print dialog"
                onClick={() => window.open(`/print/register?month=${range.start.slice(0, 7)}${department ? `&department=${encodeURIComponent(department)}` : ''}`, '_blank')}>
                Print
              </Button>
              <Button variant="secondary" icon={Download} onClick={handleExport}>
                Export
              </Button>
              <Dropdown value={sortBy} onChange={setSortBy} className="w-32" options={SORT_OPTIONS} />
              <div className="rounded-control border border-[var(--color-hairline-strong)]">
                <IconButton
                  icon={sortDesc ? ArrowDown : ArrowUp}
                  size={38}
                  onClick={() => setSortDesc(!sortDesc)}
                  className="hover:text-ink"
                />
              </div>
              <Button variant="secondary" icon={RefreshCw} onClick={() => setSyncModalOpen(true)}>
                Manual sync
              </Button>
            </div>
          </div>

          <Popover open={filterMenu.open} onClose={() => filterMenu.setOpen(false)} position={filterMenu.position} width={260}>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-ink">Filters</h3>
                {activeFiltersCount > 0 && (
                  <button
                    onClick={() => {
                      setDepartment('');
                      setDeviceFilter('');
                      setEmpStatus('');
                      setStatusFilter('');
                    }}
                    className="text-[12px] font-medium text-mauve hover:opacity-75"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted uppercase mb-1.5">Department</label>
                  <Dropdown
                    value={department}
                    onChange={setDepartment}
                    className="w-full"
                    options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: d, label: d }))]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted uppercase mb-1.5">Device</label>
                  <Dropdown
                    value={deviceFilter}
                    onChange={setDeviceFilter}
                    className="w-full"
                    options={[
                      { value: '', label: 'All devices' },
                      ...devices.map((d) => ({ value: d.id, label: d.name })),
                      { value: 'none', label: 'Unassigned' }
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted uppercase mb-1.5">Employee Status</label>
                  <Dropdown
                    value={empStatus}
                    onChange={setEmpStatus}
                    className="w-full"
                    options={[
                      { value: '', label: 'Any emp status' },
                      { value: 'active', label: 'Active' },
                      { value: 'inactive', label: 'Inactive' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted uppercase mb-1.5">Attendance Status</label>
                  <Dropdown
                    value={statusFilter}
                    onChange={setStatusFilter}
                    className="w-full"
                    options={[
                      { value: '', label: 'Any att status' },
                      { value: 'present', label: 'Present' },
                      { value: 'half-day', label: 'Half-day' },
                      { value: 'absent', label: 'Absent' },
                    ]}
                  />
                </div>
              </div>
            </div>
          </Popover>

          {error && (
            <div className="mb-4 px-4 py-3 rounded-control bg-mauve-soft text-[13px] text-mauve shrink-0">{error}</div>
          )}

          <AttendanceGrid
            className="flex-1"
            employees={filteredSorted}
            days={days}
            devices={devices}
            attendanceMap={attendanceMap}
            loading={loading}
            onDataChanged={handleDataChanged}
            onOptimisticUpdate={handleOptimisticUpdate}
          />
        </div>
      </div>

        {syncModalOpen && (
          <SyncAttendanceModal
            isOpen={syncModalOpen}
            onClose={() => setSyncModalOpen(false)}
            devices={devices}
            onDone={() => { setLoading(true); return load(); }}
          />
        )}
    </>
  );
}
