import { todayISO } from '../lib/format';
import { useState, useMemo } from 'react';
import { usePersistentState } from '../lib/usePersistentState';
import { Search, Plus, Download, Trash2, RefreshCw, Upload } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Button } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DeviceGrid } from '../components/devices/DeviceGrid';
import { DeviceFormModal } from '../components/devices/DeviceFormModal';
import BackupUploadModal from '../components/devices/BackupUploadModal';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { toCSV, downloadCSV } from '../lib/csv';

const SORT_OPTIONS = [
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'recent', label: 'Last seen (recent first)' },
  { value: 'health', label: 'Health status' },
];

const HEALTH_RANK = { Active: 0, 'Recently Active': 1, 'Inactive (<24h)': 2, 'Offline (>24h)': 3, 'Never Connected': 4 };

const EXPORT_COLUMNS = [
  { label: 'machine_id', value: (d) => d.machine_id },
  { label: 'name', value: (d) => d.name },
  { label: 'ip_address', value: (d) => d.ip_address },
  { label: 'port', value: (d) => d.port },
  { label: 'device_group', value: (d) => d.device_group },
  { label: 'model', value: (d) => d.model },
  { label: 'health_status', value: (d) => d.health_status },
  { label: 'status', value: (d) => (d.is_active ? 'active' : 'inactive') },
];

