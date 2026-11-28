import { useState, useEffect, useCallback } from 'react';
import { AlertCircle, RefreshCw, X, CheckSquare, Square, Wifi, WifiOff } from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { api } from '../../lib/api';
import { toISODate, parseISODate } from '../../lib/format';

export function MissingPunchBanner({ onSyncComplete }) {
  const [missingDays, setMissingDays] = useState([]);
  const [lastPunchDate, setLastPunchDate] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const [devices, setDevices] = useState([]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState(new Set());
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);

  const checkMissingPunches = useCallback(async () => {
    try {
      const today = toISODate(new Date());
      const year = new Date().getFullYear();

      const [punchesRes, holidaysRes, devRes] = await Promise.all([
        api.getPunches({ limit: 1 }),
        api.getHolidays(year),
        api.getDevices(),
      ]);

      const activeDevs = (devRes.data || []).filter(d => d.is_active);
      setDevices(activeDevs);
      setSelectedDeviceIds(new Set(activeDevs.map(d => d.id)));

      const punches = punchesRes.data || [];
      if (!punches.length) return;

      const latestPunch = punches[0];
      const rawDateStr = latestPunch.punch_time ? String(latestPunch.punch_time).slice(0, 10) : null;
      if (!rawDateStr) return;

      setLastPunchDate(rawDateStr);

      const holidaySet = new Set((holidaysRes.data || []).map(h => h.holiday_date));

      // Calculate missing working days between rawDateStr and today
      const missing = [];
      const curr = parseISODate(rawDateStr);
      curr.setDate(curr.getDate() + 1); // Start from next day
      const todayDate = parseISODate(today);

      while (curr < todayDate) {
        const iso = toISODate(curr);
        const dayOfWeek = curr.getDay(); // 0 = Sunday
        const isSunday = dayOfWeek === 0;
        const isHoliday = holidaySet.has(iso);

        if (!isSunday && !isHoliday) {
          missing.push(iso);
        }
        curr.setDate(curr.getDate() + 1);
      }

      setMissingDays(missing);
    } catch {
      // silently handle check failure
    }
  }, []);

  useEffect(() => {
    checkMissingPunches();
  }, [checkMissingPunches]);

  const handleOpenSync = () => {
    setSyncStatus(null);
    setModalOpen(true);
  };

  const toggleDevice = (id) => {
    setSelectedDeviceIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAllDevices = () => {
    if (selectedDeviceIds.size === devices.length) {
      setSelectedDeviceIds(new Set());
    } else {
      setSelectedDeviceIds(new Set(devices.map(d => d.id)));
    }
  };

  const handleStartSync = async () => {
    if (selectedDeviceIds.size === 0) return;
    setSyncing(true);
    setSyncStatus(null);
    try {
      const startDate = lastPunchDate || missingDays[0];
      const endDate = toISODate(new Date());

      const res = await api.syncAttendanceRange({
        startDate,
        endDate,
        deviceIds: Array.from(selectedDeviceIds),
      });

      setSyncStatus({
        type: 'success',
        message: res.message || `Sync command queued for ${selectedDeviceIds.size} device(s).`,
      });

      setTimeout(() => {
        setModalOpen(false);
        setDismissed(true);
        onSyncComplete?.();
      }, 1800);
    } catch (err) {
      setSyncStatus({
        type: 'error',
        message: err.message || 'Failed to queue sync command',
      });
    } finally {
      setSyncing(false);
    }
  };

  if (dismissed || missingDays.length === 0) return null;

  return (
    <>
        <div
          className="mb-4 p-3.5 px-4 rounded-card border border-mauve/30 bg-mauve-soft flex items-center justify-between gap-3 text-ink">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle size={18} className="text-mauve shrink-0" />
            <div className="text-[13px] leading-snug">
              <span className="font-medium text-ink">Missing attendance punches: </span>
              <span className="text-ink-secondary">
                Punches for the last <strong className="text-ink font-semibold">{missingDays.length} working day(s)</strong> (since {lastPunchDate}) are not synced.
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onClick={handleOpenSync}
              className="border-mauve/40 text-mauve hover:bg-mauve-soft hover:border-mauve"
            >
              Sync {missingDays.length} missing day(s)
            </Button>
            <button
              onClick={() => setDismissed(true)}
              className="p-1 rounded text-ink-muted hover:text-ink hover:bg-[var(--color-hairline)] transition-colors"
              title="Dismiss banner"
            >
              <X size={16} />
            </button>
          </div>
        </div>

      <Modal open={modalOpen} onClose={() => !syncing && setModalOpen(false)} title="Sync Attendance & Select Devices">
        <div className="flex flex-col gap-4 py-2">
          <div className="text-[13px] text-ink-secondary leading-relaxed">
            Select the biometric devices to fetch missing attendance records from <strong className="text-ink">{lastPunchDate}</strong> to <strong className="text-ink">{toISODate(new Date())}</strong>:
          </div>

          {/* Device list */}
          <div className="border border-[var(--color-hairline-strong)] rounded-card overflow-hidden divide-y divide-[var(--color-hairline)] max-h-60 overflow-y-auto">
            <div
              onClick={toggleAllDevices}
              className="px-3.5 py-2.5 bg-[var(--color-paper)] flex items-center gap-2.5 cursor-pointer hover:bg-[var(--color-hairline)] transition-colors text-[12.5px] font-medium text-ink"
            >
              {selectedDeviceIds.size === devices.length ? (
                <CheckSquare size={16} className="text-sage" />
              ) : (
                <Square size={16} className="text-ink-muted" />
              )}
              <span>Select All Devices ({devices.length})</span>
            </div>

            {devices.map(device => {
              const isSelected = selectedDeviceIds.has(device.id);
              const isConnected = device.status === 'connected';
              return (
                <div
                  key={device.id}
                  onClick={() => toggleDevice(device.id)}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--color-paper)] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isSelected ? (
                      <CheckSquare size={16} className="text-sage shrink-0" />
                    ) : (
                      <Square size={16} className="text-ink-muted shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink truncate">{device.name}</div>
                      <div className="text-[11.5px] text-ink-muted font-mono">{device.ip_address}:{device.port}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11.5px] shrink-0">
                    {isConnected ? (
                      <span className="flex items-center gap-1 text-sage font-medium">
                        <Wifi size={13} /> Online
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-ink-muted">
                        <WifiOff size={13} /> {device.status || 'Offline'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {syncStatus && (
            <div
              className={`p-3 rounded-control text-[12.5px] font-medium ${
                syncStatus.type === 'success' ? 'bg-sage-soft text-sage' : 'bg-mauve-soft text-mauve'
              }`}
            >
              {syncStatus.message}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 mt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={syncing}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={RefreshCw}
              loading={syncing}
              disabled={selectedDeviceIds.size === 0 || syncing}
              onClick={handleStartSync}
            >
              Start Sync ({selectedDeviceIds.size} devices)
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
