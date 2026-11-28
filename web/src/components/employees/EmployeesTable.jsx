import { useNavigate } from 'react-router-dom';
import { Eye, Pencil, UserX, UserCheck, Trash2 } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Menu, useMenu } from '../ui/Menu';
import { formatCurrency } from '../../lib/format';
import { useState } from 'react';

export function EmployeesTable({ employees, loading, selected, onToggleSelect, onToggleAll, onEdit, onToggleActive, onDelete }) {
  const navigate = useNavigate();
  const menu = useMenu();
  const [menuTarget, setMenuTarget] = useState(null);

  const allSelected = employees.length > 0 && employees.every((e) => selected.has(e.id));

  const handleContextMenu = (e, employee) => {
    e.preventDefault();
    setMenuTarget(employee);
    menu.openAt(e.clientX, e.clientY);
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-14 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!employees.length) {
    return <div className="py-16 text-center text-[13px] text-ink-muted">No employees match these filters</div>;
  }

  return (
    <>
      <div className="rounded-card border border-[var(--color-hairline)] overflow-hidden">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[var(--color-hairline)] bg-[var(--color-paper)]">
              <th className="w-11 py-3 pl-4">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => onToggleAll(e.target.checked)}
                  className="w-4 h-4 accent-[var(--color-sage)]"
                />
              </th>
              <th className="text-left py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Employee</th>
              <th className="text-left py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Department</th>
              <th className="text-left py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Designation</th>
              <th className="text-left py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Type</th>
              <th className="text-right py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Base salary</th>
              <th className="text-left py-3 pr-4 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Status</th>
            </tr>
          </thead>
          <tbody>
            {employees.map((employee) => (
              <tr
                key={employee.id}
                onContextMenu={(e) => handleContextMenu(e, employee)}
                onClick={() => navigate(`/employees/${employee.id}`)}
                className="border-b border-[var(--color-hairline)] last:border-0 hover:bg-[var(--color-paper)] transition-colors cursor-pointer">
                <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selected.has(employee.id)}
                    onChange={() => onToggleSelect(employee.id)}
                    className="w-4 h-4 accent-[var(--color-sage)]"
                  />
                </td>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-sage-soft flex items-center justify-center text-[11px] font-serif text-sage shrink-0">
                      {employee.name?.[0]?.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-ink truncate">{employee.name}</div>
                      <div className="text-[11.5px] text-ink-muted truncate">#{employee.enroll_number}</div>
                    </div>
                  </div>
                </td>
                <td className="py-2.5 pr-3 text-[13px] text-ink-secondary">{employee.department || '—'}</td>
                <td className="py-2.5 pr-3 text-[13px] text-ink-secondary">{employee.designation || '—'}</td>
                <td className="py-2.5 pr-3 text-[13px] text-ink-secondary capitalize">{employee.employment_type}</td>
                <td className="py-2.5 pr-3 text-[13px] text-ink text-right tabular-nums">{formatCurrency(employee.base_salary)}</td>
                <td className="py-2.5 pr-4">
                  <Badge status={employee.is_active ? 'good' : 'neutral'}>{employee.is_active ? 'Active' : 'Inactive'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
