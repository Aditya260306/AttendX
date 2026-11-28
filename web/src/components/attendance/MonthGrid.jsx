import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { springSnappy } from '../../lib/motion';
import { Tag } from '../ui/Tag';
import { Menu, useMenu } from '../ui/Menu';
import { CODES, dayCode, rowTotals } from '../../lib/attendanceCodes';
import { api } from '../../lib/api';

// Excel-like attendance grid (Figma "Attendance — month").
// Click a day → punch popover · Ctrl/Shift-click → select several · right-click → actions
// Keyboard: arrows move · Enter edits · P / H / A mark the day · Esc clears.

const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : null);
const keyOf = (enroll, iso) => `${enroll}:${iso}`;
const TONE = { P: 'success', L: 'warning', H: 'info', A: 'danger', LV: 'brand', HO: 'brand', W: 'neutral', '–': 'neutral', '': 'neutral' };

const DayCell = memo(function DayCell({ code, modified, selected, week, record, rowIdx, colIdx, onPointer }) {
  const style = CODES[code] || CODES[''];
  const first = useRef(code);
  const changed = first.current !== code; // re-keyed below, so the pop plays once per change
  return (
    <td className="p-0 text-center align-middle border-b border-border">
      <button
        type="button"
        data-cell={`${rowIdx}:${colIdx}`}
        tabIndex={-1}
        onMouseDown={(e) => onPointer(e, rowIdx, colIdx, 'down')}
        onDoubleClick={(e) => onPointer(e, rowIdx, colIdx, 'double')}
        onContextMenu={(e) => onPointer(e, rowIdx, colIdx, 'context')}
        key={changed ? code : 'initial'}
        className={`chip-hover relative mx-auto flex flex-col items-center justify-center gap-0.5 rounded-[4px] outline-none ${changed ? 'animate-pop' : ''}
          ${week ? 'w-[84px] h-[34px]' : 'size-[22px]'}
          ${selected ? 'ring-2 ring-brand ring-offset-1 ring-offset-surface' : 'hover:ring-1 hover:ring-border-strong'}
          ${week ? '' : style.chip}`}
      >
        {week ? (
          <>
            <span className={`inline-flex items-center justify-center h-4 min-w-5 px-1 rounded-[3px] text-caption font-semibold ${style.chip}`}>{code || ' '}</span>
            {record?.in_time && <span className="text-caption text-text-secondary tabular-nums leading-3">{hhmm(record.in_time)}–{hhmm(record.out_time) || '…'}</span>}
          </>
        ) : (
          <span className="text-caption font-semibold leading-none">{code}</span>
        )}
        {modified && <span className="absolute top-0.5 right-0.5 size-1 rounded-full bg-warning" title="Edited by hand" />}
      </button>
    </td>
  );
});

