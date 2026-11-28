import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, Pencil, UserX, UserCheck, Trash2 } from 'lucide-react';
import { EmployeeCard } from './EmployeeCard';
import { Menu, useMenu } from '../ui/Menu';

export function EmployeesGrid({ employees, loading, selected, onToggleSelect, onEdit, onToggleActive, onDelete }) {
  const navigate = useNavigate();
  const menu = useMenu();
  const [menuTarget, setMenuTarget] = useState(null);

  const openMenu = (e, employee) => {
    setMenuTarget(employee);
    menu.openAt(e.clientX, e.clientY);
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

  if (!employees.length) {
    return <div className="py-16 text-center text-[13px] text-ink-muted">No employees match these filters</div>;
  }

  return (
    <>
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {employees.map((employee) => (
          <EmployeeCard
            key={employee.id}
            employee={employee}
            selected={selected.has(employee.id)}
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
        items={
          menuTarget
            ? [
                { label: 'View profile', icon: Eye, onClick: () => navigate(`/employees/${menuTarget.id}`) },
                { label: 'Edit details', icon: Pencil, onClick: () => onEdit(menuTarget) },
                { type: 'separator' },
                menuTarget.is_active
                  ? { label: 'Deactivate', icon: UserX, onClick: () => onToggleActive(menuTarget) }
                  : { label: 'Activate', icon: UserCheck, onClick: () => onToggleActive(menuTarget) },
                { label: 'Delete employee', icon: Trash2, danger: true, onClick: () => onDelete(menuTarget) },
              ]
            : []
        }
      />
    </>
  );
}
