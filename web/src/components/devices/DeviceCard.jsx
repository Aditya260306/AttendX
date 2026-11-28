import { Cpu, MoreHorizontal } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { IconButton } from '../ui/Button';
import { relativeTime } from '../../lib/format';

const HEALTH_STATUS_MAP = {
  Active: 'good',
  'Recently Active': 'good',
  'Inactive (<24h)': 'attention',
  'Offline (>24h)': 'critical',
  'Never Connected': 'neutral',
};

export function DeviceCard({ device, selected, onToggleSelect, onContextMenu, onMenuButton }) {
  const status = HEALTH_STATUS_MAP[device.health_status] || 'neutral';

  return (
    <div>
      <Card
        hoverable
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e, device);
        }}
        className={`p-5 transition-colors ${selected ? 'ring-2 ring-sage' : ''} ${!device.is_active ? 'opacity-60' : ''}`}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <input
              type="checkbox"
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(device.id)}
              className="w-4 h-4 mt-0.5 accent-[var(--color-sage)] shrink-0"
            />
            <div className="w-9 h-9 rounded-full bg-sage-soft flex items-center justify-center shrink-0">
              <Cpu size={16} strokeWidth={1.5} className="text-sage" />
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-ink truncate">{device.name}</div>
              <div className="text-[11.5px] text-ink-muted truncate">{device.device_group || 'Unassigned'}</div>
            </div>
          </div>
          <IconButton
            icon={MoreHorizontal}
            size={30}
            onClick={(e) => {
              e.stopPropagation();
              onMenuButton(e, device);
            }}
          />
        </div>

        <div className="flex items-center justify-between mb-3">
          <Badge status={status} dot>
            {device.health_status}
          </Badge>
          <span className="text-[11px] text-ink-muted">{relativeTime(device.last_seen)}</span>
        </div>

        <div className="flex flex-col gap-1 text-[12px] text-ink-secondary border-t border-[var(--color-hairline)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">IP address</span>
            <span className="tabular-nums">{device.ip_address}:{device.port}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Model</span>
            <span className="truncate max-w-[140px]">{device.model || '—'}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
