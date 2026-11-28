import { Cpu } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { relativeTime } from '../../lib/format';

const HEALTH_STATUS_MAP = {
  Active: 'good',
  'Recently Active': 'good',
  'Inactive (<24h)': 'attention',
  'Offline (>24h)': 'critical',
  'Never Connected': 'neutral',
};

export function DeviceHealthList({ devices, loading }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-12 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!devices?.length) {
    return <div className="py-8 text-center text-[13px] text-ink-muted">No devices registered yet</div>;
  }

  return (
    <div className="flex flex-col divide-y divide-[var(--color-hairline)]">
      {devices.map((device) => (
        <div key={device.id} className="flex items-center gap-3 py-2.5 px-1">
          <Cpu size={15} strokeWidth={1.5} className="text-ink-muted shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink truncate">{device.name}</div>
            <div className="text-[11.5px] text-ink-muted">{relativeTime(device.last_seen)}</div>
          </div>
          <Badge status={HEALTH_STATUS_MAP[device.health_status] || 'neutral'} dot>
            {device.health_status}
          </Badge>
        </div>
      ))}
    </div>
  );
}