function DayPopover({ cell, anchor, rules, devices, onClose, onEdit, onMark, onDiscardOt, onRewind }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  const [punches, setPunches] = useState(null);
  const statusMenu = useMenu();
  const { employee, day, record, code } = cell;

  useLayoutEffect(() => {
    const w = ref.current?.offsetWidth || 260;
    const h = ref.current?.offsetHeight || 180;
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = anchor.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, anchor.top - h - 6) : below;
    setPos({ left, top });
  }, [anchor, punches]);

  useEffect(() => {
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('[role=menu]')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape' && !statusMenu.open) onClose(); };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown));
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [onClose, statusMenu.open]);

  const showPunches = async () => {
    setPunches('loading');
    try {
      const res = await api.getPunches({ enroll_number: employee.enroll_number, work_date: day.iso });
      setPunches([...(res.data || [])].sort((a, b) => String(a.punch_time).localeCompare(String(b.punch_time))));
    } catch { setPunches([]); }
  };

  const device = devices.find((d) => d.id === employee.primary_device_id);
  const hours = Number(record?.total_hours) || 0;
  const threshold = Number(rules?.working_hours_per_day) > 0 ? Number(rules.working_hours_per_day) : 8;
  const ot = employee.overtime_eligible !== false && record?.out_time && hours > threshold ? hours - threshold : 0;
  const dateLabel = new Date(`${day.iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const label = record?.in_time && !record?.out_time && (code === 'P' || code === 'L') ? 'No out-punch' : CODES[code]?.label || 'No record';
  const canEdit = code !== '–' && !day.isFuture;
  const history = record?.modification_history || [];

  return (
    <motion.div ref={ref} role="dialog" aria-label={`${employee.name}, ${dateLabel}`}
      style={{ ...pos, transformOrigin: pos.top < anchor.top ? 'bottom center' : 'top center' }}
      initial={{ opacity: 0, scale: 0.94, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={springSnappy}
      className="fixed z-50 w-[264px] bg-surface border border-border rounded-card shadow-[0_8px_24px_rgba(0,0,0,0.14)]">
      <div className="flex items-start justify-between gap-2 px-3.5 pt-3 pb-2.5 border-b border-border">
        <div className="min-w-0">
          <div className="text-body font-semibold truncate">{employee.name}</div>
          <div className="text-caption text-text-tertiary truncate">{dateLabel}{device ? ` · ${device.name}` : ''}</div>
        </div>
        {code && <Tag tone={TONE[code]}>{label}</Tag>}
      </div>

      <div className="px-3.5 py-2.5 flex flex-col gap-1.5">
        {record?.in_time ? (
          <>
            <div className="flex items-center gap-2.5"><span className="w-9 text-center rounded bg-info-bg text-info text-caption font-semibold">IN</span><span className="text-title tabular-nums">{hhmm(record.in_time)}</span>
              {record.is_late && record.late_by_mins ? <span className="text-caption text-warning">{record.late_by_mins} min late</span> : null}</div>
            <div className="flex items-center gap-2.5"><span className="w-9 text-center rounded bg-pressed text-text-secondary text-caption font-semibold">OUT</span><span className="text-title tabular-nums">{hhmm(record.out_time) || '—'}</span></div>
            {hours > 0 && record.out_time && (
              <div className="text-caption text-text-secondary pt-0.5">
                {hours.toFixed(1)} h worked{ot > 0 ? (record.discard_overtime ? ' · overtime not counted' : ` · ${ot.toFixed(1)} h overtime`) : ''}
              </div>
            )}
          </>
        ) : (
          <div className="text-body text-text-secondary py-1">
            {code === '–' ? 'Not joined yet on this day.' : day.isFuture ? 'This day hasn’t happened yet.' : 'No punches recorded.'}
          </div>
        )}
        {record?.is_modified && <div className="text-caption text-warning">Edited by hand{history.length ? ` · ${history.length} change${history.length === 1 ? '' : 's'}` : ''}</div>}

        {Array.isArray(punches) && (
          <div className="mt-1 pt-1.5 border-t border-border">
            <div className="text-caption font-semibold text-text-tertiary uppercase tracking-[0.06em] mb-1">Raw punches</div>
            {!punches.length ? <div className="text-caption text-text-tertiary">None on the device for this day</div>
              : <div className="flex flex-wrap gap-1">{punches.map((p) => <span key={p.id} className="px-1.5 rounded bg-input text-caption tabular-nums">{hhmm(p.punch_time)}</span>)}</div>}
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 border-t border-border text-body font-medium">
          <button type="button" className="text-link hover:underline" onClick={onEdit}>Edit punches</button>
          <button type="button" className="text-link hover:underline" ref={statusMenu.triggerRef} onClick={statusMenu.openFromTrigger}>Change status</button>
          {ot > 0 && <button type="button" className="text-link hover:underline" onClick={onDiscardOt}>{record.discard_overtime ? 'Count OT' : 'Discard OT'}</button>}
          {punches === null && record?.in_time && <button type="button" className="text-link hover:underline" onClick={showPunches}>Raw punches</button>}
          {punches === 'loading' && <span className="text-text-tertiary">Loading…</span>}
          {record?.is_modified && history.length > 0 && <button type="button" className="text-link hover:underline" onClick={onRewind}>Undo edit</button>}
        </div>
      )}

      <Menu
        open={statusMenu.open}
        onClose={() => statusMenu.setOpen(false)}
        position={statusMenu.position}
        width={170}
        items={[
          { label: 'Present', icon: 'check', shortcut: 'P', onClick: () => onMark('present') },
          { label: 'Half-day', icon: 'half-day', shortcut: 'H', onClick: () => onMark('half-day') },
          { label: 'Absent', icon: 'calendar-x', shortcut: 'A', onClick: () => onMark('absent') },
        ]}
      />
    </motion.div>
  );
}

/**
 * Props
 *  employees, days, attendanceMap {enroll: {iso: record}}, devices, rules, loading, week
 *  selected: Set of "enroll:iso" · onSelectionChange(Set)
 *  onEdit({employee, date, record}) · onMark(cells[{employee, iso, record}], status)
 *  onDiscardOt(cell) · onRewind(cell)
 */
export function MonthGrid({
  employees, days, attendanceMap, devices = [], rules, loading, week = false,
  selected, onSelectionChange, onEdit, onMark, onDiscardOt, onRewind, className = '',
}) {
  const wrapRef = useRef(null);
  const [cursor, setCursor] = useState(null); // { row, col } — keyboard/selection anchor
  const [popover, setPopover] = useState(null); // { row, col, anchor }
  const menu = useMenu();
  const [menuCells, setMenuCells] = useState([]);

  // Codes for every visible cell, computed once per data change.
  const grid = useMemo(() => employees.map((employee) => {
    const recs = attendanceMap[employee.enroll_number] || {};
    const codes = days.map((day) => dayCode(recs[day.iso], day, employee));
    return { employee, recs, codes, totals: rowTotals(codes) };
  }), [employees, days, attendanceMap]);

  const cellAt = (row, col) => {
    const r = grid[row]; const day = days[col];
    if (!r || !day) return null;
    return { employee: r.employee, day, iso: day.iso, record: r.recs[day.iso] || null, code: r.codes[col] };
  };
  const markable = (c) => c && c.code !== '–' && !c.day.isFuture;

  // Memoised cells call through this ref, so they always use the latest state.
  const pointerRef = useRef();
  pointerRef.current = (e, row, col, type) => {
    const c = cellAt(row, col);
    if (!c) return;
    const key = keyOf(c.employee.enroll_number, c.iso);
    wrapRef.current?.focus({ preventScroll: true });
    if (type === 'context') {
      e.preventDefault();
      const inSel = selected.has(key);
      const cells = inSel ? [...selected].map((k) => {
        const [en, iso] = k.split(':');
        const ri = grid.findIndex((g) => String(g.employee.enroll_number) === en);
        const ci = days.findIndex((d) => d.iso === iso);
        return cellAt(ri, ci);
      }).filter(markable) : [c].filter(markable);
      if (!inSel) { onSelectionChange(new Set([key])); setCursor({ row, col }); }
      setPopover(null);
      setMenuCells(cells);
      menu.openAt(e.clientX, e.clientY);
      return;
    }
    if (type === 'double') { if (markable(c)) { setPopover(null); onEdit({ employee: c.employee, date: c.iso, record: c.record }); } return; }
    if (e.button !== 0) return;
    if (e.shiftKey && cursor) {
      const next = new Set();
      for (let r = Math.min(cursor.row, row); r <= Math.max(cursor.row, row); r++) {
        for (let k = Math.min(cursor.col, col); k <= Math.max(cursor.col, col); k++) {
          const cc = cellAt(r, k);
          if (markable(cc)) next.add(keyOf(cc.employee.enroll_number, cc.iso));
        }
      }
      onSelectionChange(next);
      setPopover(null);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(key)) next.delete(key); else next.add(key);
      onSelectionChange(next);
      setCursor({ row, col });
      setPopover(null);
      return;
    }
    onSelectionChange(new Set([key]));
    setCursor({ row, col });
    const rect = e.currentTarget.getBoundingClientRect();
    setPopover((p) => (p && p.row === row && p.col === col ? null : { row, col, anchor: rect }));
  };
  const onPointer = useMemo(() => (...a) => pointerRef.current(...a), []);

  // Close the popover when the data under it changes shape (filters, month).
  useEffect(() => { setPopover(null); setCursor(null); }, [employees, days]);

  const moveTo = (row, col) => {
    const r = Math.max(0, Math.min(grid.length - 1, row));
    const k = Math.max(0, Math.min(days.length - 1, col));
    const c = cellAt(r, k);
    if (!c) return;
    setCursor({ row: r, col: k });
    onSelectionChange(new Set([keyOf(c.employee.enroll_number, c.iso)]));
    setPopover(null);
    wrapRef.current?.querySelector(`[data-cell="${r}:${k}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onKeyDown = (e) => {
    if (menu.open) return;
    if (e.key === 'Escape') { setPopover(null); onSelectionChange(new Set()); return; }
    if (!cursor) { if (e.key.startsWith('Arrow') && grid.length) { e.preventDefault(); moveTo(0, 0); } return; }
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) { e.preventDefault(); moveTo(cursor.row + step[0], cursor.col + step[1]); return; }
    const c = cellAt(cursor.row, cursor.col);
    if (e.key === 'Enter' && markable(c)) { e.preventDefault(); setPopover(null); onEdit({ employee: c.employee, date: c.iso, record: c.record }); return; }
    if (e.key === ' ') {
      e.preventDefault();
      const el = wrapRef.current?.querySelector(`[data-cell="${cursor.row}:${cursor.col}"]`);
      if (el) setPopover((p) => (p ? null : { row: cursor.row, col: cursor.col, anchor: el.getBoundingClientRect() }));
      return;
    }
    const status = { p: 'present', h: 'half-day', a: 'absent' }[e.key.toLowerCase()];
    if (status && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const cells = [...selected].map((k) => {
        const [en, iso] = k.split(':');
        return cellAt(grid.findIndex((g) => String(g.employee.enroll_number) === en), days.findIndex((d) => d.iso === iso));
      }).filter(markable);
      if (cells.length) { e.preventDefault(); setPopover(null); onMark(cells, status); }
    }
  };

  // Close the popover on scroll — it is anchored to a cell position.
  const onScroll = () => { if (popover) setPopover(null); };

  if (loading && !employees.length) {
    return (
      <div className={`rounded-card border border-border p-3 flex flex-col gap-2 ${className}`}>
        {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-7 rounded bg-hover animate-pulse" />)}
      </div>
    );
  }
  if (!employees.length) {
    return <div className={`rounded-card border border-border py-16 text-center text-body text-text-tertiary ${className}`}>No employees match these filters</div>;
  }

  const today = new Date(); const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const selectedRows = new Set([...selected].map((k) => k.split(':')[0]));
  const pop = popover && cellAt(popover.row, popover.col);
  const colW = week ? 92 : 28;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onScroll={onScroll}
      aria-label="Attendance grid — use arrow keys to move, P H A to mark, Enter to edit"
      className={`relative overflow-auto rounded-card border border-border bg-surface outline-none focus-visible:ring-1 focus-visible:ring-brand ${className}`}
    >
      <table key={`${days[0]?.iso}-${week}`} className="animate-fade border-separate border-spacing-0 text-body" style={{ minWidth: 'max-content', width: '100%' }}>
        <thead>
          <tr>
            <th className="sticky left-0 top-0 z-30 bg-subtle border-b border-r border-border text-left font-medium text-text-secondary px-3 w-[200px] min-w-[150px] max-w-[200px]">Employee</th>
            {days.map((d) => {
              const isToday = d.iso === todayKey;
              return (
                <th key={d.iso} className="sticky top-0 z-20 bg-subtle border-b border-border font-normal py-1.5" style={{ width: colW, minWidth: colW }}>
                  <div className={`text-caption ${d.isWeekend ? 'text-text-disabled' : 'text-text-tertiary'}`}>{week ? d.weekday : d.weekday[0]}</div>
                  <div className={`mx-auto mt-0.5 flex items-center justify-center h-5 rounded text-body tabular-nums
                    ${isToday ? 'bg-brand text-white font-semibold w-6' : d.isWeekend ? 'text-text-disabled' : 'text-text font-medium'}`}>{d.dayNum}</div>
                </th>
              );
            })}
            {['P', 'L', 'A'].map((t, i) => (
              <th key={t} title={t === 'P' ? 'Paid present days (half-day = ½)' : t === 'L' ? 'Late days' : 'Absent days'}
                className={`sticky top-0 z-30 bg-subtle border-b border-border font-medium text-text-secondary w-11 min-w-11 ${i === 0 ? 'border-l' : ''}`}
                style={{ right: (2 - i) * 44 }}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map(({ employee, recs, codes, totals }, row) => {
            const rowSel = selectedRows.has(String(employee.enroll_number));
            const bg = rowSel ? 'bg-selected' : 'bg-surface group-hover/row:bg-subtle';
            return (
              <tr key={employee.id} className={`group/row ${rowSel ? 'bg-selected' : 'hover:bg-subtle'}`}>
                <td className={`sticky left-0 z-10 border-b border-r border-border px-3 py-1 w-[200px] min-w-[150px] max-w-[200px] ${bg}`}>
                  <div className="font-medium truncate" title={employee.name}>{employee.name}</div>
                  <div className="text-caption text-text-tertiary truncate">{employee.department || '—'}</div>
                </td>
                {days.map((d, col) => (
                  <DayCell
                    key={d.iso}
                    code={codes[col]}
                    record={recs[d.iso]}
                    modified={Boolean(recs[d.iso]?.is_modified)}
                    selected={selected.has(keyOf(employee.enroll_number, d.iso))}
                    week={week}
                    rowIdx={row}
                    colIdx={col}
                    onPointer={onPointer}
                  />
                ))}
                {[['p', 'text-text font-semibold'], ['l', 'text-warning font-semibold'], ['a', 'text-danger font-semibold']].map(([k, cls], i) => (
                  <td key={k} className={`sticky z-10 border-b border-border text-center tabular-nums ${i === 0 ? 'border-l' : ''} ${bg} ${cls}`} style={{ right: (2 - i) * 44 }}>
                    {totals[k]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      {pop && popover && (
        <DayPopover
          key={`${popover.row}:${popover.col}`}
          cell={pop}
          anchor={popover.anchor}
          rules={rules}
          devices={devices}
          onClose={() => setPopover(null)}
          onEdit={() => { setPopover(null); onEdit({ employee: pop.employee, date: pop.iso, record: pop.record }); }}
          onMark={(status) => { setPopover(null); onMark([pop], status); }}
          onDiscardOt={() => { setPopover(null); onDiscardOt(pop); }}
          onRewind={() => { setPopover(null); onRewind(pop); }}
        />
      )}

      <Menu
        open={menu.open}
        onClose={() => menu.setOpen(false)}
        position={menu.position}
        width={200}
        items={menuCells.length ? [
          { label: menuCells.length > 1 ? `Mark ${menuCells.length} days present` : 'Mark present', icon: 'check', shortcut: 'P', onClick: () => onMark(menuCells, 'present') },
          { label: 'Mark half-day', icon: 'half-day', shortcut: 'H', onClick: () => onMark(menuCells, 'half-day') },
          { label: 'Mark absent', icon: 'calendar-x', shortcut: 'A', onClick: () => onMark(menuCells, 'absent') },
          ...(menuCells.length === 1 ? [
            { type: 'separator' },
            { label: 'Edit punches…', icon: 'edit', shortcut: 'Enter', onClick: () => onEdit({ employee: menuCells[0].employee, date: menuCells[0].iso, record: menuCells[0].record }) },
            ...(menuCells[0].record?.is_modified && menuCells[0].record?.modification_history?.length ? [{ label: 'Undo last edit', icon: 'restore', onClick: () => onRewind(menuCells[0]) }] : []),
          ] : []),
        ] : [{ label: 'Nothing to change on this day', disabled: true }]}
      />
    </div>
  );
}
