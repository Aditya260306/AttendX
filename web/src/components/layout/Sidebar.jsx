import { NavLink, useLocation } from 'react-router-dom';
import { useAuth, signOut } from '../../auth/AuthProvider';
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Cpu,
  Wallet,
  BarChart3,
  Settings,
  LogOut,
} from 'lucide-react';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/attendance', label: 'Attendance', icon: CalendarDays },
  { to: '/employees', label: 'Employees', icon: Users },
  { to: '/devices', label: 'Devices', icon: Cpu },
  { to: '/payroll', label: 'Payroll', icon: Wallet },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const location = useLocation();
  const { session } = useAuth();

  return (
    <aside className="w-60 shrink-0 h-full flex flex-col border-r border-[var(--color-hairline)]">
      <div className="h-16 flex items-center gap-2.5 px-6">
        <span className="font-serif text-[19px] text-ink tracking-[-0.01em]">AttendX</span>
      </div>

      <nav className="flex-1 px-3 py-2 flex flex-col gap-0.5">
        {NAV.map(({ to, label, icon: Icon, end }) => {
          const isActive = end ? location.pathname === to : location.pathname.startsWith(to);
          return (
            <NavLink key={to} to={to} end={end}>
              <span
                className={`flex items-center gap-2.5 px-3 h-9 rounded-control text-[13.5px] font-medium transition-colors ${
                  isActive ? 'bg-[var(--color-hairline)] text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon size={16} strokeWidth={1.5} className={isActive ? 'text-sage' : ''} />
                {label}
              </span>
            </NavLink>
          );
        })}
      </nav>

      <div className="px-3 pb-4 pt-2 border-t border-[var(--color-hairline)] flex items-center gap-2">
        <div className="min-w-0 flex-1 text-[12px] text-ink-muted truncate" title={session?.user?.email}>{session?.user?.email}</div>
        <button type="button" onClick={signOut} title="Sign out" className="h-8 px-2 rounded-control text-[12.5px] text-ink-secondary hover:bg-[var(--color-hairline)] flex items-center gap-1.5">
          <LogOut size={14} strokeWidth={1.75} /> Sign out
        </button>
      </div>

    </aside>
  );
}
