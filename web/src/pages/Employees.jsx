import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { usePersistentState } from '../lib/usePersistentState';
import { Dropdown } from '../components/ui/Dropdown';
import { Icon } from '../components/ui/Icon';
import { Tag } from '../components/ui/Tag';
import { Avatar } from '../components/ui/Avatar';
import { Menu, useMenu } from '../components/ui/Menu';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmployeeFormModal } from '../components/employees/EmployeeFormModal';
import { ImportEmployeesModal } from '../components/employees/ImportEmployeesModal';
import { BulkEditEmployeesModal } from '../components/employees/BulkEditEmployeesModal';
import { EmployeeDeviceSyncModal } from '../components/employees/EmployeeDeviceSyncModal';
import { usePageChrome } from '../components/layout/ShellContext';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { rowDelay } from '../lib/motion';
import { formatCurrency, todayISO } from '../lib/format';
import { toCSV, downloadCSV } from '../lib/csv';

// Employees list (Figma "Employees").

const EXPORT_COLUMNS = [
  { label: 'enroll_number', value: (e) => e.enroll_number },
  { label: 'name', value: (e) => e.name },
  { label: 'email', value: (e) => e.email },
  { label: 'phone', value: (e) => e.phone },
  { label: 'department', value: (e) => e.department },
  { label: 'designation', value: (e) => e.designation },
  { label: 'employment_type', value: (e) => e.employment_type },
  { label: 'joining_date', value: (e) => e.joining_date },
  { label: 'base_salary', value: (e) => e.base_salary },
  { label: 'status', value: (e) => (e.is_active ? 'active' : 'inactive') },
];
const SORTS = [
  { value: 'name', label: 'Name' },
  { value: 'id', label: 'Employee ID' },
  { value: 'department', label: 'Department' },
  { value: 'salary', label: 'Base salary' },
];
const hm = (t) => (t ? String(t).slice(0, 5) : null);

