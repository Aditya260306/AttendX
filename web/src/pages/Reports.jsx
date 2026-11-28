import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistentState } from '../lib/usePersistentState';
import { ChevronLeft, ChevronRight, Download, Activity, AlertTriangle, ArrowUp, ArrowDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Topbar } from '../components/layout/Topbar';
import { Card, CardHeader } from '../components/ui/Card';
import { Button, IconButton } from '../components/ui/Button';
import { AttendanceTrendChart } from '../components/charts/AttendanceTrendChart';
import { AttendanceMixChart } from '../components/charts/AttendanceMixChart';
import { NetPayByEmployeeChart } from '../components/charts/NetPayByEmployeeChart';
import { OvertimeList } from '../components/dashboard/OvertimeList';
import { api, CK } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { currentMonth, formatCurrency, formatMonthLabel, formatNumber, relativeTime, shiftMonth, todayISO } from '../lib/format';
import { toCSV, downloadCSV } from '../lib/csv';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PAGE_SIZE = 10;
const TABS = ['Attendance', 'Payroll', 'Devices & Sync'];

const HEALTH_RANK = { Active: 0, 'Recently Active': 1, 'Inactive (<24h)': 2, 'Offline (>24h)': 3, 'Never Connected': 4 };
const HEALTH_COLOR = {
  Active: 'var(--color-sage)',
  'Recently Active': 'var(--color-sage)',
  'Inactive (<24h)': 'var(--color-mauve)',
  'Offline (>24h)': 'var(--color-mauve)',
  'Never Connected': 'var(--color-ink-muted)',
};
const HEALTH_BG = {
  Active: 'bg-sage-soft text-sage',
  'Recently Active': 'bg-sage-soft text-sage',
  'Inactive (<24h)': 'bg-mauve-soft text-mauve',
  'Offline (>24h)': 'bg-mauve-soft text-mauve',
  'Never Connected': 'bg-[var(--color-hairline)] text-ink-muted',
};

const EMPTY_ARRAY = [];
const EMPTY_OBJECT = {};

// ── Mini stat pill ────────────────────────────────────────────────────────────
function MiniStat({ label, value, sub, accent = false, warning = false }) {
  const style = warning
    ? { borderColor: 'color-mix(in oklab, var(--color-mauve) 30%, transparent)', background: 'var(--color-mauve-soft)' }
    : accent
    ? { borderColor: 'color-mix(in oklab, var(--color-sage) 30%, transparent)', background: 'var(--color-sage-soft)' }
    : { borderColor: 'var(--color-hairline)', background: 'var(--color-surface)' };
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3 rounded-control border" style={style}>
      <div className={`text-[11px] font-medium uppercase tracking-wide ${warning ? 'text-mauve' : accent ? 'text-sage' : 'text-ink-muted'}`}>{label}</div>
      <div className={`font-serif text-[22px] leading-none ${warning ? 'text-mauve' : 'text-ink'}`}>{value}</div>
      {sub && <div className="text-[11.5px] text-ink-muted mt-0.5">{sub}</div>}
    </div>
  );
}

// ── Stat skeleton ─────────────────────────────────────────────────────────────
function StatSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[1, 2, 3, 4].map((i) => <div key={i} className="h-[80px] rounded-control bg-[var(--color-hairline)] animate-pulse" />)}
    </div>
  );
}

// ── Pagination bar ────────────────────────────────────────────────────────────
function Pagination({ page, total, pageSize, onChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--color-hairline)]">
      <span className="text-[12px] text-ink-muted">
        {Math.min(page * pageSize + 1, total)}–{Math.min((page + 1) * pageSize, total)} of {total}
      </span>
      <div className="flex items-center gap-1">
        <button
          disabled={page === 0}
          onClick={() => onChange(page - 1)}
          className="w-7 h-7 rounded-control flex items-center justify-center text-ink-muted hover:text-ink hover:bg-[var(--color-paper)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft size={14} />
        </button>
        <span className="text-[12.5px] text-ink-muted px-2 tabular-nums">{page + 1} / {totalPages}</span>
        <button
          disabled={page >= totalPages - 1}
          onClick={() => onChange(page + 1)}
          className="w-7 h-7 rounded-control flex items-center justify-center text-ink-muted hover:text-ink hover:bg-[var(--color-paper)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

