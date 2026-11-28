import { MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { IconButton } from '../ui/Button';
import { formatCurrency } from '../../lib/format';

export function EmployeeCard({ employee, selected, onToggleSelect, onContextMenu, onMenuButton }) {
  const navigate = useNavigate();

  return (
    <div>
      <Card
        hoverable
        onClick={() => navigate(`/employees/${employee.id}`)}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e, employee);
        }}
        className={`p-5 transition-colors ${selected ? 'ring-2 ring-sage' : ''} ${!employee.is_active ? 'opacity-60' : ''}`}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <input
              type="checkbox"
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(employee.id)}
              className="w-4 h-4 mt-0.5 accent-[var(--color-sage)] shrink-0"
            />
            <div className="w-9 h-9 rounded-full bg-sage-soft flex items-center justify-center text-[13px] font-serif text-sage shrink-0">
              {employee.name?.[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-ink truncate">{employee.name}</div>
              <div className="text-[11.5px] text-ink-muted truncate">#{employee.enroll_number}</div>
            </div>
          </div>
          <IconButton
            icon={MoreHorizontal}
            size={30}
            onClick={(e) => {
              e.stopPropagation();
              onMenuButton(e, employee);
            }}
          />
        </div>

        <div className="flex items-center justify-between mb-3">
          <Badge status={employee.is_active ? 'good' : 'neutral'}>{employee.is_active ? 'Active' : 'Inactive'}</Badge>
          <span className="text-[11px] text-ink-muted capitalize">{employee.employment_type}</span>
        </div>

        <div className="flex flex-col gap-1 text-[12px] text-ink-secondary border-t border-[var(--color-hairline)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Department</span>
            <span className="truncate max-w-[140px]">{employee.department || '—'}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Base salary</span>
            <span className="font-serif text-ink tabular-nums">{formatCurrency(employee.base_salary)}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