export default function Devices() {
  const [selected, setSelected] = useState(new Set());

  const [search, setSearch] = usePersistentState('devices:search', '');
  const [group, setGroup] = usePersistentState('devices:group', '');
  const [health, setHealth] = usePersistentState('devices:health', '');
  const [sortBy, setSortBy] = usePersistentState('devices:sortBy', 'name');

  const [formTarget, setFormTarget] = useState(undefined);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(null);

  // Cached queries
  const { data: devRaw, loading: devLoading, refetch: refetchDev } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });
  const { data: healthRaw, loading: healthLoading, refetch: refetchHealth } = useQuery(CK.deviceHealth, () => api.getDeviceHealth(), { ttl: 45_000 });

  const loading = devLoading || healthLoading;
  
  const devices = useMemo(() => {
    const dList = devRaw?.data ?? devRaw ?? [];
    const hList = healthRaw?.data ?? healthRaw ?? [];
    const healthMap = Object.fromEntries(hList.map((h) => [h.id, h]));
    return dList.map((d) => ({
      ...d,
      health_status: healthMap[d.id]?.health_status || 'Never Connected',
    }));
  }, [devRaw, healthRaw]);

  const reload = () => { refetchDev(); refetchHealth(); };

  const groups = useMemo(
    () => [...new Set(devices.map((d) => d.device_group).filter(Boolean))].sort(),
    [devices]
  );

  const filteredSorted = useMemo(() => {
    let list = devices.filter((d) => {
      if (search && !d.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (group && d.device_group !== group) return false;
      if (health && d.health_status !== health) return false;
      return true;
    });

    if (sortBy === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === 'recent')
      list = [...list].sort((a, b) => new Date(b.last_seen || 0) - new Date(a.last_seen || 0));
    else if (sortBy === 'health')
      list = [...list].sort((a, b) => HEALTH_RANK[a.health_status] - HEALTH_RANK[b.health_status]);

    return list;
  }, [devices, search, group, health, sortBy]);

  const toggleSelect = (id) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const handleSync = async (device) => {
    try {
      await api.queueCommand(device.id, { command_type: 'sync_attendance', priority: 5 });
    } finally {
      reload();
    }
  };

  const handleRestart = (device) => setConfirmTarget({ type: 'restart', device });

  const confirmRestart = async () => {
    setWorking(true);
    try {
      await api.queueCommand(confirmTarget.device.id, { command_type: 'restart', priority: 8 });
      setConfirmTarget(null);
    } finally {
      setWorking(false);
      reload();
    }
  };

  const handleToggleActive = async (device) => {
    await api.updateDevice(device.id, { is_active: !device.is_active });
    invalidate.devices();
    reload();
  };

  const handleDelete = async (device) => {
    setWorking(true);
    try {
      await api.deleteDevice(device.id);
      invalidate.devices();
      reload();
      setConfirmTarget(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleBulkDelete = async () => {
    setWorking(true);
    try {
      await Promise.allSettled([...selected].map((id) => api.deleteDevice(id)));
      setSelected(new Set());
      invalidate.devices();
      reload();
      setConfirmTarget(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleBulkSync = async () => {
    setWorking(true);
    try {
      await Promise.allSettled(
        [...selected].map((id) => api.queueCommand(id, { command_type: 'sync_attendance', priority: 5 }))
      );
      setSelected(new Set());
      invalidate.devices();
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleExportAll = () => {
    downloadCSV(`devices-${todayISO()}.csv`, toCSV(filteredSorted, EXPORT_COLUMNS));
  };

  return (
    <>
      <Topbar title="Devices" subtitle={`${devices.length} registered`} onRefresh={reload} refreshing={loading} />

      <div className="flex-1 overflow-y-auto p-7">
        <div>
          <div className="flex items-center gap-2.5 mb-5 flex-wrap">
            <div className="flex items-center gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] w-56">
              <Search size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search devices…"
                className="bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none w-full"
              />
            </div>

            <Dropdown
              value={group}
              onChange={setGroup}
              className="w-40"
              options={[{ value: '', label: 'All groups' }, ...groups.map((g) => ({ value: g, label: g }))]}
            />

            <Dropdown
              value={health}
              onChange={setHealth}
              className="w-44"
              options={[
                { value: '', label: 'Any health' },
                { value: 'Active', label: 'Active' },
                { value: 'Recently Active', label: 'Recently Active' },
                { value: 'Inactive (<24h)', label: 'Inactive (<24h)' },
                { value: 'Offline (>24h)', label: 'Offline (>24h)' },
                { value: 'Never Connected', label: 'Never Connected' },
              ]}
            />

            <Dropdown value={sortBy} onChange={setSortBy} className="w-52" options={SORT_OPTIONS} />

            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" icon={Upload} onClick={() => setShowBackupModal(true)}>
                Upload Backup (.dat)
              </Button>
              <Button variant="secondary" icon={Download} onClick={handleExportAll}>
                Export
              </Button>
              <Button variant="primary" icon={Plus} onClick={() => setFormTarget(null)}>
                Add device
              </Button>
            </div>
          </div>

          {selected.size > 0 && (
            <div
              className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-control bg-sage-soft">
              <span className="text-[13px] font-medium text-sage">{selected.size} selected</span>
              <button
                onClick={handleBulkSync}
                disabled={working}
                className="text-[12.5px] font-medium text-ink hover:text-sage transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={13} strokeWidth={2} /> Sync selected
              </button>
              <button
                onClick={() => setConfirmTarget({ type: 'bulk-delete' })}
                className="text-[12.5px] font-medium text-mauve hover:opacity-75 transition-opacity flex items-center gap-1.5"
              >
                <Trash2 size={13} strokeWidth={2} /> Delete selected
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="ml-auto text-[12.5px] text-ink-muted hover:text-ink transition-colors"
              >
                Clear
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 px-4 py-3 rounded-control bg-mauve-soft text-[13px] text-mauve">{error}</div>
          )}

          <DeviceGrid
            devices={filteredSorted}
            loading={loading}
            selected={selected}
            onToggleSelect={toggleSelect}
            onEdit={(device) => setFormTarget(device)}
            onToggleActive={handleToggleActive}
            onDelete={(device) => setConfirmTarget({ type: 'delete', device })}
            onSync={handleSync}
            onRestart={handleRestart}
          />
        </div>
      </div>

      <DeviceFormModal
        open={formTarget !== undefined}
        onClose={() => setFormTarget(undefined)}
        device={formTarget}
        onSaved={() => { invalidate.devices(); reload(); }}
      />

      <BackupUploadModal
        isOpen={showBackupModal}
        onClose={() => setShowBackupModal(false)}
        devices={devices}
        onSuccess={() => { reload(); }}
      />

      <ConfirmDialog
        open={confirmTarget?.type === 'restart'}
        onClose={() => setConfirmTarget(null)}
        title="Restart device?"
        message={`This will queue a restart command for ${confirmTarget?.device?.name}. The device will briefly go offline once it picks up the command.`}
        confirmLabel="Restart"
        danger
        loading={working}
        onConfirm={confirmRestart}
      />

      <ConfirmDialog
        open={confirmTarget?.type === 'delete' || confirmTarget?.type === 'bulk-delete'}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.type === 'bulk-delete' ? 'Delete selected devices?' : 'Delete device?'}
        message={
          confirmTarget?.type === 'bulk-delete'
            ? `This will remove ${selected.size} device${selected.size === 1 ? '' : 's'}. This can be reversed by a database admin, but not from this screen.`
            : `This will remove ${confirmTarget?.device?.name}. This can be reversed by a database admin, but not from this screen.`
        }
        confirmLabel="Delete"
        danger
        loading={working}
        onConfirm={() => (confirmTarget?.type === 'bulk-delete' ? handleBulkDelete() : handleDelete(confirmTarget.device))}
      />
    </>
  );
}
