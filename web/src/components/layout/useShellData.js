import { api, CK } from '../../lib/api';
import { useQuery } from '../../lib/useQuery';
import { currentMonth } from '../../lib/format';

// Small, shared reads for the frame (title bar sync pill, nav counts, status bar).
// All cached, so every page reuses the same answers.

export const ONLINE = new Set(['Active', 'Recently Active']);

export function useDeviceHealth() {
  const { data } = useQuery(CK.deviceHealth, () => api.getDeviceHealth(), { ttl: 60_000 });
  const devices = data?.data ?? [];
  const online = devices.filter((d) => d.is_active !== false && ONLINE.has(d.health_status));
  const tracked = devices.filter((d) => d.is_active !== false);
  const lastSeen = devices.reduce((max, d) => (d.last_seen && (!max || d.last_seen > max) ? d.last_seen : max), null);
  return { devices, online: online.length, total: tracked.length, lastSeen, loaded: Boolean(data) };
}

export function usePayrollState(month = currentMonth()) {
  const { data } = useQuery(CK.payrollSummary(month), () => api.getPayrollSummary(month), { ttl: 60_000 });
  const s = data?.summary;
  if (!s) return { month, label: null };
  const label = !s.total_employees ? 'Not computed'
    : s.draft_count ? 'Draft'
      : 'Finalised';
  return { month, label, drafts: s.draft_count || 0, total: s.total_employees || 0 };
}

export function useEmployeeCount() {
  const { data } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  return (data?.data ?? []).filter((e) => e.is_active !== false).length || null;
}
