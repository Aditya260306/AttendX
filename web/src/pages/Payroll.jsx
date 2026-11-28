import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { usePersistentState } from '../lib/usePersistentState';
import { ChevronLeft, ChevronRight, Search, Calculator, Lock, Download, Printer } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Card, CardHeader } from '../components/ui/Card';
import { StatCard } from '../components/ui/StatCard';
import { Button, IconButton } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PayrollTable } from '../components/payroll/PayrollTable';
import { api } from '../lib/api';
import { currentMonth, formatCurrency, formatMonthLabel, shiftMonth } from '../lib/format';
import { toCSV, downloadCSV } from '../lib/csv';

const SORT_OPTIONS = [
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'net_pay', label: 'Net pay (high–low)' },
  { value: 'overtime', label: 'Overtime (high–low)' },
];

const EXPORT_COLUMNS = [
  { label: 'enroll_number', value: (r) => r.employee?.enroll_number },
  { label: 'name', value: (r) => r.employee?.name },
  { label: 'department', value: (r) => r.employee?.department },
  { label: 'days_attended', value: (r) => r.days_attended },
  { label: 'days_absent', value: (r) => r.days_absent },
  { label: 'overtime_hours', value: (r) => r.overtime_hours },
  { label: 'total_earnings', value: (r) => r.total_earnings },
  { label: 'net_pay', value: (r) => r.net_pay },
  { label: 'status', value: (r) => r.status },
];

