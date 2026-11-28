import { Menu, useContextMenu } from '../components/ui/Menu';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import { springBouncy, springSoft, rowDelay } from '../lib/motion';
import { Icon } from '../components/ui/Icon';
import { Tag } from '../components/ui/Tag';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { SyncAttendanceModal } from '../components/attendance/SyncAttendanceModal';
import { EditAttendanceModal } from '../components/attendance/EditAttendanceModal';
import { ManualPunchModal } from '../components/attendance/ManualPunchModal';
import { EmployeeFormModal } from '../components/employees/EmployeeFormModal';
import { usePageChrome, useShell, useMediaQuery } from '../components/layout/ShellContext';
import { ONLINE } from '../components/layout/useShellData';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { currentMonth, relativeTime, todayISO } from '../lib/format';
import { normaliseStatus } from '../lib/attendanceStatus';
import { downloadCSV, toCSV } from '../lib/csv';

// Home — "Office start": today's numbers, today's list, and what needs attention.

const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : null);
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const shortMonth = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** What a row shows today: a tag and whether it counts as in / late / absent. */
function todayState(rec, dayOff) {
  const s = normaliseStatus(rec?.status);
  if (rec?.in_time || s === 'present' || s === 'half-day') {
    if (s === 'half-day') return { key: 'half', label: 'Half-day', tone: 'neutral', isIn: true };
    if (rec?.is_late) return { key: 'late', label: rec.late_by_mins ? `Late · ${rec.late_by_mins}m` : 'Late', tone: 'warning', isIn: true, late: true };
    if (!rec?.out_time) return { key: 'working', label: 'Working', tone: 'info', isIn: true };
    return { key: 'present', label: 'Present', tone: 'success', isIn: true };
  }
  if (s === 'leave') return { key: 'leave', label: 'Leave', tone: 'brand' };
  if (s === 'holiday') return { key: 'off', label: 'Holiday', tone: 'neutral' };
  if (s === 'weekend' || (dayOff && !rec)) return { key: 'off', label: 'Weekly off', tone: 'neutral' };
  return { key: 'absent', label: 'Absent', tone: 'danger', absent: true };
}

function Kpi({ label, value, sub, tone = 'text-text', active, onClick, index = 0 }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={rowDelay(index, 50)}
      className={`lift animate-rise flex flex-col items-start gap-1 min-w-0 px-3.5 py-3 rounded-card border bg-surface text-left
        ${active ? 'border-brand ring-1 ring-brand' : 'border-border hover:border-border-strong'}`}
    >
      <span className="text-body text-text-secondary">{label}</span>
      <span key={value} className={`animate-pop inline-block text-display-lg font-semibold tabular-nums tracking-[-1px] ${tone}`}>{value}</span>
      <span className="text-caption text-text-tertiary truncate max-w-full">{sub}</span>
    </button>
  );
}

function AttentionPanel({ items, devices, updatedAt, onClose, overlay }) {
  return (
    <motion.aside
      initial={{ x: overlay ? 320 : 24, opacity: overlay ? 1 : 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: overlay ? 320 : 24, opacity: overlay ? 1 : 0, transition: { duration: 0.18 } }}
      transition={springSoft}
      className={`flex flex-col bg-surface overflow-y-auto
        ${overlay ? 'absolute inset-y-0 right-0 z-30 w-[300px] max-w-[90%] border-l border-border shadow-[-8px_0_24px_rgba(0,0,0,0.08)]' : 'w-[288px] shrink-0 border-l border-border'}`}
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-3 border-b border-border">
        <div>
          <div className="text-title font-semibold">Needs attention</div>
          <div className="text-caption text-text-tertiary">{items.length} item{items.length === 1 ? '' : 's'}{updatedAt ? ` · updated ${updatedAt}` : ''}</div>
        </div>
        <button type="button" onClick={onClose} title="Hide panel" className="p-1 -m-1 rounded-control hover:bg-hover"><Icon name="close" size={16} /></button>
      </div>

      {!items.length && (
        <div className="px-4 py-6 flex items-center gap-2 text-body text-text-secondary border-b border-border">
          <Icon name="success" size={20} /> All clear — nothing needs you right now.
        </div>
      )}
      {items.map((it, i) => (
        <button key={it.key} type="button" onClick={it.onClick} style={rowDelay(i, 60)}
          className="animate-rise flex items-start gap-2.5 px-4 py-3 text-left border-b border-border hover:bg-subtle">
          <Icon name={it.icon} size={20} className={it.tone} />
          <span className="flex-1 min-w-0">
            <span className="block text-body font-semibold">{it.title}</span>
            <span className="block text-caption text-text-secondary">{it.detail}</span>
          </span>
          <span className="text-caption text-text-tertiary tabular-nums">{it.count}</span>
        </button>
      ))}

      {devices.length > 0 && (
        <div className="px-4 pt-5 pb-3">
          <div className="text-caption font-semibold tracking-[0.06em] uppercase text-text-tertiary mb-2">Devices</div>
          {devices.map((d) => {
            const online = ONLINE.has(d.health_status);
            return (
              <div key={d.id} className="flex items-center gap-2.5 py-2">
                <Icon name="device" size={20} />
                <span className="flex-1 min-w-0">
                  <span className="block text-body font-medium truncate">{d.name}</span>
                  <span className="block text-caption text-text-tertiary truncate">{[d.ip_address, relativeTime(d.last_seen)].filter(Boolean).join(' · ')}</span>
                </span>
                <Tag tone={online ? 'success' : 'danger'}>{online ? 'Online' : 'Offline'}</Tag>
              </div>
            );
          })}
        </div>
      )}
    </motion.aside>
  );
}

