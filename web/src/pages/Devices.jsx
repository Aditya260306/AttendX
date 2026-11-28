import { Menu, useContextMenu } from '../components/ui/Menu';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, IconButton } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Tag } from '../components/ui/Tag';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DeviceFormModal } from '../components/devices/DeviceFormModal';
import BackupUploadModal from '../components/devices/BackupUploadModal';
import { SyncAttendanceModal } from '../components/attendance/SyncAttendanceModal';
import { EmployeeDeviceSyncModal } from '../components/employees/EmployeeDeviceSyncModal';
import { usePageChrome, useMediaQuery } from '../components/layout/ShellContext';
import { ONLINE } from '../components/layout/useShellData';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { springBouncy, springSoft, rowDelay } from '../lib/motion';
import { relativeTime, todayISO } from '../lib/format';

// Devices (Figma "Devices"): list of fingerprint devices on the left, the selected one on the right.

const hm = (t) => (t ? String(t).slice(0, 5) : null);
const clock = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
const whenLabel = (iso) => {
  const d = new Date(iso);
  const today = todayISO();
  const iso10 = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (iso10 === today) return clock(iso);
  const y = new Date(); y.setDate(y.getDate() - 1);
  const yIso = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
  return iso10 === yIso ? `Yesterday ${clock(iso)}` : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${clock(iso)}`;
};

const ACTION = {
  sync_attendance: ['refresh', 'Sync'], sync: ['refresh', 'Sync'], export_attlog: ['database', 'Downloaded log'],
  sync_users: ['customers', 'Read users'], add_user: ['user-plus', 'Enrolled user'], delete_user: ['user-minus', 'Removed user'],
  clear_logs: ['trash', 'Cleared log'], restart: ['power', 'Restart'], sync_time: ['recent', 'Set device time'], get_info: ['info', 'Read device info'],
  backup_upload: ['upload', 'Backup upload'], startup_catchup: ['refresh', 'Catch-up after restart'],
  manual_sync: ['refresh', 'Manual sync'], recompute: ['calculator', 'Recalculated days'],
};

function healthOf(d) {
  if (d.is_active === false) return { text: 'Inactive', tone: 'neutral' };
  if (ONLINE.has(d.health_status)) return { text: 'Online', tone: 'success' };
  if (!d.last_seen) return { text: 'Never connected', tone: 'neutral' };
  return { text: 'Offline', tone: 'danger' };
}

function Kpi({ label, icon, value, sub, tone = 'text-text', index, compact }) {
  return (
    <div style={rowDelay(index, 50)} className="lift animate-rise flex flex-col gap-1 px-3.5 py-3 rounded-card border border-border bg-surface min-w-0">
      <div className="flex items-center justify-between text-body text-text-secondary">{label}<Icon name={icon} size={16} /></div>
      <span key={String(value)} className={`animate-pop inline-block font-semibold tabular-nums truncate ${compact ? 'text-display leading-[34px]' : 'text-display-lg tracking-[-1px]'} ${tone}`}>{value}</span>
      <span className="text-caption text-text-tertiary truncate">{sub}</span>
    </div>
  );
}

function DeviceDetail({ device, employees, rules, onCompare, onEdit, onSync }) {
  const today = todayISO();
  const { data: usersRes } = useQuery(`device-users:${device.id}`, () => api.getDeviceUsers(device.id), { ttl: 60_000 });
  const { data: punchRes } = useQuery(`device-punches:${device.id}:${today}`, () => api.getPunches({ device_id: device.id, work_date: today }), { ttl: 30_000 });
  const { data: histRes } = useQuery(`device-history:${device.id}`, () => api.getSyncHistory({ device_id: device.id, limit: 30 }), { ttl: 30_000 });
  const { data: cmdRes } = useQuery(`device-commands:${device.id}`, () => api.getDeviceCommands(device.id, 'pending'), { ttl: 15_000 });
  const [hideBanner, setHideBanner] = useState(false);

  const enrolled = new Set((usersRes?.data || []).map((u) => Number(u.enroll_number)));
  const assigned = employees.filter((e) => e.is_active !== false && e.primary_device_id === device.id);
  const missing = usersRes ? assigned.filter((e) => !enrolled.has(Number(e.enroll_number))) : [];
  const punches = punchRes?.data || [];
  const lastPunch = punches[0]?.punch_time;
  const grace = Number.isFinite(Number(rules?.grace_period_minutes)) ? Number(rules.grace_period_minutes) : 15;
  const reportingTime = device.shift_start || rules?.shift_start || rules?.late_arrival_time || '09:00';
  const [reportHour, reportMinute] = reportingTime.split(':').map(Number);
  const cutoffMinutes = reportHour * 60 + reportMinute + grace;
  const lateAfter = hm(device.late_after) || `${String(Math.floor(cutoffMinutes / 60) % 24).padStart(2, '0')}:${String(cutoffMinutes % 60).padStart(2, '0')}`;
  const h = healthOf(device);
  const activity = [
    ...(cmdRes?.data || []).map((c) => ({ id: `c${c.id}`, at: c.created_at, action: c.command_type, message: 'Waiting for the office agent', state: 'Queued' })),
    ...(histRes?.data || []).map((s) => ({ id: s.id, at: s.created_at, action: s.action, message: s.message || (s.records_count ? `${s.records_count} records` : ''), state: s.status === 'success' ? 'Done' : s.status === 'failed' ? 'Failed' : s.status || 'Done' })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto @container">
      <div className="px-4 sm:px-6 py-4 flex flex-col gap-4">
        <header className="flex flex-wrap items-center gap-3">
          <span className="size-12 rounded-card bg-brand-subtle flex items-center justify-center"><Icon name="device" size={24} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-display font-semibold truncate">{device.name}</h1>
              <Tag tone={h.tone}>{h.text}</Tag>
            </div>
            <div className="text-body text-text-secondary truncate">
              {[device.model || 'ZKTeco', `Machine #${device.machine_id}`, `${device.ip_address}${device.port ? ` : ${device.port}` : ''}`, device.device_group].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button icon="edit" onClick={onEdit}>Edit</Button>
            <Button variant="primary" icon="refresh" onClick={onSync} disabled={device.is_active === false}>Sync now</Button>
          </div>
        </header>

        <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-3">
          <Kpi index={0} label="Users on device" icon="fingerprint" value={usersRes ? enrolled.size : '—'}
            sub={!usersRes ? 'reading…' : missing.length ? `${missing.length} employee${missing.length === 1 ? '' : 's'} not enrolled` : 'everyone assigned is enrolled'} />
          <Kpi index={1} label="Punches today" icon="punch-in" value={punchRes ? punches.length : '—'} sub={lastPunch ? `last at ${clock(lastPunch)}` : 'none yet today'} />
          <Kpi index={2} label="Last sync" icon="refresh" value={device.last_seen ? relativeTime(device.last_seen) : 'Never'}
            tone={h.tone === 'success' ? 'text-success' : h.tone === 'danger' ? 'text-danger' : 'text-text'} sub="every 5 min automatically" />
          <Kpi index={3} compact label={device.shift_end ? 'Shift (IST)' : 'Reporting time (IST)'} icon="shift"
            value={device.shift_end ? `${hm(reportingTime)} – ${hm(device.shift_end)}` : hm(reportingTime)} sub={`Late after ${lateAfter}`} />
        </div>

        <AnimatePresence>
          {missing.length > 0 && !hideBanner && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={springSoft}
              className="flex items-start gap-3 px-4 py-3 rounded-card border border-[#f0dfb4] bg-warning-bg">
              <Icon name="warning" size={20} className="text-warning" />
              <div className="flex-1 min-w-0">
                <div className="text-body font-semibold text-warning">{missing.length} employee{missing.length === 1 ? ' is' : 's are'} not on this device</div>
                <div className="text-caption text-text-secondary truncate">
                  {missing.slice(0, 2).map((e) => e.name).join(', ')}{missing.length > 2 ? ` and ${missing.length - 2} more` : ''} can’t punch here until enrolled.
                </div>
              </div>
              <button type="button" className="text-body font-medium text-link hover:underline whitespace-nowrap" onClick={onCompare}>Compare users</button>
              <IconButton icon="close" size={24} title="Hide" onClick={() => setHideBanner(true)} />
            </motion.div>
          )}
        </AnimatePresence>

        <section className="rounded-card border border-border bg-surface overflow-hidden">
          <div className="flex items-center px-4 py-3 border-b border-border">
            <h2 className="text-title-lg font-semibold">Sync activity</h2>
            <span className="ml-auto text-caption text-text-tertiary">latest {activity.length}</span>
          </div>
          {!histRes && <div className="p-4"><div className="h-24 rounded bg-hover animate-pulse" /></div>}
          {histRes && !activity.length && <div className="px-4 py-10 text-center text-body text-text-tertiary">No activity recorded for this device yet</div>}
          {activity.map((a, i) => {
            const [icon, label] = ACTION[a.action] || ['activity', String(a.action || '').replace(/_/g, ' ')];
            const tone = a.state === 'Done' ? 'success' : a.state === 'Failed' ? 'danger' : a.state === 'Queued' ? 'info' : 'warning';
            return (
              <div key={a.id} style={rowDelay(i, 25)} className="animate-rise grid grid-cols-[96px_20px_1fr_auto] @3xl:grid-cols-[120px_20px_180px_1fr_auto] items-center gap-3 px-4 py-2.5 border-b border-border last:border-b-0">
                <span className="text-body text-text-secondary tabular-nums">{whenLabel(a.at)}</span>
                <Icon name={icon} size={16} />
                <span className="text-body font-medium truncate">{label}</span>
                <span className="hidden @3xl:block text-body text-text-secondary truncate" title={a.message}>{a.message}</span>
                <Tag tone={tone}>{a.state}</Tag>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}

export default function Devices() {
  const wide = useMediaQuery('(min-width: 1100px)');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [paneOpen, setPaneOpen] = useState(false);
  const [formTarget, setFormTarget] = useState(undefined); // null = new device
  const [backupOpen, setBackupOpen] = useState(false);
  const [syncDialog, setSyncDialog] = useState(null); // { mode, deviceId }
  const [compareOpen, setCompareOpen] = useState(false);
  const [confirm, setConfirm] = useState(null); // { action, device }
  const deviceMenu = useContextMenu();
  const [working, setWorking] = useState(false);

  const { data: devRaw, loading, refetch: refetchDev } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });
  const { data: healthRaw, refetch: refetchHealth } = useQuery(CK.deviceHealth, () => api.getDeviceHealth(), { ttl: 45_000 });
  const { data: empRaw } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  const { data: rulesRes } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const employees = empRaw?.data || [];

  const devices = useMemo(() => {
    const health = Object.fromEntries((healthRaw?.data || []).map((x) => [x.id, x]));
    return (devRaw?.data || []).map((d) => ({ ...d, health_status: health[d.id]?.health_status || 'Never Connected', last_seen: health[d.id]?.last_seen ?? d.last_seen }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [devRaw, healthRaw]);
  const list = devices.filter((d) => !search.trim() || `${d.name} ${d.ip_address} ${d.device_group || ''}`.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = list.find((d) => d.id === selectedId) || (wide ? list[0] : null) || null;
  const online = devices.filter((d) => d.is_active !== false && ONLINE.has(d.health_status)).length;
  const reload = () => { invalidate.devices(); refetchDev(); refetchHealth(); };

  const queue = async (device, command_type, done, priority = 5) => {
    setWorking(true);
    try { await api.queueCommand(device.id, { command_type, priority }); toast.success(done); reload(); } catch (e) { toast.error(e.message); } finally { setWorking(false); setConfirm(null); }
  };
  const syncNow = (d) => queue(d, 'sync_attendance', `${d.name}: sync queued — new punches arrive in a moment`);
  const setTime = (d) => queue(d, 'sync_time', `${d.name}: clock will be set to this computer’s time`);
  const restart = (d) => queue(d, 'restart', `${d.name}: restart queued`, 8);
  const toggleActive = async (d) => {
    try { await api.updateDevice(d.id, { is_active: d.is_active === false }); toast.success(d.is_active === false ? `${d.name} activated` : `${d.name} deactivated — it won’t be synced`); reload(); } catch (e) { toast.error(e.message); }
  };
  const remove = async (d) => {
    setWorking(true);
    try { await api.deleteDevice(d.id); toast.success(`${d.name} removed`); setSelectedId(null); reload(); } catch (e) { toast.error(e.message); } finally { setWorking(false); setConfirm(null); }
  };

  const openDeviceMenu = (event, device) => {
    const active = device.is_active !== false;
    deviceMenu.openFor(event, [
      { label: 'Open device details', icon: 'device', onClick: () => { setSelectedId(device.id); if (!wide) setPaneOpen(true); } },
      { label: 'Edit device', icon: 'edit', onClick: () => setFormTarget(device) },
      ...(active ? [{ label: 'Sync now', icon: 'refresh', disabled: working, onClick: () => syncNow(device) }] : []),
      { label: 'Download punch log', icon: 'database', onClick: () => setSyncDialog({ mode: 'download', deviceId: String(device.id) }) },
      ...(active ? [{
        label: 'Restart device…', icon: 'power', disabled: working,
        onClick: () => { setSelectedId(device.id); if (!wide) setPaneOpen(true); setConfirm({ action: 'restart', device }); },
      }] : []),
    ]);
  };

  const sel = selected;
  usePageChrome({
    status: `${devices.length} device${devices.length === 1 ? '' : 's'} · ${online} online`,
    busy: working || loading,
    groups: [
      { label: 'Device', items: [
        { label: 'Add device', icon: 'plus', onClick: () => setFormTarget(null) },
        { label: 'Edit', icon: 'edit', size: 'small', disabled: !sel, onClick: () => setFormTarget(sel) },
        { label: sel?.is_active === false ? 'Activate' : 'Deactivate', icon: 'power', size: 'small', disabled: !sel, onClick: () => toggleActive(sel), title: 'A deactivated device is not synced' },
        { label: 'Remove', icon: 'trash', size: 'small', disabled: !sel, onClick: () => setConfirm({ action: 'delete', device: sel }) },
      ] },
      { label: 'Sync', items: [
        { label: 'Sync now', icon: 'refresh', primary: true, disabled: !sel || sel.is_active === false, onClick: () => syncNow(sel) },
        { label: 'Set device time', icon: 'recent', size: 'small', disabled: !sel || sel.is_active === false, onClick: () => setTime(sel) },
        { label: 'Restart', icon: 'power', size: 'small', disabled: !sel || sel.is_active === false, onClick: () => setConfirm({ action: 'restart', device: sel }) },
      ] },
      { label: 'Users', items: [{ label: 'Compare users', icon: 'fingerprint', onClick: () => setCompareOpen(true), title: 'Who is on the device, who is missing' }] },
      { label: 'Backup', items: [
        { label: 'Upload backup', icon: 'upload', onClick: () => setBackupOpen(true), title: 'Import punches from a USB backup file' },
        { label: 'Download log', icon: 'database', size: 'small', disabled: !sel, onClick: () => setSyncDialog({ mode: 'download', deviceId: sel ? String(sel.id) : 'all' }), title: 'Pull the raw punch log off the device' },
      ] },
    ],
  });

  const showList = wide || !paneOpen;
  const showPane = wide || paneOpen;

  return (
    <div className="flex-1 flex min-h-0">
      {showList && (
        <div className={`flex flex-col min-h-0 border-r border-border ${wide ? 'w-[340px] shrink-0' : 'flex-1'}`}>
          <div className="px-3 pt-3 pb-2 flex flex-col gap-2 border-b border-border">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-title-lg font-semibold">Devices</h2>
              <span className="text-caption text-text-tertiary">{online} of {devices.length} online</span>
            </div>
            <label className="flex items-center gap-1.5 h-7 px-2 rounded-control bg-input focus-within:ring-1 focus-within:ring-brand">
              <Icon name="search" size={16} className="text-text-secondary" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find device"
                className="flex-1 min-w-0 bg-transparent outline-none text-body placeholder:text-text-tertiary" />
            </label>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {loading && !devices.length && <div className="p-3"><div className="h-14 rounded bg-hover animate-pulse" /></div>}
            {!loading && !devices.length && (
              <div className="px-6 py-14 text-center flex flex-col items-center gap-3">
                <Icon name="device" size={24} />
                <div className="text-title font-semibold">No devices yet</div>
                <div className="text-body text-text-secondary">Add your fingerprint device with its IP address — the office agent connects to it.</div>
                <Button variant="primary" icon="plus" onClick={() => setFormTarget(null)}>Add device</Button>
              </div>
            )}
            {list.map((d, i) => {
              const h = healthOf(d);
              const active = sel?.id === d.id;
              return (
                <button key={d.id} type="button" onContextMenu={(event) => openDeviceMenu(event, d)} style={rowDelay(i, 40)} onClick={() => { setSelectedId(d.id); if (!wide) setPaneOpen(true); }}
                  className={`animate-rise relative w-full flex items-center gap-3 px-4 py-3 text-left border-b border-border ${active ? 'bg-selected' : 'hover:bg-subtle'}`}>
                  {active && <motion.span layoutId="device-active" transition={springBouncy} className="absolute left-0 inset-y-0 w-[3px] bg-brand" />}
                  <Icon name="device" size={20} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-body font-semibold truncate">{d.name}</span>
                    <span className="block text-caption text-text-tertiary truncate">{d.ip_address} · {d.last_seen ? `synced ${relativeTime(d.last_seen)}` : 'waiting for first sync'}</span>
                  </span>
                  <Tag tone={h.tone}>{h.text}</Tag>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showPane && (
        <div className="flex-1 min-w-0 flex flex-col">
          {!wide && sel && (
            <div className="flex items-center gap-2 px-3 h-11 border-b border-border">
              <IconButton icon="back" onClick={() => setPaneOpen(false)} title="Back to the list" />
              <span className="text-body text-text-secondary">All devices</span>
            </div>
          )}
          {sel ? (
            <motion.div key={sel.id} className="flex-1 min-h-0 flex" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={springSoft}>
              <DeviceDetail device={sel} employees={employees} rules={rulesRes?.data}
                onCompare={() => setCompareOpen(true)} onEdit={() => setFormTarget(sel)} onSync={() => syncNow(sel)} />
            </motion.div>
          ) : (
            <div className="flex-1 flex items-center justify-center bg-app text-body text-text-tertiary">{loading ? 'Loading…' : 'Select a device'}</div>
          )}
        </div>
      )}

      <Menu {...deviceMenu.menuProps} />
      <DeviceFormModal open={formTarget !== undefined} onClose={() => setFormTarget(undefined)} device={formTarget} onSaved={reload} />
      <BackupUploadModal isOpen={backupOpen} onClose={() => setBackupOpen(false)} devices={devices} onSuccess={reload} />
      <EmployeeDeviceSyncModal open={compareOpen} onClose={() => setCompareOpen(false)} devices={devices} onChanged={reload} />
      {syncDialog && (
        <SyncAttendanceModal key={`${syncDialog.mode}-${syncDialog.deviceId}`} isOpen onClose={() => setSyncDialog(null)} devices={devices}
          initialMode={syncDialog.mode} initialDevice={syncDialog.deviceId} onDone={reload} />
      )}
      <ConfirmDialog open={confirm?.action === 'restart'} onClose={() => setConfirm(null)} title={`Restart ${confirm?.device?.name}?`}
        message="The device reboots and nobody can punch for about a minute. Punches already on it are kept."
        confirmLabel="Restart" loading={working} onConfirm={() => restart(confirm.device)} />
      <ConfirmDialog open={confirm?.action === 'delete'} onClose={() => setConfirm(null)} title={`Remove ${confirm?.device?.name}?`}
        message="It is removed from this app and no longer synced. Punches already imported are kept. To pause it instead, edit it and switch it off."
        confirmLabel="Remove" danger loading={working} onConfirm={() => remove(confirm.device)} />
    </div>
  );
}
