import { Menu, useContextMenu } from '../components/ui/Menu';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import { usePersistentState } from '../lib/usePersistentState';
import { Button, IconButton } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { Icon } from '../components/ui/Icon';
import { Tag } from '../components/ui/Tag';
import { Popover } from '../components/ui/Popover';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EditPayrollModal } from '../components/payroll/EditPayrollModal';
import { SalarySlip, SLIP_CSS } from '../components/payroll/SalarySlip';
import { usePageChrome, useMediaQuery } from '../components/layout/ShellContext';
import { api, CK } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { springBouncy, springSoft, rowDelay } from '../lib/motion';
import { currentMonth, formatCurrency, shiftMonth } from '../lib/format';
import { toCSV, downloadCSV } from '../lib/csv';

// Payroll — reading pane (Figma "Payroll", variant B): list on the left, the real slip on the right.

const SORTS = [
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'net_pay', label: 'Net pay (high–low)' },
  { value: 'overtime', label: 'Overtime (high–low)' },
];
const n = (v) => Number(v) || 0;
const isFinal = (r) => r.locked || r.status === 'finalized';
const longMonth = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const shortMonth = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

function slipState(r) {
  if (isFinal(r)) return { text: 'Finalised', cls: 'text-success', tone: 'success' };
  if (r.is_edited) return { text: 'Edited · Draft', cls: 'text-link', tone: 'info' };
  return { text: 'Draft', cls: 'text-warning', tone: 'warning' };
}