export default function Payroll() {
  const [month, setMonth] = usePersistentState('payroll:month', currentMonth());
  const [payroll, setPayroll] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(new Set());

  const [search, setSearch] = usePersistentState('payroll:search', '');
  const [department, setDepartment] = usePersistentState('payroll:department', '');
  const [status, setStatus] = usePersistentState('payroll:status', '');
  const [sortBy, setSortBy] = usePersistentState('payroll:sortBy', 'name');

  const [confirmAction, setConfirmAction] = useState(null); // 'compute' | 'finalize'
  const [working, setWorking] = useState(false);

  // Each load gets a version; a slower, older response can't overwrite a newer month.
  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setError(null);
    try {
      const [payrollRes, employeesRes, summaryRes] = await Promise.allSettled([
        api.getPayroll(month),
        api.getEmployees(),
        api.getPayrollSummary(month),
      ]);
      if (version !== loadVersion.current) return;

      const emps = employeesRes.status === 'fulfilled' ? employeesRes.value.data || [] : [];
      setEmployees(emps);
      const empMap = Object.fromEntries(emps.map((e) => [e.id, e]));

      if (payrollRes.status === 'fulfilled') {
        setPayroll((payrollRes.value.data || []).map((p) => ({ ...p, employee: empMap[p.employee_id] })));
      } else {
        setPayroll([]);
        setError(`Couldn't load payroll: ${payrollRes.reason?.message || 'request failed'}`);
      }
      setSummary(summaryRes.status === 'fulfilled' ? summaryRes.value.summary || null : null);
    } catch (e) {
      if (version === loadVersion.current) setError(e.message);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    setLoading(true);
    setSelected(new Set());
    load();
  }, [load]);

  const departments = useMemo(
    () => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(),
    [employees]
  );

  const filteredSorted = useMemo(() => {
    let list = payroll.filter((r) => {
      if (search && !r.employee?.name?.toLowerCase().includes(search.toLowerCase())) return false;
      if (department && r.employee?.department !== department) return false;
      if (status && r.status !== status) return false;
      return true;
    });

    if (sortBy === 'name') list = [...list].sort((a, b) => (a.employee?.name || '').localeCompare(b.employee?.name || ''));
    else if (sortBy === 'net_pay') list = [...list].sort((a, b) => b.net_pay - a.net_pay);
    else if (sortBy === 'overtime') list = [...list].sort((a, b) => b.overtime_hours - a.overtime_hours);

    return list;
  }, [payroll, search, department, status, sortBy]);


  const toggleSelect = (id) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const toggleAll = (checked) =>
    setSelected(checked ? new Set(filteredSorted.map((r) => r.id)) : new Set());

  const handleCompute = async () => {
    setWorking(true);
    try {
      await api.computePayroll(month);
      setConfirmAction(null);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleFinalize = async () => {
    setWorking(true);
    try {
      await api.finalizePayroll(month);
      setConfirmAction(null);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleExportBank = async () => {
    try {
      const res = await api.exportPayroll(month);
      const rows = res.data || [];
      if (!rows.length) {
        setError('No finalized payroll records to export for this month');
        return;
      }
      const csv = toCSV(rows, [
        { label: 'enroll_number', value: (r) => r.enroll_number },
        { label: 'employee_name', value: (r) => r.employee_name },
        { label: 'account_number', value: (r) => r.account_number },
        { label: 'amount', value: (r) => r.amount },
        { label: 'reference', value: (r) => r.reference },
      ]);
      downloadCSV(`payroll-bank-export-${month}.csv`, csv);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleExportSelected = () => {
    const rows = filteredSorted.filter((r) => selected.has(r.id));
    downloadCSV(`payroll-selected-${month}.csv`, toCSV(rows, EXPORT_COLUMNS));
  };

  const draftCount = summary?.draft_count || 0;
  const overtimePay = payroll.reduce((sum, r) => sum + Number(r.overtime_amount || 0), 0);
  const overtimeHours = payroll.reduce((sum, r) => sum + Number(r.overtime_hours || 0), 0);

  return (
    <>
      <Topbar title="Payroll" subtitle={formatMonthLabel(month)} onRefresh={load} refreshing={loading} />

      <div className="flex-1 overflow-y-auto p-7">
        <div>
          <div className="flex items-center gap-2.5 mb-5 flex-wrap">
            <div className="flex items-center gap-1 rounded-control border border-[var(--color-hairline-strong)]">
              <IconButton icon={ChevronLeft} size={36} onClick={() => setMonth((m) => shiftMonth(m, -1))} />
              <span className="text-[13px] font-medium text-ink px-1 min-w-[110px] text-center">
                {formatMonthLabel(month)}
              </span>
              <IconButton icon={ChevronRight} size={36} onClick={() => setMonth((m) => shiftMonth(m, 1))} />
            </div>

            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" icon={Printer} onClick={() => window.open(`/print/slips?month=${month}`, '_blank')}>
                Print slips
              </Button>
              <Button variant="secondary" icon={Download} onClick={handleExportBank}>
                Export bank file
              </Button>
              <Button
                variant="secondary"
                icon={Lock}
                onClick={() => setConfirmAction('finalize')}
                disabled={!draftCount}
              >
                Finalize drafts
              </Button>
              <Button variant="primary" icon={Calculator} onClick={() => setConfirmAction('compute')}>
                Compute payroll
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4 px-4 py-3 rounded-control bg-mauve-soft text-[13px] text-mauve">{error}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            <StatCard
              label="Total net pay"
              value={loading ? '—' : summary ? formatCurrency(summary.total_net_pay) : '—'}
              sub={loading ? undefined : `${summary?.total_employees || 0} employees`}
            />
            <StatCard
              label="Total earnings"
              value={loading ? '—' : summary ? formatCurrency(summary.total_earnings) : '—'}
              sub="Base pay + overtime · no deductions"
            />
            <StatCard
              label="Overtime pay"
              value={loading ? '—' : formatCurrency(overtimePay)}
              sub={loading ? undefined : `${overtimeHours.toFixed(1)} h this month`}
            />
            <StatCard
              label="Status"
              value={loading ? '—' : `${summary?.finalized_count || 0}/${summary?.total_employees || 0}`}
              sub={loading ? undefined : `${summary?.draft_count || 0} draft · finalized`}
            />
          </div>


          <div className="flex items-center gap-2.5 mb-5 flex-wrap">
            <div className="flex items-center gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] w-56">
              <Search size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee…"
                className="bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none w-full"
              />
            </div>

            <Dropdown
              value={department}
              onChange={setDepartment}
              className="w-40"
              options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: d, label: d }))]}
            />

            <Dropdown
              value={status}
              onChange={setStatus}
              className="w-36"
              options={[
                { value: '', label: 'Any status' },
                { value: 'draft', label: 'Draft' },
                { value: 'finalized', label: 'Finalized' },
              ]}
            />

            <Dropdown value={sortBy} onChange={setSortBy} className="w-52" options={SORT_OPTIONS} />
          </div>

          {selected.size > 0 && (
            <div
              className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-control bg-sage-soft">
              <span className="text-[13px] font-medium text-sage">{selected.size} selected</span>
              <button
                onClick={handleExportSelected}
                className="text-[12.5px] font-medium text-ink hover:text-sage transition-colors flex items-center gap-1.5"
              >
                <Download size={13} strokeWidth={2} /> Export selected
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="ml-auto text-[12.5px] text-ink-muted hover:text-ink transition-colors"
              >
                Clear
              </button>
            </div>
          )}

          <PayrollTable
            rows={filteredSorted}
            loading={loading}
            selected={selected}
            onToggleSelect={toggleSelect}
            onToggleAll={toggleAll}
            onRefresh={load}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction === 'compute'}
        onClose={() => setConfirmAction(null)}
        title="Compute payroll?"
        message={`This recalculates payroll for every active employee for ${formatMonthLabel(
          month
        )} from current attendance and salary structures. It overwrites any existing records for this month, including finalized ones.`}
        confirmLabel="Compute"
        loading={working}
        onConfirm={handleCompute}
      />

      <ConfirmDialog
        open={confirmAction === 'finalize'}
        onClose={() => setConfirmAction(null)}
        title="Finalize all drafts?"
        message={`This locks all ${draftCount} draft payroll record${draftCount === 1 ? '' : 's'} for ${formatMonthLabel(
          month
        )}. Finalized records can be included in bank export and can't be recomputed from this screen.`}
        confirmLabel="Finalize"
        danger
        loading={working}
        onConfirm={handleFinalize}
      />
    </>
  );
}
