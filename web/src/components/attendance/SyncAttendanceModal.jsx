import { useState } from 'react';
import { X, RefreshCw, Cpu, Download } from 'lucide-react';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { DateRangePicker } from '../ui/DateRangePicker';
import { currentMonth, monthBounds } from '../../lib/format';
import { downloadBlob } from '../../lib/csv';
import toast from 'react-hot-toast';
import { api } from '../../lib/api';

// Three modes:
// "recompute" — recalculate daily_attendance from existing raw_punches instantly (no hardware needed)
// "sync"      — queue a command for the agent to re-pull logs from the physical machine
// "download"  — download the raw punch log (attlog) as a CSV / ZKTeco .dat file

export function SyncAttendanceModal({ isOpen, onClose, devices = [], onDone, initialMode = 'recompute', initialDevice = 'all' }) {
  const [range, setRange]     = useState(() => monthBounds(currentMonth()));
  const [deviceId, setDeviceId] = useState(initialDevice);
  const [mode, setMode]       = useState(initialMode); // 'recompute' | 'sync' | 'download'
  const [fileFormat, setFileFormat] = useState('csv'); // 'csv' | 'dat'
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const deviceOptions = [
    { value: 'all', label: 'All Machines' },
    ...devices.map((d) => ({ value: String(d.id), label: d.name })),
  ];
  const selectedDevice = devices.find((d) => String(d.id) === deviceId);

  const handleSubmit = async () => {
    setLoading(true);
    try {
      if (mode === 'recompute') {
        const res = await api.recomputeAttendance({
          startDate: range.start,
          endDate: range.end,
        });
        toast.success(res.message || 'Attendance recomputed successfully!');
        await onDone?.();
      } else if (mode === 'download') {
        if (deviceId === 'all' || !selectedDevice) {
          toast.error('Pick a machine to download the log from');
          return;
        }
        const { commandId } = await api.requestAttlogExport({
          deviceId,
          startDate: range.start,
          endDate: range.end,
        });

        toast.loading(`Agent is pulling the log from ${selectedDevice.name}…`, { id: 'attlog' });

        const scope = selectedDevice.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
        // Poll until the agent finishes the pull (~2 min ceiling)
        for (let attempt = 0; attempt < 60; attempt++) {
          await new Promise((r) => setTimeout(r, 2000));
          const s = await api.getAttlogExportStatus(commandId);
          if (s.status === 'completed') {
            const blob = await api.downloadAttlogExport(commandId, { format: fileFormat });
            downloadBlob(`attlog_${scope}_${range.start}_to_${range.end}.${fileFormat}`, blob);
            toast.success(
              s.count != null ? `Downloaded ${s.count} punch record(s) from the device` : 'Log downloaded',
              { id: 'attlog' }
            );
            onDone?.();
            onClose();
            return;
          }
          if (s.status === 'failed') {
            toast.error(s.error || 'The agent could not pull the log', { id: 'attlog' });
            return;
          }
        }
        toast.error('Timed out waiting for the agent. Check that it is online.', { id: 'attlog' });
        return;
      } else {
        const queued = await api.syncAttendanceRange({
          startDate: range.start,
          endDate: range.end,
          ...(deviceId !== 'all' ? { deviceId } : {}),
        });
        if (!queued.commands?.length) throw new Error('No machines were queued for sync');
        toast.loading('Pulling attendance from the machine…', { id: 'attendance-sync' });
        for (let attempt = 0; attempt < 180; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const statuses = await Promise.all(queued.commands.map((cmd) => api.getSyncStatus(cmd.id)));
          const failed = statuses.find((cmd) => cmd.status === 'failed');
          if (failed) {
            await onDone?.();
            throw new Error(failed.result || 'The machine sync failed');
          }
          if (statuses.every((cmd) => cmd.status === 'completed')) {
            await onDone?.();
            toast.success('Machine sync completed. Attendance refreshed.', { id: 'attendance-sync' });
            onClose();
            return;
          }
        }
        throw new Error('Still waiting for the agent. Check Sync History before starting another sync.');
      }
      onClose();
    } catch (e) {
      toast.dismiss('attendance-sync');
      toast.dismiss('attlog');
      toast.error(e?.response?.data?.error || e.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-[rgba(23,22,15,0.35)] backdrop-blur-sm"
        onClick={loading ? undefined : onClose} />

      {/* Dialog */}
      <div
        className="relative w-full max-w-md rounded-card border border-[var(--color-hairline-strong)] bg-[var(--color-surface-solid)] shadow-[0_24px_60px_rgba(23,22,15,0.22)] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-[var(--color-hairline)]">
          <div>
            <h3 className="font-serif text-[19px] text-ink">Sync Attendance</h3>
            <p className="text-[13px] text-ink-muted mt-1">Recalculate or re-pull attendance for a date range.</p>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="w-7 h-7 rounded-full flex items-center justify-center text-ink-muted hover:bg-[var(--color-hairline)] transition-colors"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <fieldset disabled={loading} className="px-6 py-5 space-y-5 disabled:pointer-events-none disabled:opacity-60">

          {/* Mode selector */}
          <div className="grid grid-cols-3 gap-2">
            {[
              {
                id: 'recompute',
                icon: RefreshCw,
                label: 'Recompute',
                sub: 'From existing punches — instant',
              },
              {
                id: 'sync',
                icon: Cpu,
                label: 'Pull from Machine',
                sub: 'Agent re-fetches from hardware',
              },
              {
                id: 'download',
                icon: Download,
                label: 'Download File',
                sub: 'Live pull → save attlog file',
              },
            ].map(({ id, icon: Icon, label, sub }) => (
              <button
                key={id}
                onClick={() => {
                  setMode(id);
                  if (id === 'download' && deviceId === 'all' && devices.length) {
                    setDeviceId(String(devices[0].id));
                  }
                }}
                className={`flex flex-col gap-2 p-3.5 rounded-card border text-left transition-colors ${
                  mode === id
                    ? 'border-sage bg-sage-soft'
                    : 'border-[var(--color-hairline-strong)] hover:bg-[var(--color-hairline)]'
                }`}
              >
                <div className={`w-8 h-8 rounded-control flex items-center justify-center transition-colors ${
                  mode === id ? 'bg-sage text-white' : 'bg-[var(--color-hairline)] text-ink-muted'
                }`}>
                  <Icon size={15} strokeWidth={1.75} />
                </div>
                <div>
                  <p className={`text-[13.5px] font-medium ${mode === id ? 'text-sage' : 'text-ink'}`}>{label}</p>
                  <p className="text-[11.5px] text-ink-muted mt-0.5 leading-snug">{sub}</p>
                </div>
              </button>
            ))}
          </div>

          {/* Date range */}
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-ink-secondary">Date Range</label>
            <div className="rounded-control border border-[var(--color-hairline-strong)] p-1">
              <DateRangePicker value={range} onChange={setRange} className="border-0 w-full" />
            </div>
          </div>

          {/* Machine selector — shown for "sync" and "download" modes */}
          {mode !== 'recompute' && (
            <div className="space-y-1.5">
              <label className="text-[12.5px] font-medium text-ink-secondary">Machine</label>
              <Dropdown
                value={deviceId}
                onChange={setDeviceId}
                options={mode === 'download' ? deviceOptions.filter((o) => o.value !== 'all') : deviceOptions}
                className="w-full"
              />
            </div>
          )}

          {/* File format — only shown for "download" mode */}
          {mode === 'download' && (
            <div className="space-y-1.5">
              <label className="text-[12.5px] font-medium text-ink-secondary">File format</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'csv', label: 'CSV', sub: 'Spreadsheet — with names' },
                  { id: 'dat', label: 'ZKTeco .dat', sub: 'attlog.dat format' },
                ].map(({ id, label, sub }) => (
                  <button
                    key={id}
                    onClick={() => setFileFormat(id)}
                    className={`flex flex-col gap-0.5 p-3 rounded-control border text-left transition-colors ${
                      fileFormat === id
                        ? 'border-sage bg-sage-soft'
                        : 'border-[var(--color-hairline-strong)] hover:bg-[var(--color-hairline)]'
                    }`}
                  >
                    <span className={`text-[13px] font-medium ${fileFormat === id ? 'text-sage' : 'text-ink'}`}>{label}</span>
                    <span className="text-[11px] text-ink-muted">{sub}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Info callout */}
          <div className="text-[12px] text-ink-muted leading-relaxed p-3.5 rounded-control bg-[var(--color-hairline)]">
            {mode === 'recompute' &&
              '⚡ Recompute reads punches already in the database and updates the attendance grid immediately. Use this when punches are present but the grid shows "No record".'}
            {mode === 'sync' &&
              '📡 Pull from Machine tells the agent to connect to the physical device and fetch any new punch logs. The grid updates after the agent completes the pull.'}
            {mode === 'download' &&
              '💾 The agent connects to the selected machine, pulls its punch log live, and hands you the file. Keep this dialog open until the download starts — large logs can take a minute.'}
          </div>
        </fieldset>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-[var(--color-hairline)]">
          <Button variant="ghost" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button variant="primary" onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                {mode === 'recompute' ? 'Recomputing…' : mode === 'download' ? 'Preparing…' : 'Syncing…'}
              </span>
            ) : mode === 'recompute' ? 'Recompute Now' : mode === 'download' ? 'Download' : 'Queue Sync'}
          </Button>
        </div>
      </div>
    </div>
  );
}
