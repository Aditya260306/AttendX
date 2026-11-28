import { Menu, useContextMenu } from '../components/ui/Menu';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Input } from '../components/ui/Input';
import { Dropdown } from '../components/ui/Dropdown';
import BackupUploadModal from '../components/devices/BackupUploadModal';
import { SyncAttendanceModal } from '../components/attendance/SyncAttendanceModal';
import { usePageChrome } from '../components/layout/ShellContext';
import { useDeviceHealth, usePayrollState } from '../components/layout/useShellData';
import { signOut, useAuth } from '../auth/AuthProvider';
import { api, CK } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { springBouncy, rowDelay } from '../lib/motion';
import { exportRegisterExcel } from '../lib/registerExport';
import { currentMonth, todayISO } from '../lib/format';
import { downloadCSV, toCSV } from '../lib/csv';

// File backstage (Figma "File (backstage)") — Office-style full page behind the File tab.

const SECTIONS = [
  ['info', 'Info', 'info'],
  ['export', 'Export', 'export'],
  ['print', 'Print', 'print'],
  ['backup', 'Backup & restore', 'database'],
  ['settings', 'Settings', 'settings'],
  ['about', 'About', 'help'],
];
export const APP_VERSION = '1.0.0';
const longMonth = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function ActionCard({ icon, title, text, action, actionIcon, onClick, busy, index, children }) {
  const actionMenu = useContextMenu();
  return (
    <section
      onContextMenu={(event) => actionMenu.openFor(event, [{ label: action, icon: actionIcon, onClick, disabled: busy }])}
      style={rowDelay(index, 50)} className="lift animate-rise rounded-card border border-border bg-surface p-5 flex flex-col items-start gap-2">
      <span className="size-10 rounded-control bg-brand-subtle flex items-center justify-center"><Icon name={icon} size={20} /></span>
      <h3 className="text-title-lg font-semibold mt-1">{title}</h3>
      <p className="text-body text-text-secondary">{text}</p>
      {children}
      <Button className="mt-1" icon={actionIcon} onClick={onClick} disabled={busy}>{busy ? 'Working…' : action}</Button>
      <Menu {...actionMenu.menuProps} />
    </section>
  );
}