export default function Dashboard() {
  const attendanceMenu = useContextMenu();
  const navigate = useNavigate();
  const shell = useShell();
  const wide = useMediaQuery('(min-width: 1280px)');
  const month = currentMonth();
  const today = todayISO();
  const { data: dash, loading, error, refetch } = useQuery(CK.dashboard(today, month), () => api.getDashboard(today, month), { ttl: 60_000 });

  const [filter, setFilter] = useState('all');
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [punchOpen, setPunchOpen] = useState(false);
  const [computeOpen, setComputeOpen] = useState(false);
  const [computing, setComputing] = useState(false);
  const [editing, setEditing] = useState(null); // { employee, date, record }

  const rules = dash?.rules?.data ?? {};
  const devices = dash?.deviceHealth?.data ?? [];
  const payroll = dash?.payrollSummary?.summary ?? null;
  const monthSummary = useMemo(() => dash?.monthSummary?.summary ?? {}, [dash]);

  const view = useMemo(() => {
    const employees = (dash?.activeEmployees?.data ?? [])
      .filter((e) => e.track_attendance !== false && (!e.joining_date || String(e.joining_date).slice(0, 10) <= today))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const byEnroll = (rows) => Object.fromEntries((rows ?? []).map((r) => [r.enroll_number, r]));
    const todayRecs = byEnroll(dash?.today?.data);
    const yRecs = byEnroll(dash?.yesterday?.data);
    const weekend = (rules.weekend_days || ['Sunday']).map(String);
    const dayOff = weekend.includes(DAY_NAMES[new Date(`${today}T00:00:00`).getDay()]);

    const rows = employees.map((e) => {
      const rec = todayRecs[e.enroll_number];
      return { employee: e, rec, date: today, state: todayState(rec, dayOff) };
    });
    const missing = employees
      .map((e) => ({ employee: e, rec: yRecs[e.enroll_number] }))
      .filter(({ rec }) => rec?.in_time && !rec?.out_time)
      .map(({ employee, rec }) => ({ employee, rec, date: String(rec.work_date).slice(0, 10), state: { key: 'missing', label: 'No out-punch', tone: 'warning' } }));
    const oftenLate = employees.filter((e) => (monthSummary[e.enroll_number]?.late || 0) >= 5);
    return {
      employees, rows, missing, oftenLate, dayOff,
      present: rows.filter((r) => r.state.isIn).length,
      late: rows.filter((r) => r.state.late).length,
      absent: rows.filter((r) => r.state.absent).length,
    };
  }, [dash, rules.weekend_days, monthSummary, today]);

  const shown = filter === 'late' ? view.rows.filter((r) => r.state.late)
    : filter === 'absent' ? view.rows.filter((r) => r.state.absent)
      : filter === 'missing' ? view.missing
        : view.rows;

  const lateRule = 'based on each device’s late cutoff';

  // ── Needs attention ──
  const offline = devices.filter((d) => d.is_active !== false && !ONLINE.has(d.health_status));
  const attention = [
    view.missing.length && {
      key: 'missing', icon: 'punch-out', tone: 'text-warning', count: view.missing.length,
      title: 'Missing out-punch', detail: `${view.missing.length} employee${view.missing.length === 1 ? '' : 's'} didn't punch out yesterday`,
      onClick: () => { setFilter('missing'); setOverlayOpen(false); },
    },
    ...offline.map((d) => ({
      key: `dev-${d.id}`, icon: 'offline', tone: 'text-danger', count: '!',
      title: `${d.name} device ${d.last_seen ? 'lagging' : 'never connected'}`, detail: d.last_seen ? `Last synced ${relativeTime(d.last_seen)}` : 'No sync yet',
      onClick: () => navigate('/devices'),
    })),
    view.oftenLate.length && {
      key: 'late', icon: 'late', tone: 'text-warning', count: view.oftenLate.length,
      title: 'Frequently late', detail: `${view.oftenLate.length} employee${view.oftenLate.length === 1 ? '' : 's'} late 5+ days this month`,
      onClick: () => navigate('/attendance'),
    },
    payroll && (!payroll.total_employees || payroll.draft_count) && {
      key: 'payroll', icon: 'salary-slip', tone: '', count: payroll.draft_count || '',
      title: payroll.total_employees ? 'Payroll not finalised' : 'Payroll not computed',
      detail: payroll.total_employees ? `${shortMonth(month)} · ${payroll.draft_count} draft${payroll.draft_count === 1 ? '' : 's'}` : `${shortMonth(month)} · compute it from the ribbon`,
      onClick: () => navigate('/payroll'),
    },
  ].filter(Boolean);

  const retryDevice = async (d) => {
    try {
      await api.queueCommand(d.id, { command_type: 'sync_attendance', priority: 8 });
      toast.success(`Asked the office agent to reach ${d.name} again`);
    } catch (e) { toast.error(e.message); }
  };

  // ── Ribbon ──
  const exportDay = () => {
    const csv = toCSV(shown, [
      { label: 'Employee', value: (r) => r.employee.name },
      { label: 'ID', value: (r) => r.employee.enroll_number },
      { label: 'Department', value: (r) => r.employee.department },
      { label: 'Date', value: (r) => r.date },
      { label: 'In', value: (r) => hhmm(r.rec?.in_time) },
      { label: 'Out', value: (r) => hhmm(r.rec?.out_time) },
      { label: 'Hours', value: (r) => (Number(r.rec?.total_hours) ? Number(r.rec.total_hours).toFixed(2) : '') },
      { label: 'Status', value: (r) => r.state.label },
    ]);
    downloadCSV(`attendance-${today}${filter !== 'all' ? `-${filter}` : ''}.csv`, csv);
  };

  const compute = async () => {
    setComputing(true);
    try {
      const res = await api.computePayroll(month);
      toast.success(res.message || 'Payroll computed');
      setComputeOpen(false);
      refetch();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setComputing(false);
    }
  };

  usePageChrome({
    attention: true,
    status: `Today · ${view.employees.length} employees`,
    busy: computing,
    groups: [
      { label: 'Sync', items: [{ label: 'Sync now', icon: 'refresh', primary: true, onClick: () => setSyncOpen(true), title: 'Pull new punches from the devices' }] },
      { label: 'Create', items: [
        { label: 'Add employee', icon: 'user-plus', onClick: () => setAddOpen(true) },
        { label: 'Manual punch', icon: 'manual-punch', onClick: () => setPunchOpen(true) },
      ] },
      { label: 'Payroll', items: [{ label: 'Compute', icon: 'calculator', onClick: () => setComputeOpen(true), title: `Calculate ${shortMonth(month)} payroll` }] },
      { label: 'Share', items: [
        { label: 'Export day', icon: 'export', size: 'small', onClick: exportDay, disabled: !shown.length },
        { label: 'Print', icon: 'print', size: 'small', onClick: () => window.print() },
      ] },
    ],
  });

  const docked = wide && shell.attentionOpen;
  const tabs = [
    ['all', 'All', view.rows.length],
    ['late', 'Late', view.late],
    ['absent', 'Absent', view.absent],
    ['missing', 'Missing punch', view.missing.length],
  ];
  const updatedAt = dash ? new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;
  const dateLine = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="flex-1 flex min-h-0 relative">
      <div className="flex-1 min-w-0 overflow-y-auto @container">
        <div className="px-4 sm:px-6 py-5 flex flex-col gap-4">
          {/* Greeting */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-display font-semibold">{greeting()}</h1>
              <p className="text-body text-text-secondary truncate">{dateLine}{rules.company_name ? ` · ${rules.company_name}` : ''}</p>
            </div>
            {!wide && (
              <button type="button" onClick={() => setOverlayOpen(true)}
                className="shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-control border border-border text-body font-medium hover:bg-hover">
                <Icon name="panelright" size={16} /> Needs attention
                {attention.length > 0 && <span className="min-w-4 h-4 px-1 rounded-full bg-danger text-white text-caption leading-4 text-center">{attention.length}</span>}
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-control bg-danger-bg text-danger text-body">
              <Icon name="alert" size={16} /> Couldn’t load today’s data: {error.message || String(error)}
              <button type="button" onClick={refetch} className="ml-auto font-semibold underline">Try again</button>
            </div>
          )}

          {/* A device that stopped syncing (Figma "State · Device offline") */}
          {offline.filter((d) => d.last_seen).map((d) => (
            <div key={d.id} className="animate-rise flex items-start gap-3 px-4 py-3 rounded-card border border-[#f3c7bf] bg-danger-bg">
              <Icon name="offline" size={20} className="text-danger mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-body font-semibold text-danger">{d.name} device is offline</div>
                <div className="text-caption text-text-secondary">
                  No sync since {new Date(d.last_seen).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, day: 'numeric', month: 'short' })}.
                  {' '}Check its power and network cable — punches stay on the device and sync when it’s back.
                </div>
              </div>
              <button type="button" onClick={() => retryDevice(d)} className="text-body font-medium text-link hover:underline whitespace-nowrap">Retry now</button>
            </div>
          ))}

          {/* KPIs */}
          <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-3">
            <Kpi label="Present today" value={loading && !dash ? '—' : view.present} sub={`of ${view.employees.length} employees`} active={filter === 'all'} onClick={() => setFilter('all')} index={0} />
            <Kpi label="Late arrivals" value={loading && !dash ? '—' : view.late} sub={lateRule} tone="text-warning" active={filter === 'late'} onClick={() => setFilter('late')} index={1} />
            <Kpi label={view.dayOff ? 'Absent (day off)' : 'Absent'} value={loading && !dash ? '—' : view.absent} sub="no punch recorded" tone="text-danger" active={filter === 'absent'} onClick={() => setFilter('absent')} index={2} />
            <Kpi label="Missing out-punch" value={loading && !dash ? '—' : view.missing.length} sub="from yesterday" tone="text-brand" active={filter === 'missing'} onClick={() => setFilter('missing')} index={3} />
          </div>

          {/* Today's attendance */}
          <section className="rounded-card border border-border bg-surface overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 border-b border-border">
              <h2 className="text-title-lg font-semibold">{filter === 'missing' ? 'Yesterday’s missing out-punches' : 'Today’s attendance'}</h2>
              <div role="tablist" className="flex items-center gap-1">
                {tabs.map(([id, label, n]) => (
                  <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}
                    className={`relative h-6 px-2 rounded-control text-body font-medium tabular-nums
                      ${filter === id ? 'text-link' : 'text-text-secondary hover:bg-hover'}`}>
                    {filter === id && <motion.span layoutId="home-filter" transition={springBouncy} className="absolute inset-0 rounded-control bg-selected" />}
                    <span className="relative">{label} {n}</span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => navigate('/attendance')} className="ml-auto flex items-center gap-1 text-body font-medium text-link hover:underline">
                Open attendance <Icon name="arrow-right" size={16} />
              </button>
            </div>

            <table className="w-full text-body">
              <thead>
                <tr className="bg-subtle border-b border-border text-text-secondary text-left">
                  <th className="font-medium px-4 py-1.5">Employee</th>
                  <th className="font-medium px-2 py-1.5 hidden @2xl:table-cell">Department</th>
                  <th className="font-medium px-2 py-1.5 w-[72px]">In</th>
                  <th className="font-medium px-2 py-1.5 w-[72px] hidden @md:table-cell">Out</th>
                  <th className="font-medium px-2 py-1.5 w-[72px] hidden @xl:table-cell">Hours</th>
                  <th className="font-medium px-2 pr-4 py-1.5 w-[120px]">Status</th>
                </tr>
              </thead>
              <tbody>
                {loading && !dash && Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} className="border-b border-border"><td colSpan={6} className="px-4 py-2.5"><div className="h-6 rounded bg-hover animate-pulse" /></td></tr>
                ))}
                {!loading && !shown.length && (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-text-tertiary">
                    {filter === 'all' ? 'No employees to show yet.' : 'Nobody here — nice.'}
                  </td></tr>
                )}
                {shown.map((r, i) => (
                  <tr key={`${filter}-${r.employee.id}-${r.date}`} onClick={() => setEditing({ employee: r.employee, date: r.date, record: r.rec || null })}
                    onContextMenu={(event) => attendanceMenu.openFor(event, [
                      { label: 'Open employee profile', icon: 'account', onClick: () => navigate('/employees/' + r.employee.id) },
                      { label: 'Edit punches', icon: 'edit', onClick: () => setEditing({ employee: r.employee, date: r.date, record: r.rec || null }) },
                    ])}
                    style={rowDelay(i)}
                    className="animate-rise border-b border-border last:border-b-0 hover:bg-subtle cursor-pointer" title="Edit this day">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="size-6 shrink-0 rounded-full bg-brand-subtle text-link text-caption font-semibold flex items-center justify-center">{initials(r.employee.name)}</span>
                        <span className="min-w-0">
                          <span className="block font-medium truncate">{r.employee.name}</span>
                          <span className="block text-caption text-text-tertiary">#{r.employee.enroll_number}</span>
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-text-secondary hidden @2xl:table-cell truncate max-w-[200px]">{r.employee.department || '—'}</td>
                    <td className="px-2 py-2 tabular-nums">{hhmm(r.rec?.in_time) || <span className="text-text-disabled">—</span>}</td>
                    <td className="px-2 py-2 tabular-nums hidden @md:table-cell">{hhmm(r.rec?.out_time) || <span className="text-text-disabled">—</span>}</td>
                    <td className="px-2 py-2 tabular-nums hidden @xl:table-cell">{Number(r.rec?.total_hours) > 0 && r.rec?.out_time ? `${Number(r.rec.total_hours).toFixed(1)}h` : <span className="text-text-disabled">—</span>}</td>
                    <td className="px-2 pr-4 py-2"><Tag tone={r.state.tone}>{r.state.label}</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {docked && <AttentionPanel key="docked" items={attention} devices={devices} updatedAt={updatedAt} onClose={() => shell.setAttentionOpen(false)} />}
      </AnimatePresence>
      <AnimatePresence>
        {!wide && overlayOpen && (
          <motion.div key="scrim" className="absolute inset-0 z-20 bg-black/10" onClick={() => setOverlayOpen(false)}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
        )}
        {!wide && overlayOpen && (
          <AttentionPanel key="overlay" overlay items={attention} devices={devices} updatedAt={updatedAt} onClose={() => setOverlayOpen(false)} />
        )}
      </AnimatePresence>

      <SyncAttendanceModal isOpen={syncOpen} onClose={() => setSyncOpen(false)} devices={devices} onDone={() => { invalidate.attendance(); refetch(); }} />
      <EmployeeFormModal open={addOpen} onClose={() => setAddOpen(false)} employee={null} onSaved={() => { invalidate.employees(); refetch(); }} />
      <ManualPunchModal
        open={punchOpen}
        onClose={() => setPunchOpen(false)}
        employees={view.employees}
        attendanceFor={(emp, date) => (date === today ? view.rows.find((r) => r.employee.id === emp.id)?.rec : null)}
        onSaved={refetch}
      />
      <EditAttendanceModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        employee={editing?.employee}
        date={editing?.date}
        existingRecord={editing?.record}
        onSaved={() => { setEditing(null); refetch(); }}
      />
      <Menu {...attendanceMenu.menuProps} />
      <ConfirmDialog
        open={computeOpen}
        onClose={() => setComputeOpen(false)}
        title={`Compute ${shortMonth(month)} payroll?`}
        message="Recalculate draft slips using current salaries and attendance. This replaces manual changes to calculated fields and notes. Extra pay lines and finalised slips are kept."
        confirmLabel="Compute"
        loading={computing}
        onConfirm={compute}
      />
    </div>
  );
}