/** The A4 slip, scaled down to fit the pane width (never up). */
function SlipPreview({ row, company }) {
  const box = useRef(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 48) / 794));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="flex-1 min-h-0 overflow-auto bg-app px-6 py-6">
      <style>{SLIP_CSS}</style>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={row.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
          transition={springSoft}
          className="mx-auto"
          style={{ width: 794 * scale, height: 1123 * scale }}
        >
          <div className="origin-top-left shadow-[0_2px_12px_rgba(0,0,0,0.08)] rounded-[2px] overflow-hidden" style={{ transform: `scale(${scale})`, width: 794 }}>
            <SalarySlip slip={row} employee={row.employee} company={company} />
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default function Payroll() {
  const [params] = useSearchParams();
  const [month, setMonth] = useState(() => (/^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : currentMonth()));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = usePersistentState('payroll:department', '');
  const [sortBy, setSortBy] = usePersistentState('payroll:sortBy', 'name');
  const [selectedId, setSelectedId] = useState(() => params.get('slip'));
  const [paneOpen, setPaneOpen] = useState(false); // narrow windows: list ⇄ slip
  const [confirm, setConfirm] = useState(null); // month action, or { action, row } for one slip
  const slipMenu = useContextMenu();
  const [working, setWorking] = useState(false);
  const [editRow, setEditRow] = useState(null);
  const [filterPos, setFilterPos] = useState(null);
  const listRef = useRef(null);
  const wide = useMediaQuery('(min-width: 1100px)');

  const { data: rulesRes } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const company = rulesRes?.data?.company_name;

  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setError(null);
    try {
      const [payrollRes, employeesRes] = await Promise.allSettled([api.getPayroll(month), api.getEmployees()]);
      if (version !== loadVersion.current) return;
      const emps = employeesRes.status === 'fulfilled' ? employeesRes.value.data || [] : [];
      const byId = Object.fromEntries(emps.map((e) => [e.id, e]));
      if (payrollRes.status === 'fulfilled') {
        setRows((payrollRes.value.data || []).map((p) => ({ ...p, employee: byId[p.employee_id] })));
      } else {
        setRows([]);
        setError(`Couldn't load payroll: ${payrollRes.reason?.message || 'request failed'}`);
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [month]);

  const firstLoad = useRef(true);
  useEffect(() => {
    setLoading(true);
    if (!firstLoad.current) setSelectedId(null); // keep a slip opened from a link
    firstLoad.current = false;
    load();
  }, [load]);

  const departments = useMemo(() => [...new Set(rows.map((r) => r.employee?.department).filter(Boolean))].sort(), [rows]);
  const counts = useMemo(() => ({
    all: rows.length,
    draft: rows.filter((r) => !isFinal(r)).length,
    final: rows.filter(isFinal).length,
    edited: rows.filter((r) => r.is_edited).length,
  }), [rows]);

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (tab === 'draft' && isFinal(r)) return false;
      if (tab === 'final' && !isFinal(r)) return false;
      if (tab === 'edited' && !r.is_edited) return false;
      if (department && r.employee?.department !== department) return false;
      if (term && !`${r.employee?.name} ${r.employee?.enroll_number}`.toLowerCase().includes(term)) return false;
      return true;
    });
    const by = {
      name: (a, b) => (a.employee?.name || '').localeCompare(b.employee?.name || ''),
      net_pay: (a, b) => n(b.net_pay) - n(a.net_pay),
      overtime: (a, b) => n(b.overtime_hours) - n(a.overtime_hours),
    }[sortBy];
    return [...out].sort(by);
  }, [rows, tab, department, search, sortBy]);

  // Keep a slip selected (first in the list) while the list changes.
  const selected = list.find((r) => r.id === selectedId) || (wide ? list[0] : null) || null;
  const total = list.reduce((s, r) => s + n(r.net_pay), 0);

  const select = (id) => { setSelectedId(id); if (!wide) setPaneOpen(true); };
  const onListKey = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !list.length) return;
    e.preventDefault();
    const i = Math.max(0, list.findIndex((r) => r.id === selected?.id));
    const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    setSelectedId(next.id);
    listRef.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  // ── Actions ──
  const run = async (fn, ok) => {
    setWorking(true);
    try { const res = await fn(); toast.success(ok(res)); setConfirm(null); await load(); } catch (e) { toast.error(e.message); } finally { setWorking(false); }
  };
  const openSlipMenu = (event, row) => {
    slipMenu.openFor(event, [
      { label: 'View salary slip', icon: 'salary-slip', onClick: () => select(row.id) },
      { label: 'Print salary slip', icon: 'print', onClick: () => window.open('/print/slip/' + row.id, '_blank') },
      ...(!isFinal(row) ? [{ label: 'Edit payslip', icon: 'edit', disabled: working, onClick: () => setEditRow(row) }] : []),
      {
        label: isFinal(row) ? 'Unlock slip' : 'Finalise slip',
        icon: isFinal(row) ? 'unlock' : 'stamp',
        disabled: working,
        onClick: () => { select(row.id); setConfirm({ action: isFinal(row) ? 'unlock' : 'finalize-one', row }); },
      },
    ]);
  };

  const compute = () => run(() => api.computePayroll(month), (r) => r.message || 'Payroll computed');
  const finalizeAll = () => run(() => api.finalizePayroll(month), (r) => r.message || 'Drafts finalised');
  const finalizeOne = () => run(() => api.finalizeOne(confirm.row.id), () => `${confirm.row.employee?.name || 'Slip'} finalised`);
  const unlock = () => run(() => api.unlockPayroll(confirm.row.id), () => `${confirm.row.employee?.name || 'Slip'} unlocked — it can be edited again`);

  const exportBank = async () => {
    try {
      const res = await api.exportPayroll(month);
      const data = res.data || [];
      if (!data.length) { toast.error('No finalised slips to export for this month'); return; }
      downloadCSV(`payroll-bank-${month}.csv`, toCSV(data, [
        { label: 'enroll_number', value: (r) => r.enroll_number },
        { label: 'employee_name', value: (r) => r.employee_name },
        { label: 'account_number', value: (r) => r.account_number },
        { label: 'amount', value: (r) => r.amount },
        { label: 'reference', value: (r) => r.reference },
      ]));
    } catch (e) { toast.error(e.message); }
  };

  const exportExcel = async () => {
    const [{ default: ExcelJS }, { saveAs }] = await Promise.all([import('exceljs'), import('file-saver')]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Payroll ${month}`, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: 'ID', key: 'id', width: 8 }, { header: 'Employee', key: 'name', width: 26 }, { header: 'Department', key: 'dept', width: 18 },
      { header: 'Days', key: 'days', width: 7 }, { header: 'Attended', key: 'att', width: 9 }, { header: 'Half-days', key: 'half', width: 9 },
      { header: 'Absent', key: 'abs', width: 8 }, { header: 'Basic earned', key: 'base', width: 13 }, { header: 'OT hours', key: 'oth', width: 9 },
      { header: 'OT amount', key: 'ota', width: 11 }, { header: 'Extra lines', key: 'extra', width: 11 }, { header: 'Net pay', key: 'net', width: 12 },
      { header: 'Status', key: 'status', width: 14 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const r of list) {
      ws.addRow({
        id: r.employee?.enroll_number, name: r.employee?.name, dept: r.employee?.department, days: n(r.total_days), att: n(r.days_attended),
        half: n(r.days_half), abs: n(r.days_absent), base: n(r.base_salary_earned), oth: n(r.overtime_hours), ota: n(r.overtime_amount),
        extra: (r.extra_lines || []).reduce((s, l) => s + n(l.amount), 0), net: n(r.net_pay), status: slipState(r).text,
      });
    }
    ['base', 'ota', 'extra', 'net'].forEach((k) => { ws.getColumn(k).numFmt = '₹#,##,##0.00'; });
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `payroll-${month}.xlsx`);
  };

  const anchorOf = (e) => { const r = e?.currentTarget?.getBoundingClientRect?.(); return r ? { x: r.left, y: r.bottom + 4 } : { x: 300, y: 160 }; };
  const filtersOn = (department ? 1 : 0) + (sortBy !== 'name' ? 1 : 0);

  usePageChrome({
    status: `${shortMonth(month)} · ${rows.length} employees · ${counts.final} finalised`,
    busy: working || loading,
    groups: [
      { label: 'Payroll', items: [
        { label: 'Compute', icon: 'calculator', primary: true, onClick: () => setConfirm('compute'), title: `Calculate ${shortMonth(month)} from attendance` },
        { label: 'Finalise', icon: 'stamp', disabled: !counts.draft, onClick: () => setConfirm('finalize-all'), title: 'Lock every draft slip for this month' },
        { label: 'Edit row', icon: 'edit', size: 'small', disabled: !selected || isFinal(selected), onClick: () => setEditRow(selected) },
        { label: 'Unlock', icon: 'unlock', size: 'small', disabled: !selected || !isFinal(selected), onClick: () => setConfirm({ action: 'unlock', row: selected }) },
      ] },
      { label: 'Export', items: [
        { label: 'Bank file', icon: 'bank', size: 'small', onClick: exportBank, title: 'CSV of finalised slips for the bank' },
        { label: 'Salary slips', icon: 'salary-slip', size: 'small', onClick: () => window.open(`/print/slips?month=${month}`, '_blank'), title: 'Print every slip for this month' },
        { label: 'Excel', icon: 'sheet', size: 'small', onClick: exportExcel, disabled: !list.length },
        { label: filtersOn ? `Filter (${filtersOn})` : 'Filter', icon: 'filter', size: 'small', active: filtersOn > 0, onClick: (e) => setFilterPos(anchorOf(e)) },
      ] },
    ],
  });

  const tabs = [['all', 'All', counts.all], ['draft', 'Draft', counts.draft], ['final', 'Finalised', counts.final], ['edited', 'Changed', counts.edited]];
  const showList = wide || !paneOpen;
  const showPane = wide || paneOpen;

  return (
    <div className="flex-1 flex min-h-0">
      {/* ── List ── */}
      {showList && (
        <div className={`flex flex-col min-h-0 border-r border-border ${wide ? 'w-[440px] shrink-0' : 'flex-1'}`}>
          <div className="px-4 pt-3 pb-2 border-b border-border flex flex-col gap-2">
            <div className="flex items-center gap-1">
              <IconButton icon="chevron-left" onClick={() => setMonth((m) => shiftMonth(m, -1))} title="Previous month" />
              <span key={month} className="animate-rise text-title-lg font-semibold px-1">{longMonth(month)}</span>
              <IconButton icon="chevron-right" onClick={() => setMonth((m) => shiftMonth(m, 1))} title="Next month" />
              <span className="ml-auto text-body text-text-secondary">Net <span className="font-semibold text-text tabular-nums">{formatCurrency(total)}</span></span>
            </div>
            <div role="tablist" className="flex items-center gap-1">
              {tabs.map(([id, label, c]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`relative h-6 px-2 rounded-control text-body font-medium tabular-nums ${tab === id ? 'text-link' : 'text-text-secondary hover:bg-hover'}`}>
                  {tab === id && <motion.span layoutId="payroll-tab" transition={springBouncy} className="absolute inset-0 rounded-control bg-selected" />}
                  <span className="relative">{label} {c}</span>
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 h-7 px-2 rounded-control bg-input focus-within:ring-1 focus-within:ring-brand">
              <Icon name="search" size={16} className="text-text-secondary" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find employee"
                className="flex-1 min-w-0 bg-transparent outline-none text-body placeholder:text-text-tertiary" />
              {search && <button type="button" onClick={() => setSearch('')} title="Clear"><Icon name="close" size={16} className="text-text-secondary" /></button>}
            </label>
          </div>

          {error && <div className="m-3 px-3 py-2 rounded-control bg-danger-bg text-danger text-body">{error}</div>}

          <div ref={listRef} tabIndex={0} onKeyDown={onListKey} aria-label="Payroll list — use up and down arrows"
            className="flex-1 min-h-0 overflow-y-auto outline-none">
            {loading && !rows.length && Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="px-4 py-3 border-b border-border"><div className="h-9 rounded bg-hover animate-pulse" /></div>
            ))}
            {!loading && !rows.length && (
              <div className="px-6 py-14 text-center flex flex-col items-center gap-3">
                <Icon name="calculator" size={24} />
                <div className="text-title font-semibold">No payroll for {longMonth(month)} yet</div>
                <div className="text-body text-text-secondary">Compute it from attendance — draft slips can still be edited afterwards.</div>
                <Button variant="primary" icon="calculator" onClick={() => setConfirm('compute')}>Compute payroll</Button>
              </div>
            )}
            {!loading && rows.length > 0 && !list.length && <div className="px-6 py-14 text-center text-body text-text-tertiary">No slips match</div>}
            {list.map((r, i) => {
              const st = slipState(r);
              const active = selected?.id === r.id;
              const bits = [r.employee?.department, `${n(r.days_attended)} P`, n(r.days_absent) ? `${n(r.days_absent)} A` : null, n(r.overtime_hours) ? `${n(r.overtime_hours)} h OT` : null].filter(Boolean);
              return (
                <button key={`${tab}-${r.id}`} type="button" data-id={r.id} onClick={() => select(r.id)} onContextMenu={(event) => openSlipMenu(event, r)} style={rowDelay(i)}
                  className={`animate-rise relative w-full flex items-start gap-3 px-4 py-2.5 text-left border-b border-border ${active ? 'bg-selected' : 'hover:bg-subtle'}`}>
                  {active && <motion.span layoutId="payroll-active" transition={springBouncy} className="absolute left-0 inset-y-0 w-[3px] bg-brand" />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-body font-semibold truncate">{r.employee?.name || 'Unknown employee'}</span>
                    <span className="block text-caption text-text-tertiary truncate">{bits.join(' · ')}</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-body font-semibold tabular-nums">{formatCurrency(r.net_pay)}</span>
                    <span className={`block text-caption ${st.cls}`}>{st.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Reading pane ── */}
      {showPane && (
        <div className="flex-1 min-w-0 flex flex-col">
          {selected ? (
            <>
              <div className="flex items-center gap-2 px-4 sm:px-5 h-[52px] border-b border-border shrink-0">
                {!wide && <IconButton icon="back" onClick={() => setPaneOpen(false)} title="Back to the list" />}
                <span className="text-title-lg font-semibold">Salary slip</span>
                <Tag tone={slipState(selected).tone}>{slipState(selected).text}</Tag>
                <span className="hidden md:inline text-body text-text-secondary truncate">{selected.employee?.name}</span>
                <div className="ml-auto flex items-center gap-2">
                  {!isFinal(selected) && <Button variant="ghost" icon="edit" onClick={() => setEditRow(selected)}>Edit</Button>}
                  <Button variant="secondary" icon="print" onClick={() => window.open(`/print/slip/${selected.id}`, '_blank')}>Print</Button>
                  {isFinal(selected)
                    ? <Button variant="secondary" icon="unlock" onClick={() => setConfirm({ action: 'unlock', row: selected })}>Unlock</Button>
                    : <Button variant="primary" icon="stamp" onClick={() => setConfirm({ action: 'finalize-one', row: selected })}>Finalise</Button>}
                </div>
              </div>
              <SlipPreview row={selected} company={company} />
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center bg-app text-body text-text-tertiary">
              {loading ? 'Loading…' : 'Select a slip to preview it'}
            </div>
          )}
        </div>
      )}

      <Popover open={Boolean(filterPos)} onClose={() => setFilterPos(null)} position={filterPos} width={240}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-title font-semibold">Filter & sort</span>
            {filtersOn > 0 && <button type="button" className="text-body text-link" onClick={() => { setDepartment(''); setSortBy('name'); }}>Reset</button>}
          </div>
          <label className="flex flex-col gap-1 text-body text-text-secondary">Department
            <Dropdown value={department} onChange={setDepartment} className="w-full" options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: d, label: d }))]} />
          </label>
          <label className="flex flex-col gap-1 text-body text-text-secondary">Sort by
            <Dropdown value={sortBy} onChange={setSortBy} className="w-full" options={SORTS} />
          </label>
        </div>
      </Popover>

      <EditPayrollModal open={Boolean(editRow)} onClose={() => setEditRow(null)} row={editRow} onSaved={load} />

      <Menu {...slipMenu.menuProps} />
      <ConfirmDialog open={confirm === 'compute'} onClose={() => setConfirm(null)} title={`Compute ${shortMonth(month)} payroll?`}
        message="Recalculate draft slips using current salaries and attendance. This replaces manual changes to calculated fields and notes. Extra pay lines and finalised slips are kept."
        confirmLabel="Compute" loading={working} onConfirm={compute} />
      <ConfirmDialog open={confirm === 'finalize-all'} onClose={() => setConfirm(null)} title={`Finalise ${counts.draft} draft slip${counts.draft === 1 ? '' : 's'}?`}
        message={`Every draft slip for ${longMonth(month)} is locked. Locked slips go into the bank file and are never recalculated. You can unlock one later if needed.`}
        confirmLabel="Finalise all" loading={working} onConfirm={finalizeAll} />
      <ConfirmDialog open={confirm?.action === 'finalize-one'} onClose={() => setConfirm(null)} title={`Finalise ${confirm?.row?.employee?.name || 'this slip'}?`}
        message={`Net pay ${formatCurrency(selected?.net_pay)}. The slip is locked and goes into the bank file.`}
        confirmLabel="Finalise" loading={working} onConfirm={finalizeOne} />
      <ConfirmDialog open={confirm?.action === 'unlock'} onClose={() => setConfirm(null)} title={`Unlock ${confirm?.row?.employee?.name || 'this slip'}?`}
        message="It goes back to draft so it can be edited or recalculated. Finalise it again when it’s right."
        confirmLabel="Unlock" loading={working} onConfirm={unlock} />
    </div>
  );
}