function MonthField({ month, setMonth }) {
  return (
    <label className="flex items-center gap-2 text-body text-text-secondary">
      Month
      <Input type="month" value={month} max={currentMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" />
    </label>
  );
}

function ExportSection() {
  const [month, setMonth] = useState(currentMonth());
  const [from, setFrom] = useState(`${currentMonth()}-01`);
  const [to, setTo] = useState(todayISO());
  const [busy, setBusy] = useState(null);
  const run = (key, fn) => async () => {
    setBusy(key);
    try { await fn(); } catch (e) { toast.error(e.message); } finally { setBusy(null); }
  };

  const bankFile = async () => {
    const rows = (await api.exportPayroll(month)).data || [];
    if (!rows.length) { toast.error(`No finalised slips for ${longMonth(month)} — finalise payroll first`); return; }
    downloadCSV(`payroll-bank-${month}.csv`, toCSV(rows, [
      { label: 'enroll_number', value: (r) => r.enroll_number }, { label: 'employee_name', value: (r) => r.employee_name },
      { label: 'account_number', value: (r) => r.account_number }, { label: 'amount', value: (r) => r.amount }, { label: 'reference', value: (r) => r.reference },
    ]));
  };
  const employeeList = async () => {
    const rows = (await api.getEmployees()).data || [];
    downloadCSV(`employees-${todayISO()}.csv`, toCSV(rows.filter((e) => !e.is_deleted), [
      { label: 'enroll_number', value: (e) => e.enroll_number }, { label: 'name', value: (e) => e.name }, { label: 'department', value: (e) => e.department },
      { label: 'designation', value: (e) => e.designation }, { label: 'phone', value: (e) => e.phone }, { label: 'email', value: (e) => e.email },
      { label: 'joining_date', value: (e) => e.joining_date }, { label: 'base_salary', value: (e) => e.base_salary }, { label: 'status', value: (e) => (e.is_active === false ? 'inactive' : 'active') },
    ]));
  };
  const punchLog = async () => {
    const [punches, devs, emps] = await Promise.all([api.getPunches({ from, to }), api.getDevices(), api.getEmployees()]);
    const devName = Object.fromEntries((devs.data || []).map((d) => [d.id, d.name]));
    const empName = Object.fromEntries((emps.data || []).map((e) => [String(e.enroll_number), e.name]));
    const rows = punches.data || [];
    if (!rows.length) { toast.error('No punches in that range'); return; }
    downloadCSV(`punches-${from}-to-${to}.csv`, toCSV(rows, [
      { label: 'enroll_number', value: (p) => p.enroll_number }, { label: 'name', value: (p) => empName[String(p.enroll_number)] || '' },
      { label: 'punch_time', value: (p) => String(p.punch_time).replace('T', ' ').slice(0, 19) }, { label: 'device', value: (p) => devName[p.device_id] || '' },
      { label: 'source', value: (p) => p.source || '' },
    ]));
    toast.success(`${rows.length} punches exported`);
  };
  const overtime = async () => {
    const [ot, emps] = await Promise.all([api.getOvertimeTrends(month), api.getEmployees()]);
    const byId = Object.fromEntries((emps.data || []).map((e) => [e.id, e]));
    const rows = (ot.details || []).filter((d) => Number(d.overtime_hours) > 0);
    if (!rows.length) { toast.error(`No overtime in ${longMonth(month)} (or payroll not computed yet)`); return; }
    downloadCSV(`overtime-${month}.csv`, toCSV(rows, [
      { label: 'enroll_number', value: (d) => byId[d.employee_id]?.enroll_number }, { label: 'name', value: (d) => byId[d.employee_id]?.name },
      { label: 'department', value: (d) => byId[d.employee_id]?.department }, { label: 'overtime_hours', value: (d) => d.overtime_hours }, { label: 'overtime_amount', value: (d) => d.overtime_amount },
    ]));
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-4 mb-4"><MonthField month={month} setMonth={setMonth} /></div>
      <div className="grid grid-cols-1 @2xl:grid-cols-2 @5xl:grid-cols-3 gap-4 max-w-[1080px]">
        <ActionCard index={0} icon="calendar-check" title="Attendance register" text={`P / L / H / A for every employee, ${longMonth(month)}, with totals and in-out times. Excel.`}
          action="Export Excel" actionIcon="sheet" busy={busy === 'reg'} onClick={run('reg', () => exportRegisterExcel(month))} />
        <ActionCard index={1} icon="bank" title="Bank transfer file" text="Account numbers and net pay for finalised payroll. CSV for bank upload."
          action="Export bank file" actionIcon="bank" busy={busy === 'bank'} onClick={run('bank', bankFile)} />
        <ActionCard index={2} icon="salary-slip" title="Salary slips" text="All slips for the month, one per page — use “Save as PDF” in the print window."
          action="Export PDF" actionIcon="print" onClick={() => window.open(`/print/slips?month=${month}`, '_blank')} />
        <ActionCard index={3} icon="customers" title="Employee list" text="Names, IDs, departments, contact details and salaries. CSV."
          action="Export CSV" actionIcon="file-csv" busy={busy === 'emp'} onClick={run('emp', employeeList)} />
        <ActionCard index={4} icon="fingerprint" title="Raw punch log" text="Every punch from every device for a date range (up to 62 days). CSV."
          action="Export CSV" actionIcon="file-csv" busy={busy === 'punch'} onClick={run('punch', punchLog)}>
          <div className="flex items-center gap-2 text-body text-text-secondary">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-36" />
            to
            <Input type="date" value={to} min={from} max={todayISO()} onChange={(e) => setTo(e.target.value)} className="w-36" />
          </div>
        </ActionCard>
        <ActionCard index={5} icon="overtime" title="Overtime report" text={`Overtime hours and amounts by employee for ${longMonth(month)}. CSV.`}
          action="Export CSV" actionIcon="file-csv" busy={busy === 'ot'} onClick={run('ot', overtime)} />
      </div>
    </>
  );
}

function PrintSection() {
  const [month, setMonth] = useState(currentMonth());
  const [department, setDepartment] = useState('');
  const { data: empRaw } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  const departments = [...new Set((empRaw?.data || []).map((e) => e.department).filter(Boolean))].sort();
  return (
    <>
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <MonthField month={month} setMonth={setMonth} />
        <Dropdown value={department} onChange={setDepartment} width={200} options={[{ value: '', label: 'Department: All' }, ...departments.map((d) => ({ value: d, label: d }))]} />
      </div>
      <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-4 max-w-[720px]">
        <ActionCard index={0} icon="salary-slip" title="Salary slips" text={`Every slip for ${longMonth(month)} on A4, one per page.`}
          action="Print slips" actionIcon="print" onClick={() => window.open(`/print/slips?month=${month}`, '_blank')} />
        <ActionCard index={1} icon="sheet" title="Attendance register" text={`${longMonth(month)} on A4 landscape${department ? ` · ${department}` : ''}, with a “checked by” line.`}
          action="Print register" actionIcon="print" onClick={() => window.open(`/print/register?month=${month}${department ? `&department=${encodeURIComponent(department)}` : ''}`, '_blank')} />
      </div>
    </>
  );
}

function BackupSection({ onUpload, onDownload }) {
  return (
    <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-4 max-w-[720px]">
      <ActionCard index={0} icon="upload" title="Upload device backup" text="Import punches from a USB backup file taken off a device (.dat / attlog). Duplicates are skipped."
        action="Upload backup" actionIcon="upload" onClick={onUpload} />
      <ActionCard index={1} icon="database" title="Download device log" text="Pull the raw punch log straight off a device over the network, as a file."
        action="Download log" actionIcon="export" onClick={onDownload} />
      <div className="@2xl:col-span-2 flex gap-2 px-4 py-3 rounded-card bg-input text-body text-text-secondary">
        <Icon name="info" size={16} />
        Your data lives in the Supabase database, which keeps its own daily backups. Punches also stay on the devices until their log is cleared.
      </div>
    </div>
  );
}

function InfoSection() {
  const { session } = useAuth();
  const { data: rulesRes } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const { online, total, lastSeen } = useDeviceHealth();
  const payroll = usePayrollState();
  const rows = [
    ['building', 'Company', rulesRes?.data?.company_name || '—'],
    ['account', 'Signed in as', session?.user?.email || 'Local test session'],
    ['device', 'Devices', `${online} of ${total} online${lastSeen ? ` · last sync ${new Date(lastSeen).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}`],
    ['rupee', `${longMonth(payroll.month)} payroll`, payroll.label ? `${payroll.label}${payroll.drafts ? ` · ${payroll.drafts} drafts` : ''}` : '—'],
    ['database', 'Server', window.desktop?.config?.apiUrl || import.meta.env.VITE_API_URL || 'http://localhost:1300'],
    ['info', 'Version', `BSIPL Attendance ${APP_VERSION}${window.desktop?.isDesktop ? ' · Windows app' : ' · browser'}`],
  ];
  return (
    <div className="max-w-[640px] flex flex-col gap-4">
      <section className="animate-rise rounded-card border border-border bg-surface">
        {rows.map(([icon, k, v]) => (
          <div key={k} className="flex items-center gap-3 px-4 py-3 border-b border-border last:border-b-0">
            <Icon name={icon} size={16} className="text-text-secondary" />
            <span className="text-body text-text-secondary">{k}</span>
            <span className="ml-auto text-body font-medium text-right truncate">{v}</span>
          </div>
        ))}
      </section>
      {session && <Button className="self-start" icon="power" onClick={() => signOut()}>Sign out</Button>}
    </div>
  );
}

function AboutSection() {
  const keys = [
    ['Ctrl K', 'Search employees, devices and pages'], ['Ctrl F1', 'Collapse or show the ribbon'],
    ['↑ ↓ ← →', 'Move around the attendance grid'], ['P · H · A', 'Mark the selected days present, half-day or absent'],
    ['Space · Enter', 'Open the day / edit its punches'], ['Esc', 'Close a popup or clear the selection'],
  ];
  return (
    <div className="max-w-[640px] flex flex-col gap-4">
      <section className="animate-rise rounded-card border border-border bg-surface p-5 flex items-center gap-4">
        <img src="/bsipl-logo.png" alt="Building Solutions" className="h-12 w-auto" />
        <div>
          <div className="text-title-lg font-semibold">BSIPL Attendance {APP_VERSION}</div>
          <div className="text-body text-text-secondary">Attendance and payroll for Building Solutions India Pvt. Ltd. — fingerprint devices, salary slips, no PF or tax deductions.</div>
        </div>
      </section>
      <section className="animate-rise rounded-card border border-border bg-surface" style={rowDelay(1, 60)}>
        <h3 className="px-4 py-3 border-b border-border text-title font-semibold flex items-center gap-2"><Icon name="keyboard" size={16} />Keyboard shortcuts</h3>
        {keys.map(([k, v]) => (
          <div key={k} className="flex items-center gap-3 px-4 py-2 border-b border-border last:border-b-0 text-body">
            <kbd className="min-w-[88px] text-caption font-semibold text-text-secondary">{k}</kbd>{v}
          </div>
        ))}
      </section>
    </div>
  );
}

export default function Backstage() {
  const navigate = useNavigate();
  const { section = 'export' } = useParams();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const { devices } = useDeviceHealth();
  const current = SECTIONS.find(([id]) => id === section) || SECTIONS[1];

  usePageChrome({ status: current[1] });

  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'));
  const go = (id) => (id === 'settings' ? navigate('/settings') : navigate(`/file/${id}`, { replace: true }));
  const titles = { info: 'Info', export: 'Export', print: 'Print', backup: 'Backup & restore', about: 'About' };
  const subs = {
    info: 'This computer, this company and this month at a glance.',
    export: 'Download data for accounts, banks or records.',
    print: 'Printable A4 pages — save as PDF from the print window.',
    backup: 'Bring punches in from a device, or take its log out.',
    about: 'Version and keyboard shortcuts.',
  };

  return (
    <div className="flex-1 flex min-h-0">
      <nav aria-label="File" className="w-[240px] shrink-0 bg-app border-r border-border py-4 px-3 flex flex-col gap-1">
        <button type="button" onClick={back} className="flex items-center gap-2.5 h-9 px-2.5 rounded-control text-body font-medium hover:bg-hover mb-3">
          <Icon name="chevron-left" size={20} className="rounded-full border border-text" />Back
        </button>
        {SECTIONS.map(([id, label, icon]) => (
          <button key={id} type="button" onClick={() => go(id)}
            className={`relative flex items-center gap-2.5 h-8 px-2.5 rounded-control text-body font-medium text-left ${section === id ? '' : 'hover:bg-hover'}`}>
            {section === id && <motion.span layoutId="backstage-active" transition={springBouncy} className="absolute inset-0 rounded-control bg-selected" />}
            <Icon name={icon} size={20} className="relative" /><span className="relative">{label}</span>
          </button>
        ))}
      </nav>
      <div className="flex-1 min-w-0 overflow-y-auto @container">
        <motion.div key={section} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={springBouncy} className="px-6 sm:px-10 py-8">
          <h1 className="text-display-lg font-semibold tracking-[-0.5px]">{titles[section] || 'Export'}</h1>
          <p className="text-body text-text-secondary mt-2 mb-6">{subs[section] || subs.export}</p>
          {section === 'info' && <InfoSection />}
          {(section === 'export' || !titles[section]) && <ExportSection />}
          {section === 'print' && <PrintSection />}
          {section === 'backup' && <BackupSection onUpload={() => setUploadOpen(true)} onDownload={() => setDownloadOpen(true)} />}
          {section === 'about' && <AboutSection />}
        </motion.div>
      </div>
      <BackupUploadModal isOpen={uploadOpen} onClose={() => setUploadOpen(false)} devices={devices} />
      {downloadOpen && <SyncAttendanceModal isOpen onClose={() => setDownloadOpen(false)} devices={devices} initialMode="download" />}
    </div>
  );
}
