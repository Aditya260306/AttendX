import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, User, Copy, Pencil, LockOpen, ChevronDown } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Menu, useMenu } from '../ui/Menu';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EditPayrollModal } from './EditPayrollModal';
import { SalarySlipBreakdown } from './SalarySlipBreakdown';
import { formatCurrency, formatNumber } from '../../lib/format';
import { api } from '../../lib/api';

export function PayrollTable({ rows, loading, selected, onToggleSelect, onToggleAll, onRefresh, onRowClick }) {
  const navigate = useNavigate();
  const menu = useMenu();

  // Right-click menu
  const [menuTarget, setMenuTarget] = useState(null);

  // Edit modal
  const [editTarget, setEditTarget] = useState(null); // null = closed

  // Unlock confirm
  const [unlockTarget, setUnlockTarget] = useState(null); // null = closed
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState(null);

  // Inline expansion
  const [expandedIds, setExpandedIds] = useState(new Set());

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  /* ── context menu ─────────────────────────────────────────── */
  const handleContextMenu = (e, row) => {
    e.preventDefault();
    setMenuTarget(row);
    menu.openAt(e.clientX, e.clientY);
  };

  const buildMenuItems = (row) => {
    if (!row) return [];
    const items = [
      { label: 'View daily ledger', icon: Eye, onClick: () => onRowClick(row) },
      { label: 'View employee profile', icon: User, onClick: () => navigate(`/employees/${row.employee_id}`) },
      {
        label: 'Copy net pay',
        icon: Copy,
        onClick: () => navigator.clipboard?.writeText(formatCurrency(row.net_pay)),
      },
    ];

    if (!row.locked) {
      items.push({
        label: 'Edit breakdown',
        icon: Pencil,
        onClick: () => setEditTarget(row),
      });
    } else {
      items.push({
        label: 'Unlock record',
        icon: LockOpen,
        onClick: () => setUnlockTarget(row),
      });
    }

    return items;
  };

  /* ── unlock handler ───────────────────────────────────────── */
  const handleUnlock = async () => {
    if (!unlockTarget) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      await api.unlockPayroll(unlockTarget.id);
      setUnlockTarget(null);
      onRefresh?.();
    } catch (e) {
      setUnlockError(e.message);
    } finally {
      setUnlocking(false);
    }
  };

  /* ── after a successful edit save ────────────────────────── */
  const handleEditSaved = (rowId) => {
    onRefresh?.();
  };

  const toggleRow = (id, e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  /* ── loading skeleton ─────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-14 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="py-16 text-center text-[13px] text-ink-muted">
        No payroll records for this month yet — compute payroll to generate them.
      </div>
    );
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
              <th className="text-center py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Days</th>
              <th className="text-right py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Overtime</th>
              <th className="text-right py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Earnings</th>
              <th className="text-right py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Net pay</th>
              <th className="text-left py-3 pr-3 text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              return (
                <Fragment key={row.id}>
                  <tr
                    onContextMenu={(e) => handleContextMenu(e, row)}
                    onClick={(e) => {
                      if (onRowClick) onRowClick(row);
                      toggleRow(row.id, e);
                    }}
                    className="border-b border-[var(--color-hairline)] last:border-0 hover:bg-[var(--color-paper)] transition-colors cursor-pointer">
                    <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        onChange={() => onToggleSelect(row.id)}
                        className="w-4 h-4 accent-[var(--color-sage)]"
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-sage-soft flex items-center justify-center text-[11px] font-serif text-sage shrink-0">
                          {row.employee?.name?.[0]?.toUpperCase() || '?'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium text-ink truncate">{row.employee?.name || 'Unknown'}</div>
                          <div className="text-[11.5px] text-ink-muted truncate">{row.employee?.department || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-[12.5px] text-ink-secondary text-center tabular-nums">
                      {row.days_attended}P · {row.days_half}H · {row.days_absent}A
                    </td>
                    <td className="py-2.5 pr-3 text-[13px] text-ink-secondary text-right tabular-nums">
                      {row.overtime_hours > 0 ? `${formatNumber(row.overtime_hours)}h` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-[13px] text-ink text-right tabular-nums">{formatCurrency(row.total_earnings)}</td>
                    <td className="py-2.5 pr-3 text-[13.5px] font-serif text-ink text-right tabular-nums">{formatCurrency(row.net_pay)}</td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <Badge status={row.status === 'finalized' ? 'good' : 'attention'}>
                          {row.status === 'finalized' ? 'Finalized' : 'Draft'}
                        </Badge>
                        {/* Quick-action icons — visible on the row itself */}
                        {!row.locked && (
                          <button
                            title="Edit breakdown"
                            onClick={(e) => { e.stopPropagation(); setEditTarget(row); }}
                            className="w-6 h-6 flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-[var(--color-hairline)] transition-colors"
                          >
                            <Pencil size={12} strokeWidth={1.75} />
                          </button>
                        )}
                        <button
                          onClick={(e) => toggleRow(row.id, e)}
                          className="w-6 h-6 flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-[var(--color-hairline)] transition-colors ml-2"
                        >
                          <ChevronDown size={14} className={`transition-transform ${expandedIds.has(row.id) ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </td>
                  </tr>
                    {expandedIds.has(row.id) && (
                      <tr
                        className="overflow-hidden bg-[var(--color-paper)]">
                        <td colSpan={7} className="p-0 border-b border-[var(--color-hairline)]">
                          <div className="px-6 py-4">
                            <SalarySlipBreakdown
                              slip={row}
                              loading={false}
                              locked={row.locked}
                              onEdit={() => setEditTarget(row)}
                              onUnlock={() => setUnlockTarget(row)}
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Right-click context menu */}
      <Menu
        open={menu.open}
        onClose={() => menu.setOpen(false)}
        position={menu.position}
        items={buildMenuItems(menuTarget)}
      />

      {/* Edit modal */}
      <EditPayrollModal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        row={editTarget}
        onSaved={() => handleEditSaved(editTarget?.id)}
      />

      {/* Unlock confirm dialog */}
      <ConfirmDialog
        open={!!unlockTarget}
        onClose={() => { setUnlockTarget(null); setUnlockError(null); }}
        title="Unlock payroll record?"
        message={`This will revert ${unlockTarget?.employee?.name ?? 'this record'}'s payroll back to Draft status so it can be edited or recomputed. The finalization timestamp and approver will be cleared.`}
        confirmLabel="Unlock"
        danger
        loading={unlocking}
        onConfirm={handleUnlock}
      />
    </>
  );
}