export default function Employees() {
  const navigate = useNavigate();
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState('');
  const [department, setDepartment] = usePersistentState('employees:department', '');
  const [status, setStatus] = usePersistentState('employees:status', 'active');
  const [deviceFilter, setDeviceFilter] = usePersistentState('employees:deviceFilter', '');
  const [sortBy, setSortBy] = usePersistentState('employees:sortBy', 'name');
  const [sortDesc, setSortDesc] = usePersistentState('employees:sortDesc', false);

  const [formTarget, setFormTarget] = useState(undefined); // null = new
  const [importOpen, setImportOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [confirm, setConfirm] = useState(null); // { type, employees }
  const [working, setWorking] = useState(false);
  const rowMenu = useMenu();
  const sortMenu = useMenu();
  const [menuFor, setMenuFor] = useState(null);

  const { data: empRaw, loading, refetch: refetchEmployees } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  const { data: devRaw } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });
  const employees = useMemo(() => (empRaw?.data ?? []).filter((e) => !e.is_deleted), [empRaw]);
  const devices = useMemo(() => devRaw?.data ?? [], [devRaw]);
  const deviceById = useMemo(() => Object.fromEntries(devices.map((d) => [d.id, d])), [devices]);
  const reload = () => { invalidate.employees(); refetchEmployees(); };

  const departments = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    const out = employees.filter((e) => {
      if (term && !`${e.name} ${e.enroll_number} ${e.phone || ''} ${e.email || ''}`.toLowerCase().includes(term)) return false;
      if (department && e.department !== department) return false;
      if (status === 'active' && e.is_active === false) return false;
      if (status === 'inactive' && e.is_active !== false) return false;
      if (deviceFilter === 'none' ? e.primary_device_id : deviceFilter && e.primary_device_id !== deviceFilter) return false;
      return true;
    });
    const by = {
      name: (a, b) => a.name.localeCompare(b.name),
      id: (a, b) => a.enroll_number - b.enroll_number,
      department: (a, b) => (a.department || '').localeCompare(b.department || '') || a.name.localeCompare(b.name),
      salary: (a, b) => Number(a.base_salary || 0) - Number(b.base_salary || 0),
    }[sortBy] || ((a, b) => a.name.localeCompare(b.name));
    return [...out].sort((a, b) => (sortDesc ? -1 : 1) * by(a, b));
  }, [employees, search, department, status, deviceFilter, sortBy, sortDesc]);

  const picked = useMemo(() => employees.filter((e) => selected.has(e.id)), [employees, selected]);
  const allChecked = list.length > 0 && list.every((e) => selected.has(e.id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sortOn = (key) => { if (sortBy === key) setSortDesc((v) => !v); else { setSortBy(key); setSortDesc(false); } };

  // ── Actions ──
  const setActive = async (emps, active) => {
    setWorking(true);
    const results = await Promise.allSettled(emps.map((e) => api.updateEmployee(e.id, { is_active: active })));
    const failed = results.filter((r) => r.status === 'rejected').length;
    setWorking(false);
    reload();
    if (failed) toast.error(`${failed} could not be updated`); else toast.success(`${emps.length} employee${emps.length === 1 ? '' : 's'} ${active ? 'activated' : 'deactivated'}`);
  };

  const remove = async (emps) => {
    setWorking(true);
    const results = await Promise.allSettled(emps.map((e) => api.deleteEmployee(e.id)));
    const failed = emps.filter((_, i) => results[i].status === 'rejected');
    setWorking(false);
    setConfirm(null);
    setSelected(new Set(failed.map((e) => e.id)));
    reload();
    if (failed.length) toast.error(`${emps.length - failed.length} removed; ${failed.length} failed and stay selected`);
    else toast.success(`${emps.length} employee${emps.length === 1 ? '' : 's'} removed from the list — attendance history is kept`);
  };

  const devicePush = async (emps, action) => {
    setWorking(true);
    try {
      const res = await api.devicePush(emps.map((e) => e.id), action);
      setConfirm(null);
      const verb = action === 'add' ? 'put on' : 'taken off';
      toast.success(`${res.queued} employee${res.queued === 1 ? '' : 's'} will be ${verb} their device at the next agent check`);
      if (res.skipped?.length) toast.error(`No device set for: ${res.skipped.slice(0, 4).join(', ')}${res.skipped.length > 4 ? ` +${res.skipped.length - 4}` : ''}`);
    } catch (e) { toast.error(e.message); } finally { setWorking(false); }
  };

  const exportCsv = () => {
    const rows = picked.length ? picked : list;
    downloadCSV(`employees${picked.length ? '-selected' : ''}-${todayISO()}.csv`, toCSV(rows, EXPORT_COLUMNS));
  };

  const anchorOf = (e) => { const r = e?.currentTarget?.getBoundingClientRect?.(); return r ? { x: r.left, y: r.bottom + 4 } : { x: 300, y: 160 }; };
  const one = picked.length === 1 ? picked[0] : null;
  const activeCount = employees.filter((e) => e.is_active !== false).length;

  usePageChrome({
    status: `${employees.length} employees · ${activeCount} active${picked.length ? ` · ${picked.length} selected` : ''}`,
    busy: working,
    groups: [
      { label: 'New', items: [
        { label: 'Add employee', icon: 'user-plus', primary: true, onClick: () => setFormTarget(null) },
        { label: 'Import', icon: 'import', size: 'small', onClick: () => setImportOpen(true), title: 'Add many from a CSV file' },
        { label: 'Export', icon: 'export', size: 'small', onClick: exportCsv, title: picked.length ? 'Export the selected employees (CSV)' : 'Export this list (CSV)' },
      ] },
      { label: 'Selection', items: [
        { label: picked.length > 1 ? `Edit ${picked.length}` : 'Edit', icon: 'edit', size: 'small', disabled: !picked.length, onClick: () => (one ? setFormTarget(one) : setBulkOpen(true)), title: picked.length > 1 ? 'Set device or department for all selected' : 'Edit details' },
        { label: picked.length && picked.every((e) => e.is_active === false) ? 'Activate' : 'Deactivate', icon: picked.length && picked.every((e) => e.is_active === false) ? 'user-check' : 'user-minus', size: 'small', disabled: !picked.length,
          onClick: () => setActive(picked, picked.every((e) => e.is_active === false)) },
        { label: 'Delete', icon: 'trash', size: 'small', disabled: !picked.length, onClick: () => setConfirm({ type: 'delete', employees: picked }) },
      ] },
      { label: 'Devices', items: [
        { label: 'Compare with devices', icon: 'fingerprint', onClick: () => setCompareOpen(true), title: 'See who is on each device and who is missing' },
        { label: 'Push to device', icon: 'upload', size: 'small', disabled: !picked.length, onClick: () => devicePush(picked, 'add'), title: 'Put the selected employees on their device' },
        { label: 'Remove from device', icon: 'user-minus', size: 'small', disabled: !picked.length, onClick: () => setConfirm({ type: 'unenroll', employees: picked }) },
      ] },
      { label: 'View', items: [
        { label: 'Sort', icon: 'sort', size: 'small', onClick: (e) => { const p = anchorOf(e); sortMenu.openAt(p.x, p.y); } },
        { label: 'Clear filters', icon: 'filter', size: 'small', disabled: !search && !department && !deviceFilter && status === 'active', onClick: () => { setSearch(''); setDepartment(''); setDeviceFilter(''); setStatus('active'); } },
      ] },
    ],
  });

  const SortHead = ({ k, children, className = '' }) => (
    <th className={`font-medium px-2 py-2 ${className}`}>
      <button type="button" onClick={() => sortOn(k)} className={`inline-flex items-center gap-1 hover:text-text ${sortBy === k ? 'text-text' : ''}`}>
        {children}{sortBy === k && <Icon name={sortDesc ? 'sort-desc' : 'sort-asc'} size={16} />}
      </button>
    </th>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 @container">
      <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 pt-4 pb-3">
        <label className="flex items-center gap-1.5 h-7 w-full max-w-[240px] px-2 rounded-control bg-input focus-within:ring-1 focus-within:ring-brand">
          <Icon name="search" size={16} className="text-text-secondary" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, ID or phone"
            className="flex-1 min-w-0 bg-transparent outline-none text-body placeholder:text-text-tertiary" />
          {search && <button type="button" onClick={() => setSearch('')} title="Clear"><Icon name="close" size={16} className="text-text-secondary" /></button>}
        </label>
        <Dropdown value={department} onChange={setDepartment} width={200} options={[{ value: '', label: 'Department: All' }, ...departments.map((d) => ({ value: d, label: d }))]} />
        <Dropdown value={deviceFilter} onChange={setDeviceFilter} width={180} options={[{ value: '', label: 'Device: All' }, ...devices.map((d) => ({ value: d.id, label: d.name })), { value: 'none', label: 'No device' }]} />
        <Dropdown value={status} onChange={setStatus} width={160} options={[{ value: 'active', label: 'Status: Active' }, { value: 'inactive', label: 'Status: Inactive' }, { value: '', label: 'Status: All' }]} />
        <span className="ml-auto text-body text-text-tertiary">{list.length} shown</span>
      </div>

      <div className="flex-1 min-h-0 overflow-auto mx-4 sm:mx-6 mb-4 rounded-card border border-border">
        <table className="w-full text-body border-separate border-spacing-0">
          <thead className="sticky top-0 z-10">
            <tr className="bg-subtle text-left text-text-secondary">
              <th className="w-10 pl-3 py-2 border-b border-border bg-subtle">
                <input type="checkbox" aria-label="Select all" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? new Set(list.map((x) => x.id)) : new Set())} className="size-4 accent-[var(--color-brand)]" />
              </th>
              <SortHead k="name" className="border-b border-border bg-subtle">Employee</SortHead>
              <SortHead k="department" className="border-b border-border bg-subtle hidden @3xl:table-cell">Department</SortHead>
              <th className="font-medium px-2 py-2 border-b border-border bg-subtle hidden @5xl:table-cell">Designation</th>
              <th className="font-medium px-2 py-2 border-b border-border bg-subtle hidden @2xl:table-cell">Device</th>
              <th className="font-medium px-2 py-2 border-b border-border bg-subtle hidden @4xl:table-cell">Shift</th>
              <SortHead k="salary" className="border-b border-border bg-subtle text-right">Base salary</SortHead>
              <th className="font-medium px-2 py-2 border-b border-border bg-subtle">Status</th>
              <th className="w-10 border-b border-border bg-subtle" />
            </tr>
          </thead>
          <tbody>
            {loading && !employees.length && Array.from({ length: 8 }, (_, i) => (
              <tr key={i}><td colSpan={9} className="px-3 py-2.5 border-b border-border"><div className="h-7 rounded bg-hover animate-pulse" /></td></tr>
            ))}
            {!loading && !list.length && (
              <tr><td colSpan={9} className="py-14 text-center text-text-tertiary">
                {employees.length ? 'No employees match these filters' : 'No employees yet — add one or import a CSV from the ribbon.'}
              </td></tr>
            )}
            {list.map((e, i) => {
              const dev = deviceById[e.primary_device_id];
              const sel = selected.has(e.id);
              const inactive = e.is_active === false;
              return (
                <tr key={e.id} style={rowDelay(i)} onClick={() => navigate(`/employees/${e.id}`)}
                  onContextMenu={(ev) => { ev.preventDefault(); setMenuFor(e); rowMenu.openAt(ev.clientX, ev.clientY); }}
                  className={`animate-rise cursor-pointer ${sel ? 'bg-selected' : 'hover:bg-subtle'}`}>
                  <td className="pl-3 py-2 border-b border-border" onClick={(ev) => ev.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${e.name}`} checked={sel} onChange={() => toggle(e.id)} className="size-4 accent-[var(--color-brand)]" />
                  </td>
                  <td className="px-2 py-2 border-b border-border">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={e.name} />
                      <span className="min-w-0">
                        <span className="block font-medium truncate">{e.name}</span>
                        <span className="block text-caption text-text-tertiary">#{e.enroll_number}</span>
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-2 border-b border-border text-text-secondary hidden @3xl:table-cell">{e.department || '—'}</td>
                  <td className="px-2 py-2 border-b border-border text-text-secondary hidden @5xl:table-cell">{e.designation || '—'}</td>
                  <td className="px-2 py-2 border-b border-border text-text-secondary hidden @2xl:table-cell">{dev?.name || '—'}</td>
                  <td className="px-2 py-2 border-b border-border text-text-secondary tabular-nums hidden @4xl:table-cell">{dev?.shift_start ? `${hm(dev.shift_start)}–${hm(dev.shift_end) || '…'}` : '—'}</td>
                  <td className="px-2 py-2 border-b border-border text-right tabular-nums">{formatCurrency(e.base_salary)}</td>
                  <td className="px-2 py-2 border-b border-border">
                    {inactive ? <Tag tone="neutral">Inactive</Tag> : !e.primary_device_id ? <Tag tone="warning">No device</Tag> : <Tag tone="success">Active</Tag>}
                  </td>
                  <td className="pr-2 py-2 border-b border-border text-right" onClick={(ev) => ev.stopPropagation()}>
                    <button type="button" title="More" className="p-1 rounded-control text-text-secondary hover:bg-hover"
                      onClick={(ev) => { setMenuFor(e); const r = ev.currentTarget.getBoundingClientRect(); rowMenu.openAt(r.right - 200, r.bottom + 4); }}>
                      <Icon name="more" size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Menu open={rowMenu.open} onClose={() => rowMenu.setOpen(false)} position={rowMenu.position} width={200}
        items={menuFor ? [
          { label: 'Open profile', icon: 'account', onClick: () => navigate(`/employees/${menuFor.id}`) },
          { label: 'Edit details', icon: 'edit', onClick: () => setFormTarget(menuFor) },
          { label: menuFor.is_active === false ? 'Activate' : 'Deactivate', icon: menuFor.is_active === false ? 'user-check' : 'user-minus', onClick: () => setActive([menuFor], menuFor.is_active === false) },
          { type: 'separator' },
          { label: 'Push to device', icon: 'upload', onClick: () => devicePush([menuFor], 'add') },
          { label: 'Remove from device', icon: 'user-minus', onClick: () => setConfirm({ type: 'unenroll', employees: [menuFor] }) },
          { type: 'separator' },
          { label: 'Delete', icon: 'trash', danger: true, onClick: () => setConfirm({ type: 'delete', employees: [menuFor] }) },
        ] : []} />
      <Menu open={sortMenu.open} onClose={() => sortMenu.setOpen(false)} position={sortMenu.position} width={190}
        items={SORTS.map((s) => ({ label: s.label, icon: sortBy === s.value ? (sortDesc ? 'sort-desc' : 'sort-asc') : undefined, onClick: () => sortOn(s.value) }))} />

      <EmployeeFormModal open={formTarget !== undefined} onClose={() => setFormTarget(undefined)} employee={formTarget} onSaved={reload} />
      <ImportEmployeesModal open={importOpen} onClose={() => setImportOpen(false)} onImported={reload} />
      <EmployeeDeviceSyncModal open={compareOpen} onClose={() => setCompareOpen(false)} devices={devices} onChanged={reload} />
      <BulkEditEmployeesModal open={bulkOpen} onClose={() => setBulkOpen(false)} selectedIds={selected}
        onAssigned={() => { setSelected(new Set()); reload(); }} />

      <ConfirmDialog
        open={confirm?.type === 'delete'}
        onClose={() => setConfirm(null)}
        title={confirm?.employees?.length > 1 ? `Delete ${confirm.employees.length} employees?` : `Delete ${confirm?.employees?.[0]?.name}?`}
        message="They are removed from the company list. Attendance history and device fingerprints are kept."
        confirmLabel="Delete" danger loading={working}
        onConfirm={() => remove(confirm.employees)}
      />
      <ConfirmDialog
        open={confirm?.type === 'unenroll'}
        onClose={() => setConfirm(null)}
        title={confirm?.employees?.length > 1 ? `Remove ${confirm.employees.length} employees from their devices?` : `Remove ${confirm?.employees?.[0]?.name} from the device?`}
        message="Their fingerprint and card are deleted from the fingerprint device, so they can no longer punch there. They stay in this app with all attendance history."
        confirmLabel="Remove from device" danger loading={working}
        onConfirm={() => devicePush(confirm.employees, 'remove')}
      />
    </div>
  );
}
