import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, XCircle, Clock3, Pencil, Eye, X, Undo2 } from 'lucide-react';
import { StatusCell } from './StatusCell';
import { beforeJoining } from '../../lib/attendanceStatus';
import { Popover } from '../ui/Popover';
import { Tooltip } from '../ui/Tooltip';
import { Menu, useMenu } from '../ui/Menu';
import { EditAttendanceModal } from './EditAttendanceModal';
import { BulkPunchModal } from './BulkPunchModal';
import { STATUS_LEGEND, normaliseStatus } from '../../lib/attendanceStatus';
import { formatTime, formatDateLabel } from '../../lib/format';
import { api } from '../../lib/api';

const DAY_COL = 40;
const NAME_COL = 220;

export function AttendanceGrid({ 
  employees, 
  days, 
  devices,
  attendanceMap, 
  loading,
  onDataChanged,
  onOptimisticUpdate,
  className = ''
}) {
  const [hover, setHover] = useState({ visible: false, position: null, date: null, record: null });
  const hoverTimer = useRef(null);

  const menu = useMenu();
  const [menuTarget, setMenuTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [punchesView, setPunchesView] = useState({ open: false, position: null, punches: null, loading: false });

  // Bulk edit states
  const [selectedCells, setSelectedCells] = useState(new Set());
  const [lastSelected, setLastSelected] = useState(null);
  const [bulkPunchOpen, setBulkPunchOpen] = useState(false);
  const [isBulkMarking, setIsBulkMarking] = useState(false);

  const handleCellHoverStart = (e, day, record) => {
    const rect = e.currentTarget.getBoundingClientRect();
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      setHover({
        visible: true,
        position: { x: rect.left - 100, y: rect.bottom + 8, cellTop: rect.top },
        date: day.iso,
        record,
      });
    }, 100);
  };

  const handleCellHoverEnd = () => {
    clearTimeout(hoverTimer.current);
    setHover((h) => ({ ...h, visible: false }));
  };

  const handleCellClick = (e, employee, rowIdx, day, colIdx, record) => {
    setHover((h) => ({ ...h, visible: false }));
    const key = `${employee.enroll_number}:${day.iso}`;
    
    if (e.shiftKey && lastSelected) {
      const minRow = Math.min(lastSelected.rowIdx, rowIdx);
      const maxRow = Math.max(lastSelected.rowIdx, rowIdx);
      const minCol = Math.min(lastSelected.colIdx, colIdx);
      const maxCol = Math.max(lastSelected.colIdx, colIdx);
      
      const newSet = new Set(selectedCells);
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          newSet.add(`${employees[r].enroll_number}:${days[c].iso}`);
        }
      }
      setSelectedCells(newSet);
    } else if (e.metaKey || e.ctrlKey || selectedCells.size > 0) {
      const newSet = new Set(selectedCells);
      if (newSet.has(key)) newSet.delete(key);
      else newSet.add(key);
      setSelectedCells(newSet);
      if (newSet.size === 1 && !newSet.has(key)) {
        setLastSelected(null);
      } else {
        setLastSelected({ rowIdx, colIdx });
      }
    } else {
      setSelectedCells(new Set([key]));
      setLastSelected({ rowIdx, colIdx });
    }
  };

  const handleCellDoubleClick = (employee, day, record) => {
    setHover((h) => ({ ...h, visible: false }));
    setEditTarget({ employee, date: day.iso, record });
  };

  const handleCellContextMenu = (e, employee, day, record) => {
    e.preventDefault();
    setHover((h) => ({ ...h, visible: false }));
    setMenuTarget({ employee, date: day.iso, record });
    menu.openAt(e.clientX, e.clientY);
  };

  const getShiftTimes = (employee) => {
    let start = '09:00:00';
    let end = '18:00:00';
    if (employee?.primary_device_id && devices) {
      const dev = devices.find(d => d.id === employee.primary_device_id);
      if (dev?.shift_start) start = dev.shift_start;
      if (dev?.shift_end) end = dev.shift_end;
    }
    return { start, end };
  };

  const quickMark = async (status) => {
    if (!menuTarget) return;
    try {
      const { start, end } = getShiftTimes(menuTarget.employee);
      const recordUpdate = {
        status,
        in_time: status === 'absent' ? null : `${menuTarget.date}T${start}`,
        out_time: status === 'absent' ? null : `${menuTarget.date}T${end}`,
        total_hours: status === 'absent' ? 0 : status === 'half-day' ? 4 : 9,
        is_late: false,
      };

      onOptimisticUpdate?.([{
        enroll_number: menuTarget.employee.enroll_number,
        work_date: menuTarget.date,
        record: recordUpdate
      }]);

      await api.upsertDailyAttendance({
        enroll_number: menuTarget.employee.enroll_number,
        work_date: menuTarget.date,
        ...recordUpdate
      });
      onDataChanged?.(menuTarget.date);
    } catch {
      // silently ignore — a failed quick-mark just leaves the cell unchanged
    }
  };

  const handleBulkMark = async (status) => {
    if (selectedCells.size === 0) return;
    setIsBulkMarking(true);
    
    let firstDate = null;
    const optimisticUpdates = Array.from(selectedCells).map(key => {
      const [enroll_number, dateStr] = key.split(':');
      if (!firstDate) firstDate = dateStr;
      const employee = employees.find(e => e.enroll_number === Number(enroll_number));
      const { start, end } = getShiftTimes(employee);
      return {
        enroll_number: Number(enroll_number),
        work_date: dateStr,
        record: {
          status,
          in_time: status === 'absent' ? null : `${dateStr}T${start}`,
          out_time: status === 'absent' ? null : `${dateStr}T${end}`,
          total_hours: status === 'absent' ? 0 : status === 'half-day' ? 4 : 9,
          is_late: false,
        }
      };
    });

    onOptimisticUpdate?.(optimisticUpdates);

    const promises = optimisticUpdates.map(update => {
      return api.upsertDailyAttendance({
        enroll_number: update.enroll_number,
        work_date: update.work_date,
        ...update.record
      }).catch(() => null);
    });
    
    await Promise.all(promises);
    setIsBulkMarking(false);
    setSelectedCells(new Set());
    onDataChanged?.(firstDate);
  };

  const viewPunches = async () => {
    if (!menuTarget) return;
    const position = menu.position;
    setPunchesView({ open: true, position, punches: null, loading: true });
    try {
      const res = await api.getPunches({ enroll_number: menuTarget.employee.enroll_number, work_date: menuTarget.date });
      setPunchesView({ open: true, position, punches: res.data || [], loading: false });
    } catch {
      setPunchesView({ open: true, position, punches: [], loading: false });
    }
  };

  const handleRewind = async () => {
    if (!menuTarget) return;
    try {
      const { employee, date } = menuTarget;
      // Optimistically update with previous state for immediate visual feedback
      const lastState = menuTarget.record?.modification_history?.slice(-1)[0];
      if (lastState) {
        onOptimisticUpdate?.([{
          enroll_number: employee.enroll_number,
          work_date: date,
          record: {
            status: lastState.status,
            is_modified: menuTarget.record.modification_history.length > 1
          }
        }]);
      }

      await api.rewindAttendance({ enroll_number: employee.enroll_number, work_date: date });
      
      // Fetch fresh data for just this employee to ensure exact history state is restored
      const monthStr = date.slice(0, 7) + '-01';
      const res = await api.getEmployeeAttendance(employee.enroll_number, monthStr);
      
      const freshUpdates = (res.data || []).map(r => ({
        enroll_number: employee.enroll_number,
        work_date: r.work_date,
        record: r
      }));
      onOptimisticUpdate?.(freshUpdates);

      onDataChanged?.(date);
    } catch {
      // silently ignore
    }
  };

  // Stable handler object for memoised cells; always calls the latest handlers above.
  const latestHandlers = useRef({});
  latestHandlers.current = {
    click: handleCellClick, doubleClick: handleCellDoubleClick, contextMenu: handleCellContextMenu,
    hoverStart: handleCellHoverStart, hoverEnd: handleCellHoverEnd,
  };
  const cellHandlers = useMemo(() => ({
    click: (...a) => latestHandlers.current.click(...a),
    doubleClick: (...a) => latestHandlers.current.doubleClick(...a),
    contextMenu: (...a) => latestHandlers.current.contextMenu(...a),
    hoverStart: (...a) => latestHandlers.current.hoverStart(...a),
    hoverEnd: (...a) => latestHandlers.current.hoverEnd(...a),
  }), []);

  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-12 rounded-control bg-[var(--color-hairline)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (!employees.length) {
    return <div className="py-16 text-center text-[13px] text-ink-muted">No employees match these filters</div>;
  }

  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="flex items-center gap-4 mb-4 px-1 shrink-0">
        {STATUS_LEGEND.map((s) => (
          <div key={s.status} className="flex items-center gap-1.5 text-[12px] text-ink-secondary font-medium">
            <span style={s.swatchStyle} />
            {s.label}
          </div>
        ))}
        <div className="ml-auto text-[11.5px] text-ink-muted">Hover a cell to preview · click to edit · right-click for actions</div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto rounded-card border border-[var(--color-hairline)] relative">
        <table className="border-collapse" style={{ minWidth: NAME_COL + days.length * DAY_COL }}>
          <thead>
            <tr>
              <th
                className="sticky left-0 top-0 z-20 bg-[var(--color-surface-solid)] border-b border-r border-[var(--color-hairline)] text-left px-4 py-3"
                style={{ width: NAME_COL, minWidth: NAME_COL, maxWidth: NAME_COL, boxSizing: 'border-box' }}
              >
                <span className="text-[11.5px] font-medium text-ink-muted uppercase tracking-wide">Employee</span>
              </th>
              {days.map((day, i) => (
                <th
                  key={day.iso}
                  className="sticky top-0 z-10 bg-[var(--color-surface-solid)] border-b border-[var(--color-hairline)] text-center py-2"
                  style={{ width: DAY_COL, minWidth: DAY_COL, maxWidth: DAY_COL, boxSizing: 'border-box' }}
                >
                  <div className="h-3 text-[9px] text-ink-muted/70 font-medium uppercase tracking-wide">
                    {(i === 0 || day.dayNum === 1) && day.monthLabel}
                  </div>
                  <div className="text-[10px] text-ink-muted font-medium">{day.weekday[0]}</div>
                  <div className="text-[12px] text-ink-secondary font-medium tabular-nums">{day.dayNum}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {employees.map((employee, rowIdx) => {
              const empAttendance = attendanceMap[employee.enroll_number] || {};
              return (
                <tr
                  key={employee.id}
                  className="group/row">
                  <td
                    className="sticky left-0 z-10 bg-[var(--color-surface-solid)] group-hover/row:bg-[var(--color-paper)] border-r border-b border-[var(--color-hairline)] px-4 py-2.5 transition-colors"
                    style={{ width: NAME_COL, minWidth: NAME_COL, maxWidth: NAME_COL, boxSizing: 'border-box' }}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-full bg-sage-soft flex items-center justify-center text-[11px] font-serif text-sage shrink-0">
                        {employee.name?.[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-ink truncate">{employee.name}</div>
                        <div className="text-[11px] text-ink-muted truncate">{employee.department}</div>
                      </div>
                    </div>
                  </td>
                  {days.map((day, colIdx) => {
                    const record = empAttendance[day.iso];
                    const notJoined = !record && beforeJoining(employee, day.iso);
                    const cellKey = `${employee.enroll_number}:${day.iso}`;
                    const isSelected = selectedCells.has(cellKey);
                    
                    return (
                      <td
                        key={day.iso}
                        className="border-b border-[var(--color-hairline)] group-hover/row:bg-[var(--color-paper)] transition-colors"
                        style={{ width: DAY_COL, minWidth: DAY_COL, maxWidth: DAY_COL, height: 44, boxSizing: 'border-box' }}
                      >
                        <StatusCell
                          record={record}
                          isWeekend={day.isWeekend}
                          isFuture={day.isFuture}
                          notJoined={notJoined}
                          isSelected={isSelected}
                          employee={employee}
                          rowIdx={rowIdx}
                          day={day}
                          colIdx={colIdx}
                          handlers={cellHandlers}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Tooltip visible={hover.visible} position={hover.position} width={200}>
        {hover.record ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              {(() => {
                const ns = normaliseStatus(hover.record.status);
                if (ns === 'present')   return <CheckCircle2 size={13} style={{ color: 'var(--color-sage)' }} strokeWidth={2} />;
                if (ns === 'half-day') return <Clock3 size={13} style={{ color: 'color-mix(in oklab, var(--color-sage) 55%, var(--color-mauve))' }} strokeWidth={2} />;
                if (ns === 'absent')   return <XCircle size={13} style={{ color: 'var(--color-mauve)' }} strokeWidth={2} />;
                return null;
              })()}
              <span className="text-[12.5px] font-medium text-ink">{hover.record.status}</span>
            </div>
            <div className="text-[11.5px] text-ink-muted">{formatDateLabel(hover.date)}</div>
            {normaliseStatus(hover.record.status) !== 'absent' && (
              <div className="text-[12px] text-ink-secondary tabular-nums">
                {formatTime(hover.record.in_time)} — {formatTime(hover.record.out_time)}
                {hover.record.total_hours ? ` · ${hover.record.total_hours}h` : ''}
              </div>
            )}
            {hover.record.is_late && <div className="text-[11px] font-medium" style={{ color: 'var(--color-mauve)' }}>Late arrival</div>}
            {hover.record.is_modified && (
              <div className="mt-1 pt-1 border-t border-[var(--color-hairline)] text-[11px] font-medium" style={{ color: '#eab308' }}>
                Modified manually (History: {hover.record.modification_history?.length || 0})
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="text-[12.5px] font-medium text-ink">No record</div>
            <div className="text-[11.5px] text-ink-muted">{formatDateLabel(hover.date)}</div>
          </div>
        )}
      </Tooltip>

      <Menu
        open={menu.open}
        onClose={() => menu.setOpen(false)}
        position={menu.position}
        items={[
          { label: 'Mark present', icon: CheckCircle2, onClick: () => quickMark('present') },
          { label: 'Mark half-day', icon: Clock3, onClick: () => quickMark('half-day') },
          { label: 'Mark absent', icon: XCircle, onClick: () => quickMark('absent') },
          { type: 'separator' },
          {
            label: 'Edit details…',
            icon: Pencil,
            onClick: () => setEditTarget({ employee: menuTarget.employee, date: menuTarget.date, record: menuTarget.record }),
          },
          { label: 'View raw punches', icon: Eye, onClick: viewPunches },
          ...(menuTarget?.record?.is_modified && menuTarget?.record?.modification_history?.length > 0 ? [
            { type: 'separator' },
            { label: 'Rewind modification', icon: Undo2, onClick: handleRewind }
          ] : [])
        ]}
      />

      <Popover
        open={punchesView.open}
        onClose={() => setPunchesView((p) => ({ ...p, open: false }))}
        position={punchesView.position}
        width={240}
      >
        <div className="text-[12.5px] font-medium text-ink mb-2">Raw punches</div>
        {punchesView.loading ? (
          <div className="text-[12px] text-ink-muted">Loading…</div>
        ) : !punchesView.punches?.length ? (
          <div className="text-[12px] text-ink-muted">No punch events recorded for this day</div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            {punchesView.punches.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-[12.5px]">
                <span className="text-ink-secondary tabular-nums">{formatTime(p.punch_time)}</span>
                <span className="text-ink-muted text-[11px]">{p.source}</span>
              </div>
            ))}
          </div>
        )}
      </Popover>

      <EditAttendanceModal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        employee={editTarget?.employee}
        date={editTarget?.date}
        existingRecord={editTarget?.record}
        onSaved={(updatedRecord) => {
          if (updatedRecord) {
            onOptimisticUpdate?.([{
              enroll_number: editTarget.employee.enroll_number,
              work_date: editTarget.date,
              record: updatedRecord
            }]);
          }
          onDataChanged?.(editTarget.date);
        }}
      />

        {selectedCells.size > 0 && (
          <div
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4 bg-[var(--color-surface-solid)] shadow-[0_8px_30px_rgb(0,0,0,0.12)] border border-[var(--color-hairline-strong)] px-5 py-3 rounded-full">
            <div className="text-[13.5px] font-medium text-ink">
              {selectedCells.size} cell{selectedCells.size > 1 ? 's' : ''} selected
            </div>
            <div className="w-px h-5 bg-[var(--color-hairline-strong)]" />
            <div className={`flex items-center gap-1.5 ${isBulkMarking ? 'opacity-50 pointer-events-none' : ''}`}>
              <button
                onClick={() => handleBulkMark('present')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-[var(--color-paper)] text-[12.5px] font-medium transition-colors"
                style={{ color: 'var(--color-sage)' }}
              >
                <CheckCircle2 size={15} /> Present
              </button>
              <button
                onClick={() => handleBulkMark('half-day')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-[var(--color-paper)] text-[12.5px] font-medium transition-colors"
                style={{ color: 'color-mix(in oklab, var(--color-sage) 55%, var(--color-mauve))' }}
              >
                <Clock3 size={15} /> Half-day
              </button>
              <button
                onClick={() => handleBulkMark('absent')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-[var(--color-paper)] text-[12.5px] font-medium transition-colors"
                style={{ color: 'var(--color-mauve)' }}
              >
                <XCircle size={15} /> Absent
              </button>
              <button
                onClick={() => setBulkPunchOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-[var(--color-paper)] text-[12.5px] font-medium transition-colors text-ink-secondary"
              >
                <Pencil size={15} /> Manual
              </button>
            </div>
            <div className="w-px h-5 bg-[var(--color-hairline-strong)]" />
            <button
              onClick={() => setSelectedCells(new Set())}
              className="p-1.5 hover:bg-[var(--color-paper)] rounded-full text-ink-muted transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        )}

      <BulkPunchModal
        open={bulkPunchOpen}
        onClose={() => setBulkPunchOpen(false)}
        selectedCells={selectedCells}
        onSaved={() => {
          const firstDate = Array.from(selectedCells)[0]?.split(':')[1];
          setSelectedCells(new Set());
          onDataChanged?.(firstDate);
        }}
      />
    </div>
  );
}
