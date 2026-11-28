import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { springBouncy, springSoft } from '../../lib/motion';
import { Icon } from '../ui/Icon';
import { Menu, useContextMenu } from '../ui/Menu';
import { useShell } from './ShellContext';
import { useDeviceHealth, useEmployeeCount } from './useShellData';

function Item({ to, icon, label, count, end, collapsed }) {
  return (
    <NavLink
      to={to}
      end={end}
      title={collapsed ? label : undefined}
      className={({ isActive }) => `relative flex items-center gap-2 h-8 rounded-control text-body font-medium
        ${collapsed ? 'justify-center px-0' : 'px-2'}
        ${isActive ? 'text-text' : 'text-text hover:bg-hover'}`}
    >
      {({ isActive }) => (
        <>
          {/* The highlight slides between items instead of jumping */}
          {isActive && <motion.span layoutId="nav-active" transition={springBouncy} className="absolute inset-0 rounded-control bg-selected" />}
          <Icon name={icon} size={20} className="relative" />
          {!collapsed && <span className="relative flex-1 truncate">{label}</span>}
          {!collapsed && count != null && <span className="relative text-caption text-text-tertiary tabular-nums">{count}</span>}
        </>
      )}
    </NavLink>
  );
}

export function NavPane() {
  const { navCollapsed: collapsed, narrow, setNavPinnedCollapsed, ribbonCollapsed, setRibbonCollapsed } = useShell();
  const viewMenu = useContextMenu();
  const employees = useEmployeeCount();
  const { total: devices } = useDeviceHealth();
  return (
    <motion.nav
      data-shell-chrome
      aria-label="Main"
      onContextMenu={(event) => viewMenu.openFor(event, [
        ...(!narrow ? [{ label: collapsed ? 'Expand navigation' : 'Collapse navigation', icon: 'list', onClick: () => setNavPinnedCollapsed(!collapsed) }] : []),
        { label: ribbonCollapsed ? 'Expand ribbon' : 'Collapse ribbon', icon: 'panelright', onClick: () => setRibbonCollapsed(!ribbonCollapsed) },
      ])}
      initial={false}
      animate={{ width: collapsed ? 52 : 200 }}
      transition={springSoft}
      className="shrink-0 h-full flex flex-col gap-0.5 py-2.5 px-2 bg-surface border-r border-border overflow-hidden"
    >
      <Item to="/" end icon="home" label="Home" collapsed={collapsed} />
      <Item to="/attendance" icon="calendar-check" label="Attendance" collapsed={collapsed} />
      <Item to="/employees" icon="customers" label="Employees" count={employees} collapsed={collapsed} />
      <Item to="/devices" icon="device" label="Devices" count={devices || null} collapsed={collapsed} />
      <Item to="/payroll" icon="rupee" label="Payroll" collapsed={collapsed} />
      <div className="flex-1" />
      <Item to="/settings" icon="settings" label="Settings" collapsed={collapsed} />
      <Menu {...viewMenu.menuProps} />
    </motion.nav>
  );
}