// ── Concern flag row ──────────────────────────────────────────────────────────
function FlagRow({ name, detail, onClick }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between px-4 py-2.5 rounded-control hover:bg-[var(--color-paper)] transition-colors text-left group"
    >
      <div className="flex items-center gap-2.5">
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--color-mauve)' }} />
        <span className="text-[13.5px] font-medium text-ink group-hover:text-sage transition-colors">{name}</span>
      </div>
      <span className="text-[12.5px] text-ink-muted tabular-nums">{detail}</span>
    </button>
  );
}

export default function Reports() {
  const navigate = useNavigate();
  const [month, setMonth] = usePersistentState('reports:month', currentMonth());
  const [tab, setTab] = usePersistentState('reports:tab', 'Attendance');
  const [error, setError] = useState(null);

  // Pagination states
  const [devicePage, setDevicePage] = useState(0);
  const [syncPage, setSyncPage] = useState(0);

  // Cached queries
  const { data: trendsRaw, loading: l1, refetch: r1 } = useQuery(CK.attendanceTrends(month), () => api.getAttendanceTrends(month), { ttl: 3 * 60_000 });
  const { data: paySummaryRaw, loading: l2, refetch: r2 } = useQuery(CK.payrollSummary(month), () => api.getPayrollSummary(month), { ttl: 2 * 60_000 });
  const { data: deptRaw, loading: l3, refetch: r3 } = useQuery(CK.deptSummary(month), () => api.getDepartmentSummary(month), { ttl: 3 * 60_000 });
  const { data: otRaw, loading: l4, refetch: r4 } = useQuery(CK.overtimeTrends(month), () => api.getOvertimeTrends(month), { ttl: 2 * 60_000 });
  const { data: healthRaw, loading: l5, refetch: r5 } = useQuery(CK.deviceHealth, () => api.getDeviceHealth(), { ttl: 45_000 });
  const { data: syncRaw, loading: l6, refetch: r6 } = useQuery(CK.syncHistory(50), () => api.getSyncHistory({ limit: 50 }), { ttl: 60_000 });
  const { data: empRaw, loading: l7, refetch: r7 } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });

  const loading = l1 || l2 || l3 || l4 || l5 || l6 || l7;

  const handleRefresh = () => { r1(); r2(); r3(); r4(); r5(); r6(); r7(); };

  // Data parsers (memoized based on queries)
  const emps = empRaw?.data ?? empRaw ?? EMPTY_ARRAY;
  const empMap = useMemo(() => Object.fromEntries(emps.map((e) => [e.id, e])), [emps]);

  const trends = useMemo(() => {
    const rows = trendsRaw?.data ?? trendsRaw ?? EMPTY_ARRAY;
    const byMonth = {};
    for (const r of rows) {
      const key = r.month;
      if (!byMonth[key]) byMonth[key] = { present: 0, absent: 0, late: 0 };
      byMonth[key].present += r.present_days || 0;
      byMonth[key].absent += r.absent_days || 0;
      byMonth[key].late += r.late_days || 0;
    }
    return Object.entries(byMonth)
      .sort(([a], [b]) => new Date(a) - new Date(b))
      .map(([m, v]) => ({ label: MONTH_NAMES[new Date(m).getMonth()], ...v }));
  }, [trendsRaw]);

  const payrollSummary = paySummaryRaw?.summary ?? paySummaryRaw ?? null;
  const payrollRows = useMemo(() => {
    const details = paySummaryRaw?.details ?? EMPTY_ARRAY;
    return details.map((p) => ({ ...p, employee: empMap[p.employee_id] }));
  }, [paySummaryRaw, empMap]);

  const deptSummary = deptRaw?.summary ?? deptRaw ?? EMPTY_OBJECT;
  
  const overtimeTotals = otRaw?.totals ?? null;
  const overtimeDetails = useMemo(() => {
    const details = otRaw?.details ?? EMPTY_ARRAY;
    return details.map((p) => ({
      ...p,
      name: empMap[p.employee_id]?.name,
      department: empMap[p.employee_id]?.department,
    }));
  }, [otRaw, empMap]);

  const deviceHealth = useMemo(() => {
    const data = healthRaw?.data ?? healthRaw ?? EMPTY_ARRAY;
    return [...data].sort((a, b) => (HEALTH_RANK[a.health_status] ?? 9) - (HEALTH_RANK[b.health_status] ?? 9));
  }, [healthRaw]);

  const syncHistory = syncRaw?.data ?? syncRaw ?? EMPTY_ARRAY;

  // pagination resets when month changes (or at least device/sync pages could, though they aren't month dependent)
  useEffect(() => {
    setDevicePage(0);
    setSyncPage(0);
  }, [month]);

  // ── Derived data ──────────────────────────────────────────────────────────

  const attendanceMixData = useMemo(
    () =>
      [...payrollRows]
        .map((r) => ({
          label: r.employee?.name || 'Unknown',
          present: Math.max(0, r.days_attended - r.days_half),
          half: r.days_half,
          absent: r.days_absent,
        }))
        .sort((a, b) => b.absent - a.absent),
    [payrollRows]
  );

  const worstAttendees = useMemo(
    () => attendanceMixData.slice(0, 5).filter((r) => r.absent > 0),
    [attendanceMixData]
  );

  const attendanceSummary = useMemo(() => {
    const total = payrollRows.reduce((s, r) => s + (r.days_attended || 0), 0);
    const absent = payrollRows.reduce((s, r) => s + (r.days_absent || 0), 0);
    const late = payrollRows.reduce((s, r) => s + (r.days_half || 0), 0);
    const perfect = payrollRows.filter((r) => r.days_absent === 0).length;
    return { total, absent, late, perfect, headcount: payrollRows.length };
  }, [payrollRows]);

  const topEarner = useMemo(
    () => [...payrollRows].sort((a, b) => b.net_pay - a.net_pay)[0],
    [payrollRows]
  );
  const topOvertimeEmp = useMemo(
    () => [...overtimeDetails].sort((a, b) => b.overtime_hours - a.overtime_hours)[0],
    [overtimeDetails]
  );
  const worstPayrollEmp = useMemo(
    () => [...payrollRows].filter((r) => r.days_absent > 0).sort((a, b) => b.days_absent - a.days_absent)[0],
    [payrollRows]
  );

  const netPayChartData = useMemo(
    () => [...payrollRows].map((r) => ({ label: r.employee?.name || 'Unknown', value: r.net_pay })).sort((a, b) => b.value - a.value),
    [payrollRows]
  );

  const deptByPerHead = useMemo(
    () =>
      Object.entries(deptSummary)
        .map(([dept, s]) => ({
          label: dept,
          total: s.total_salary,
          count: s.count,
          perHead: s.count > 0 ? s.total_salary / s.count : 0,
          overtime: s.total_overtime,
        }))
        .sort((a, b) => b.perHead - a.perHead),
    [deptSummary]
  );

  const activeDevices = deviceHealth.filter((d) => d.health_status === 'Active' || d.health_status === 'Recently Active').length;
  const offlineDevices = deviceHealth.filter((d) => d.health_status === 'Offline (>24h)' || d.health_status === 'Never Connected').length;

  const staleSyncDevices = useMemo(
    () => deviceHealth.filter((d) => !d.last_seen || (Date.now() - new Date(d.last_seen).getTime()) / 36e5 > 12),
    [deviceHealth]
  );

  const totalRecordsSynced = useMemo(
    () => syncHistory.reduce((s, r) => s + (r.records_count || 0), 0),
    [syncHistory]
  );
  const lastSyncEntry = syncHistory[0] || null;

  // Paginated slices
  const pagedDevices = deviceHealth.slice(devicePage * PAGE_SIZE, (devicePage + 1) * PAGE_SIZE);
  const pagedSync = syncHistory.slice(syncPage * PAGE_SIZE, (syncPage + 1) * PAGE_SIZE);

  // ── CSV exports ────────────────────────────────────────────────────────────

  const exportPayroll = () => {
    if (!payrollRows.length) return;
    downloadCSV(`payroll-report-${month}.csv`, toCSV(payrollRows, [
      { label: 'name', value: (r) => r.employee?.name },
      { label: 'department', value: (r) => r.employee?.department },
      { label: 'days_attended', value: (r) => r.days_attended },
      { label: 'days_half', value: (r) => r.days_half },
      { label: 'days_absent', value: (r) => r.days_absent },
      { label: 'overtime_hours', value: (r) => r.overtime_hours },
      { label: 'total_earnings', value: (r) => r.total_earnings },
      { label: 'net_pay', value: (r) => r.net_pay },
    ]));
  };

  const exportAttendanceTrends = () => {
    if (!trends.length) return;
    downloadCSV(`attendance-trends-${month}.csv`, toCSV(trends, [
      { label: 'month', value: (r) => r.label },
      { label: 'present', value: (r) => r.present },
      { label: 'late', value: (r) => r.late },
      { label: 'absent', value: (r) => r.absent },
    ]));
  };

  const exportOvertime = () => {
    if (!overtimeDetails.length) return;
    downloadCSV(`overtime-${month}.csv`, toCSV(overtimeDetails, [
      { label: 'name', value: (r) => r.name },
      { label: 'department', value: (r) => r.department },
      { label: 'overtime_hours', value: (r) => r.overtime_hours },
      { label: 'overtime_amount', value: (r) => r.overtime_amount },
    ]));
  };

  const exportDeptSummary = () => {
    if (!deptByPerHead.length) return;
    downloadCSV(`department-summary-${month}.csv`, toCSV(deptByPerHead, [
      { label: 'department', value: (d) => d.label },
      { label: 'employees', value: (d) => d.count },
      { label: 'total_earnings', value: (d) => d.total },
      { label: 'cost_per_head', value: (d) => Math.round(d.perHead) },
      { label: 'total_overtime', value: (d) => d.overtime },
    ]));
  };

  const exportDeviceHealth = () => {
    if (!deviceHealth.length) return;
    downloadCSV(`device-health-${todayISO()}.csv`, toCSV(deviceHealth, [
      { label: 'name', value: (d) => d.name },
      { label: 'health_status', value: (d) => d.health_status },
      { label: 'last_seen', value: (d) => d.last_seen || 'Never' },
    ]));
  };

  const exportSyncHistory = () => {
    if (!syncHistory.length) return;
    downloadCSV(`sync-history-${todayISO()}.csv`, toCSV(syncHistory, [
      { label: 'device_name', value: (r) => r.device_name },
      { label: 'action', value: (r) => r.action },
      { label: 'records_count', value: (r) => r.records_count },
      { label: 'status', value: (r) => r.status },
      { label: 'created_at', value: (r) => r.created_at },
    ]));
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <Topbar
        title="Reports & Analytics"
        subtitle="Historical data &amp; system health"
        onRefresh={handleRefresh}
      />

      <div className="flex-1 overflow-y-auto p-7">
        <div className="flex flex-col gap-4 mb-7">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1 rounded-control border border-[var(--color-hairline-strong)]">
              <IconButton icon={ChevronLeft} size={36} onClick={() => setMonth((m) => shiftMonth(m, -1))} />
              <span className="text-[13px] font-medium text-ink px-1 min-w-[120px] text-center">{formatMonthLabel(month)}</span>
              <IconButton icon={ChevronRight} size={36} onClick={() => setMonth((m) => shiftMonth(m, 1))} />
            </div>
            <span className="text-[12.5px] text-ink-muted">Month-scoped for payroll &amp; attendance · Device data is live</span>
          </div>

          <div className="flex items-center gap-1 border-b border-[var(--color-hairline)]">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`relative px-4 py-2.5 text-[13.5px] font-medium transition-colors ${tab === t ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
              >
                {t}
                {tab === t && (
                  <div
                    className="absolute left-0 right-0 -bottom-px h-[2px] bg-sage" />
                )}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="mb-5 px-4 py-3 rounded-control bg-mauve-soft text-[13px] text-mauve">{error}</div>}

        {/* ══ ATTENDANCE ══════════════════════════════════════════════════════ */}
        {tab === 'Attendance' && (
          <div key="attendance" className="flex flex-col gap-5">

            {loading ? <StatSkeleton /> : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MiniStat label="Days present" value={attendanceSummary.total} sub="across all employees" />
                <MiniStat label="Days absent" value={attendanceSummary.absent} sub={`${payrollRows.length} employees tracked`} warning={attendanceSummary.absent > 20} />
                <MiniStat label="Half-days" value={attendanceSummary.late} sub="partial attendance" />
                <MiniStat label="Perfect attendance" value={attendanceSummary.perfect} sub={`of ${attendanceSummary.headcount} employees`} accent={attendanceSummary.perfect > 0} />
              </div>
            )}

            {!loading && worstAttendees.length > 0 && (
              <Card>
                <CardHeader title="Needs attention" subtitle={`Employees with highest absences · ${formatMonthLabel(month)}`} />
                {/* Fixed height — scrollable if list overflows */}
                <div className="px-2 pb-3 pt-1 flex flex-col max-h-[220px] overflow-y-auto">
                  {worstAttendees.map((r) => (
                    <FlagRow key={r.label} name={r.label} detail={`${r.absent} absent · ${r.half} half-day`} onClick={() => navigate('/employees')} />
                  ))}
                </div>
              </Card>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <Card className="lg:col-span-2">
                <CardHeader
                  title="Attendance trend"
                  subtitle="Present · late · absent — last 3 months"
                  action={<Button variant="ghost" size="sm" icon={Download} onClick={exportAttendanceTrends}>Export</Button>}
                />
                {/* Fixed chart height */}
                <div className="p-6 pt-3 h-[280px]">
                  <AttendanceTrendChart data={trends} loading={loading} />
                </div>
              </Card>

              <Card>
                <CardHeader title="By employee" subtitle={`${formatMonthLabel(month)} · most absent first`} />
                {/* Fixed height, internal scroll — chart grows with data */}
                <div className="p-4 pt-3 h-[280px] overflow-y-auto">
                  <AttendanceMixChart data={attendanceMixData} loading={loading} />
                </div>
              </Card>
            </div>

          </div>
        )}

        {/* ══ PAYROLL ═════════════════════════════════════════════════════════ */}
        {tab === 'Payroll' && (
          <div key="payroll" className="flex flex-col gap-5">

            {loading ? <StatSkeleton /> : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <MiniStat label="Total net pay" value={payrollSummary ? formatCurrency(payrollSummary.total_net_pay) : '—'} sub={`${payrollSummary?.total_employees || 0} employees`} />
                <MiniStat label="Total earnings" value={payrollSummary ? formatCurrency(payrollSummary.total_earnings) : '—'} sub="base pay + overtime" />
                <MiniStat
                  label="Overtime payout"
                  value={overtimeTotals ? formatCurrency(overtimeTotals.total_overtime_amount) : '—'}
                  sub={overtimeTotals ? `${formatNumber(overtimeTotals.total_overtime_hours)}h · ${overtimeTotals.employees_with_ot} emp` : undefined}
                  warning={!!overtimeTotals && overtimeTotals.total_overtime_amount > 50000}
                />
              </div>
            )}

            {!loading && (topEarner || topOvertimeEmp || worstPayrollEmp) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {topEarner && (
                  <div className="flex flex-col gap-1 px-4 py-3.5 rounded-control border" style={{ borderColor: 'color-mix(in oklab, var(--color-sage) 25%, transparent)', background: 'var(--color-sage-soft)' }}>
                    <div className="text-[11px] font-medium text-sage uppercase tracking-wide flex items-center gap-1"><ArrowUp size={11} /> Highest net pay</div>
                    <div className="text-[15px] font-medium text-ink truncate">{topEarner.employee?.name || '—'}</div>
                    <div className="text-[13px] text-ink-secondary">{formatCurrency(topEarner.net_pay)}</div>
                  </div>
                )}
                {topOvertimeEmp && (
                  <div className="flex flex-col gap-1 px-4 py-3.5 rounded-control border" style={{ borderColor: 'color-mix(in oklab, var(--color-mauve) 25%, transparent)', background: 'var(--color-mauve-soft)' }}>
                    <div className="text-[11px] font-medium text-mauve uppercase tracking-wide flex items-center gap-1"><Activity size={11} /> Most overtime</div>
                    <div className="text-[15px] font-medium text-ink truncate">{topOvertimeEmp.name || '—'}</div>
                    <div className="text-[13px] text-ink-secondary">{formatNumber(topOvertimeEmp.overtime_hours)}h · {formatCurrency(topOvertimeEmp.overtime_amount)}</div>
                  </div>
                )}
                {worstPayrollEmp && (
                  <div className="flex flex-col gap-1 px-4 py-3.5 rounded-control border border-[var(--color-hairline-strong)] bg-[var(--color-paper)]">
                    <div className="text-[11px] font-medium text-ink-muted uppercase tracking-wide flex items-center gap-1"><ArrowDown size={11} /> Most absences</div>
                    <div className="text-[15px] font-medium text-ink truncate">{worstPayrollEmp.employee?.name || '—'}</div>
                    <div className="text-[13px] text-ink-secondary">{worstPayrollEmp.days_absent} absent · net {formatCurrency(worstPayrollEmp.net_pay)}</div>
                  </div>
                )}
              </div>
            )}

            {/* Charts — fixed height, internal scroll */}
            <div className="grid grid-cols-1 gap-5">
              <Card>
                <CardHeader title="Net pay by employee" subtitle={`${formatMonthLabel(month)} · highest first`} action={<Button variant="ghost" size="sm" icon={Download} onClick={exportPayroll}>Export</Button>} />
                <div className="px-6 pb-6 pt-3 h-[340px] overflow-y-auto">
                  <NetPayByEmployeeChart data={netPayChartData} loading={loading} />
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Overtime — fixed height body, scroll */}
              <Card>
                <CardHeader title="Overtime breakdown" subtitle={`${formatMonthLabel(month)} · sorted by hours`} action={<Button variant="ghost" size="sm" icon={Download} onClick={exportOvertime}>Export</Button>} />
                <div className="px-5 pt-2 h-[300px] overflow-y-auto">
                  <OvertimeList items={overtimeDetails} loading={loading} />
                </div>
                {!loading && overtimeTotals && (
                  <div className="mx-5 mb-5 mt-3 px-4 py-3 rounded-control bg-[var(--color-paper)] border border-[var(--color-hairline)] flex items-center gap-6">
                    <div>
                      <div className="text-[11px] text-ink-muted">Total hours</div>
                      <div className="font-serif text-[18px] text-mauve">{formatNumber(overtimeTotals.total_overtime_hours)}h</div>
                    </div>
                    <div className="w-px h-8 bg-[var(--color-hairline)]" />
                    <div>
                      <div className="text-[11px] text-ink-muted">Total payout</div>
                      <div className="font-serif text-[18px] text-ink">{formatCurrency(overtimeTotals.total_overtime_amount)}</div>
                    </div>
                    <div className="w-px h-8 bg-[var(--color-hairline)]" />
                    <div>
                      <div className="text-[11px] text-ink-muted">Employees</div>
                      <div className="font-serif text-[18px] text-ink">{overtimeTotals.employees_with_ot}</div>
                    </div>
                  </div>
                )}
              </Card>

              {/* Department cost — fixed height body, scroll */}
              <Card>
                <CardHeader title="Department cost" subtitle={`${formatMonthLabel(month)} · cost per head`} action={<Button variant="ghost" size="sm" icon={Download} onClick={exportDeptSummary}>Export</Button>} />
                <div className="p-6 pt-4 h-[380px] overflow-y-auto">
                  {loading ? (
                    <div className="flex flex-col gap-3">{[1, 2, 3].map((i) => <div key={i} className="h-14 rounded-control bg-[var(--color-hairline)] animate-pulse" />)}</div>
                  ) : !deptByPerHead.length ? (
                    <div className="py-10 text-center text-[13px] text-ink-muted">No payroll computed for this month yet</div>
                  ) : (
                    <div className="flex flex-col gap-5">
                      {deptByPerHead.map((d, i) => {
                        const maxPH = deptByPerHead[0].perHead || 1;
                        return (
                          <div key={d.label}>
                            <div className="flex items-start justify-between mb-1.5">
                              <div>
                                <span className="text-[13.5px] font-medium text-ink">{d.label}</span>
                                <span className="text-[11.5px] text-ink-muted ml-2">{d.count} people</span>
                              </div>
                              <div className="text-right">
                                <div className="text-[13px] font-medium text-ink tabular-nums">
                                  {formatCurrency(Math.round(d.perHead))}<span className="text-ink-muted font-normal text-[11px]">/head</span>
                                </div>
                                <div className="text-[11px] text-ink-muted tabular-nums">{formatCurrency(d.total)} total</div>
                              </div>
                            </div>
                            <div className="h-[3px] rounded-full bg-[var(--color-hairline)] overflow-hidden">
                              <div
                                style={{ width: `${Math.max(4, (d.perHead / maxPH) * 100)}%`, height: '100%', borderRadius: '9999px', background: i === 0 ? 'var(--color-mauve)' : 'var(--color-sage)' }}
                              />
                            </div>
                            {d.overtime > 0 && (
                              <div className="text-[11px] text-ink-muted mt-1">{formatCurrency(d.overtime)} overtime</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>
            </div>

          </div>
        )}

        {/* ══ DEVICES & SYNC ══════════════════════════════════════════════════ */}
        {tab === 'Devices & Sync' && (
          <div key="devices" className="flex flex-col gap-5">

            {loading ? <StatSkeleton /> : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MiniStat label="Online devices" value={`${activeDevices}/${deviceHealth.length}`} sub="active or recently active" accent={offlineDevices === 0} />
                <MiniStat label="Offline / never" value={offlineDevices} sub="need attention" warning={offlineDevices > 0} />
                <MiniStat label="Records synced" value={formatNumber(totalRecordsSynced)} sub="last 50 sync events" />
                <MiniStat label="Last sync" value={lastSyncEntry ? relativeTime(lastSyncEntry.created_at) : 'Never'} sub={lastSyncEntry?.device_name} />
              </div>
            )}

            {!loading && staleSyncDevices.length > 0 && (
              <div
                className="flex items-start gap-3 px-4 py-3.5 rounded-control border"
                style={{ borderColor: 'color-mix(in oklab, var(--color-mauve) 30%, transparent)', background: 'var(--color-mauve-soft)' }}
              >
                <AlertTriangle size={16} className="text-mauve mt-0.5 shrink-0" />
                <div>
                  <div className="text-[13.5px] font-medium text-mauve">
                    {staleSyncDevices.length} device{staleSyncDevices.length !== 1 ? 's' : ''} haven't synced in over 12 hours
                  </div>
                  <div className="text-[12.5px] text-ink-secondary mt-0.5">
                    {staleSyncDevices.map((d) => d.name).join(', ')} — trigger a manual sync from the Devices page
                  </div>
                </div>
              </div>
            )}

            {/* Device health — paginated table */}
            <Card>
              <CardHeader
                title="Device health"
                subtitle={`${deviceHealth.length} registered · sorted by health · ${PAGE_SIZE} per page`}
                action={<Button variant="ghost" size="sm" icon={Download} onClick={exportDeviceHealth}>Export</Button>}
              />
              <div className="px-6 pt-4">
                {loading ? (
                  <div className="flex flex-col gap-2 pb-6">{[1, 2, 3].map((i) => <div key={i} className="h-12 rounded-control bg-[var(--color-hairline)] animate-pulse" />)}</div>
                ) : !deviceHealth.length ? (
                  <div className="py-10 text-center text-[13px] text-ink-muted pb-6">No devices registered</div>
                ) : (
                  <div className="rounded-control border border-[var(--color-hairline)] overflow-hidden mb-0">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--color-hairline)] bg-[var(--color-paper)]">
                          <th className="text-left py-2.5 px-4 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Device</th>
                          <th className="text-left py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Status</th>
                          <th className="text-left py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide hidden sm:table-cell">Last seen</th>
                          <th className="text-left py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide hidden md:table-cell">Enabled</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedDevices.map((d, i) => (
                          <tr key={d.id} className={`border-b border-[var(--color-hairline)] last:border-0 ${i % 2 === 1 ? 'bg-[var(--color-paper)]' : ''}`}>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: HEALTH_COLOR[d.health_status] || 'var(--color-ink-muted)' }} />
                                <span className="text-[13.5px] font-medium text-ink">{d.name}</span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-pill text-[11.5px] font-medium ${HEALTH_BG[d.health_status] || 'bg-[var(--color-hairline)] text-ink-muted'}`}>
                                {d.health_status}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-[13px] text-ink-secondary hidden sm:table-cell">{d.last_seen ? relativeTime(d.last_seen) : 'Never'}</td>
                            <td className="py-3 px-3 hidden md:table-cell">
                              <span className={`text-[12px] ${d.is_active ? 'text-sage' : 'text-ink-muted'}`}>{d.is_active ? 'Yes' : 'No'}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <Pagination page={devicePage} total={deviceHealth.length} pageSize={PAGE_SIZE} onChange={setDevicePage} />
              {!loading && <div className="pb-2" />}
            </Card>

            {/* Sync history — paginated table */}
            <Card>
              <CardHeader
                title="Sync history"
                subtitle={`${syncHistory.length} events total · most recent first · ${PAGE_SIZE} per page`}
                action={<Button variant="ghost" size="sm" icon={Download} onClick={exportSyncHistory}>Export</Button>}
              />
              <div className="px-6 pt-4">
                {loading ? (
                  <div className="flex flex-col gap-2 pb-6">{[1, 2, 3, 4].map((i) => <div key={i} className="h-10 rounded-control bg-[var(--color-hairline)] animate-pulse" />)}</div>
                ) : !syncHistory.length ? (
                  <div className="py-10 text-center text-[13px] text-ink-muted pb-6">No sync history yet</div>
                ) : (
                  <div className="rounded-control border border-[var(--color-hairline)] overflow-hidden">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--color-hairline)] bg-[var(--color-paper)]">
                          <th className="text-left py-2.5 px-4 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Device</th>
                          <th className="text-left py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Action</th>
                          <th className="text-right py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide hidden sm:table-cell">Records</th>
                          <th className="text-left py-2.5 px-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Result</th>
                          <th className="text-right py-2.5 px-4 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedSync.map((s, i) => {
                          const ok = s.status === 'success' || s.status === 'completed';
                          return (
                            <tr key={s.id} className={`border-b border-[var(--color-hairline)] last:border-0 ${i % 2 === 1 ? 'bg-[var(--color-paper)]' : ''}`}>
                              <td className="py-2.5 px-4 text-[13px] font-medium text-ink">{s.device_name || '—'}</td>
                              <td className="py-2.5 px-3 text-[13px] text-ink-secondary capitalize">{s.action?.replace(/_/g, ' ') || '—'}</td>
                              <td className="py-2.5 px-3 text-[13px] text-ink-secondary text-right tabular-nums hidden sm:table-cell">{s.records_count ?? '—'}</td>
                              <td className="py-2.5 px-3">
                                <span className={`flex items-center gap-1 text-[12px] font-medium ${ok ? 'text-sage' : 'text-mauve'}`}>
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: ok ? 'var(--color-sage)' : 'var(--color-mauve)' }} />
                                  {s.status || '—'}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-[12px] text-ink-muted text-right tabular-nums">{relativeTime(s.created_at)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <Pagination page={syncPage} total={syncHistory.length} pageSize={PAGE_SIZE} onChange={setSyncPage} />
              {!loading && <div className="pb-2" />}
            </Card>

          </div>
        )}

      </div>
    </>
  );
}
