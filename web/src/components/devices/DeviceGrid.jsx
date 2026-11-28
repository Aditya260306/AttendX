import { useState } from 'react';
import { RefreshCw, Power, Pencil, Users, History, UserX, UserCheck, Trash2 } from 'lucide-react';
import { DeviceCard } from './DeviceCard';
import { Menu, useMenu } from '../ui/Menu';
import { Popover } from '../ui/Popover';
import { relativeTime } from '../../lib/format';
import { api } from '../../lib/api';

export function DeviceGrid({
  devices,
  loading,
  selected,
  onToggleSelect,
  onEdit,
  onToggleActive,
  onDelete,
  onSync,
  onRestart,
}) {
  const menu = useMenu();
  const [menuTarget, setMenuTarget] = useState(null);
  const [usersView, setUsersView] = useState({ open: false, position: null, users: null, loading: false });
  const [commandsView, setCommandsView] = useState({ open: false, position: null, commands: null, loading: false });

  const openMenu = (e, device) => {
    setMenuTarget(device);
    menu.openAt(e.clientX, e.clientY);
  };

  const viewUsers = async (device) => {
    const position = menu.position;
    setUsersView({ open: true, position, users: null, loading: true });
    try {
      const res = await api.getDeviceUsers(device.id);
      setUsersView({ open: true, position, users: res.data || [], loading: false });
    } catch {
      setUsersView({ open: true, position, users: [], loading: false });
    }
  };

  const viewCommands = async (device) => {
    const position = menu.position;
    setCommandsView({ open: true, position, commands: null, loading: true });
    try {
      const res = await api.getDeviceCommands(device.id);
      setCommandsView({ open: true, position, commands: res.data || [], loading: false });
    } catch {
      setCommandsView({ open: true, position, commands: [], loading: false });
    }
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-40 rounded-card bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!devices.length) {
    return <div className="py-16 text-center text-[13px] text-ink-muted">No devices match these filters</div>;
  }

  return (
    <>
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {devices.map((device) => (
          <DeviceCard
            key={device.id}
            device={device}
            selected={selected.has(device.id)}
            onToggleSelect={onToggleSelect}
            onContextMenu={openMenu}
            onMenuButton={openMenu}
          />
        ))}
      </div>

      <Menu
        open={menu.open}
        onClose={() => menu.setOpen(false)}
        position={menu.position}
        width={210}
        items={
          menuTarget
            ? [
                { label: 'Sync now', icon: RefreshCw, onClick: () => onSync(menuTarget) },
                { label: 'Restart device', icon: Power, onClick: () => onRestart(menuTarget) },
                { type: 'separator' },
                { label: 'Edit details', icon: Pencil, onClick: () => onEdit(menuTarget) },
                { label: 'View enrolled users', icon: Users, onClick: () => viewUsers(menuTarget) },
                { label: 'Command history', icon: History, onClick: () => viewCommands(menuTarget) },
                { type: 'separator' },
                menuTarget.is_active
                  ? { label: 'Deactivate', icon: UserX, onClick: () => onToggleActive(menuTarget) }
                  : { label: 'Activate', icon: UserCheck, onClick: () => onToggleActive(menuTarget) },
                { label: 'Delete device', icon: Trash2, danger: true, onClick: () => onDelete(menuTarget) },
              ]
            : []
        }
      />

      <Popover
        open={usersView.open}
        onClose={() => setUsersView((v) => ({ ...v, open: false }))}
        position={usersView.position}
        width={240}
      >
        <div className="text-[12.5px] font-medium text-ink mb-2">Enrolled users</div>
        {usersView.loading ? (
          <div className="text-[12px] text-ink-muted">Loading…</div>
        ) : !usersView.users?.length ? (
          <div className="text-[12px] text-ink-muted">No users enrolled on this device</div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            {usersView.users.map((u) => (
              <div key={u.id} className="flex items-center justify-between text-[12.5px]">
                <span className="text-ink-secondary truncate">{u.name || `#${u.enroll_number}`}</span>
                <span className="text-ink-muted text-[11px]">#{u.enroll_number}</span>
              </div>
            ))}
          </div>
        )}
      </Popover>

      <Popover
        open={commandsView.open}
        onClose={() => setCommandsView((v) => ({ ...v, open: false }))}
        position={commandsView.position}
        width={260}
      >
        <div className="text-[12.5px] font-medium text-ink mb-2">Recent commands</div>
        {commandsView.loading ? (
          <div className="text-[12px] text-ink-muted">Loading…</div>
        ) : !commandsView.commands?.length ? (
          <div className="text-[12px] text-ink-muted">No commands queued yet</div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            {commandsView.commands.map((c) => (
              <div key={c.id} className="flex items-center justify-between text-[12.5px]">
                <span className="text-ink-secondary capitalize truncate">{c.command_type}</span>
                <span className="text-ink-muted text-[11px] capitalize shrink-0 ml-2">
                  {c.status} · {relativeTime(c.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Popover>
    </>
  );
}
