import { todayISO } from '../lib/format';
import { useMemo, useState } from 'react';
import { usePersistentState } from '../lib/usePersistentState';
import { Search, UserPlus, Upload, Download, Trash2, LayoutGrid, List, RefreshCw, ArrowUp, ArrowDown, Server } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Button, IconButton } from '../components/ui/Button';
import { Dropdown } from '../components/ui/Dropdown';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmployeesTable } from '../components/employees/EmployeesTable';
import { EmployeesGrid } from '../components/employees/EmployeesGrid';
import { EmployeeFormModal } from '../components/employees/EmployeeFormModal';
import { ImportEmployeesModal } from '../components/employees/ImportEmployeesModal';
import { BulkEditEmployeesModal } from '../components/employees/BulkEditEmployeesModal';
import { EmployeeDeviceSyncModal } from '../components/employees/EmployeeDeviceSyncModal';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { toCSV, downloadCSV } from '../lib/csv';
import toast from 'react-hot-toast';

const SORT_OPTIONS = [
  { value: 'id', label: 'ID' },
  { value: 'name', label: 'Name' },
  { value: 'department', label: 'Department' },
  { value: 'salary', label: 'Base salary' },
];

const EXPORT_COLUMNS = [
  { label: 'enroll_number', value: (e) => e.enroll_number },
  { label: 'name', value: (e) => e.name },
  { label: 'email', value: (e) => e.email },
  { label: 'phone', value: (e) => e.phone },
  { label: 'department', value: (e) => e.department },
  { label: 'designation', value: (e) => e.designation },
  { label: 'employment_type', value: (e) => e.employment_type },
  { label: 'base_salary', value: (e) => e.base_salary },
  { label: 'status', value: (e) => (e.is_active ? 'active' : 'inactive') },
];

export default function Employees() {
  const [selected, setSelected] = useState(new Set());
  const [view, setView] = usePersistentState('employees:view', 'table');

  const [search, setSearch] = usePersistentState('employees:search', '');
  const [department, setDepartment] = usePersistentState('employees:department', '');
  const [status, setStatus] = usePersistentState('employees:status', '');
  const [deviceFilter, setDeviceFilter] = usePersistentState('employees:deviceFilter', '');
  const [sortBy, setSortBy] = usePersistentState('employees:sortBy', 'name');
  const [sortDesc, setSortDesc] = usePersistentState('employees:sortDesc', false);

  const [formTarget, setFormTarget] = useState(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [working, setWorking] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);

  // Cached queries — navigating back shows data instantly
  const { data: empRaw, loading, refetch: refetchEmployees } = useQuery(
    CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 }
  );
  const { data: devRaw, refetch: refetchDevices } = useQuery(
    CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 }
  );

  const employees = empRaw?.data ?? empRaw ?? [];
  const devices   = devRaw?.data ?? devRaw ?? [];

  const reload = () => { refetchEmployees(); refetchDevices(); };


  const departments = useMemo(
    () => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(),
    [employees]
  );

  const filteredSorted = useMemo(() => {
    let list = employees.filter((e) => {
      if (search && !e.name.toLowerCase().includes(search.toLowerCase()) && !String(e.enroll_number).includes(search)) return false;
      if (department && e.department !== department) return false;
      if (status === 'active' && !e.is_active) return false;
      if (status === 'inactive' && e.is_active) return false;
      if (deviceFilter && e.primary_device_id !== deviceFilter) return false;
      return true;
    });

    if (sortBy === 'id') list = [...list].sort((a, b) => sortDesc ? b.enroll_number - a.enroll_number : a.enroll_number - b.enroll_number);
    else if (sortBy === 'name') list = [...list].sort((a, b) => sortDesc ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
    else if (sortBy === 'department') list = [...list].sort((a, b) => sortDesc ? (b.department || '').localeCompare(a.department || '') : (a.department || '').localeCompare(b.department || ''));
    else if (sortBy === 'salary') list = [...list].sort((a, b) => sortDesc ? a.base_salary - b.base_salary : b.base_salary - a.base_salary);

    return list;
  }, [employees, search, department, status, deviceFilter, sortBy, sortDesc]);

  const toggleSelect = (id) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const toggleAll = (checked) =>
    setSelected(checked ? new Set(filteredSorted.map((e) => e.id)) : new Set());

  const handleToggleActive = async (employee) => {
    await api.updateEmployee(employee.id, { is_active: !employee.is_active });
    invalidate.employees();
    reload();
  };

  const handleDelete = async (employee) => {
    setWorking(true);
    const deleteToast = toast.loading('Deleting employee...');
    try {
      await api.deleteEmployee(employee.id);
      invalidate.employees();
      reload();
      setConfirmTarget(null);
      toast.success('Employee deleted', { id: deleteToast });
    } catch (e) {
      toast.error(`Delete failed: ${e.message}`, { id: deleteToast });
    } finally {
      setWorking(false);
    }
  };

  const handleBulkDelete = async () => {
    setWorking(true);
    const deleteToast = toast.loading(`Deleting ${selected.size} employees...`);
    try {
      const ids = [...selected];
      const results = await Promise.allSettled(ids.map((id) => api.deleteEmployee(id)));
      const failed = ids.filter((id, index) => results[index].status === 'rejected');
      setSelected(new Set(failed));
      invalidate.employees();
      reload();
      setConfirmTarget(null);
      if (failed.length) toast.error(`${ids.length - failed.length} removed; ${failed.length} failed and remain selected.`, { id: deleteToast });
      else toast.success('Employees removed from the company list', { id: deleteToast });
    } catch (e) {
      toast.error(`Delete failed: ${e.message}`, { id: deleteToast });
    } finally {
      setWorking(false);
    }
  };

  const handleExportAll = () => {
    downloadCSV(`employees-${todayISO()}.csv`, toCSV(filteredSorted, EXPORT_COLUMNS));
  };

  const handleExportSelected = () => {
    const rows = employees.filter((e) => selected.has(e.id));
    downloadCSV(`employees-selected-${todayISO()}.csv`, toCSV(rows, EXPORT_COLUMNS));
  };

  return (
    <>
      <Topbar title="Employees" subtitle={`${employees.length} total`} onRefresh={reload} refreshing={loading} />

      <div className="flex-1 overflow-y-auto p-7">
        <div>
          <div className="flex items-center gap-2.5 mb-5 flex-wrap">
            <div className="flex items-center gap-2 h-10 px-3.5 rounded-control border border-[var(--color-hairline-strong)] w-56">
              <Search size={14} strokeWidth={1.75} className="text-ink-muted shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee…"
                className="bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none w-full"
              />
            </div>

            <Dropdown
              value={department}
              onChange={setDepartment}
              className="w-44"
              options={[
                { value: '', label: 'All departments' },
                ...departments.map((d) => ({ value: d, label: d })),
              ]}
            />
            <Dropdown
              value={deviceFilter}
              onChange={setDeviceFilter}
              className="w-44"
              options={[
                { value: '', label: 'All devices' },
                ...devices.map((d) => ({ value: d.id, label: d.name })),
                { value: 'none', label: 'Unassigned' }
              ]}
            />
            <Dropdown
              value={status}
              onChange={setStatus}
              className="w-36"
              options={[
                { value: '', label: 'Any status' },
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />

            {(search || department || status || deviceFilter) && (
              <button
                onClick={() => {
                  setSearch('');
                  setDepartment('');
                  setStatus('');
                  setDeviceFilter('');
                }}
                className="text-[13px] font-medium text-mauve hover:opacity-75 transition-opacity px-2"
              >
                Clear filters
              </button>
            )}

            <div className="flex items-center gap-1 ml-auto">
              <Dropdown value={sortBy} onChange={setSortBy} className="w-32" options={SORT_OPTIONS} />
              <div className="rounded-control border border-[var(--color-hairline-strong)]">
                <IconButton
                  icon={sortDesc ? ArrowDown : ArrowUp}
                  size={38}
                  onClick={() => setSortDesc(!sortDesc)}
                  className="hover:text-ink"
                />
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-control border border-[var(--color-hairline-strong)] p-1">
              <IconButton
                icon={List}
                size={32}
                onClick={() => setView('table')}
                className={view === 'table' ? 'bg-[var(--color-hairline)] text-ink' : ''}
              />
              <IconButton
                icon={LayoutGrid}
                size={32}
                onClick={() => setView('grid')}
                className={view === 'grid' ? 'bg-[var(--color-hairline)] text-ink' : ''}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" icon={RefreshCw} onClick={() => setSyncOpen(true)}>
                Sync by device
              </Button>
              <Button variant="secondary" icon={Download} onClick={handleExportAll}>
                Export
              </Button>
              <Button variant="secondary" icon={Upload} onClick={() => setImportOpen(true)}>
                Import
              </Button>
              <Button variant="primary" icon={UserPlus} onClick={() => setFormTarget(null)}>
                Add employee
              </Button>
            </div>
          </div>

          {selected.size > 0 && (
            <div
              className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-control bg-sage-soft">
              <span className="text-[13px] font-medium text-sage">{selected.size} selected</span>
              <button
                onClick={handleExportSelected}
                className="text-[12.5px] font-medium text-ink hover:text-sage transition-colors flex items-center gap-1.5"
              >
                <Download size={13} strokeWidth={2} /> Export selected
              </button>
              <button
                onClick={() => setBulkAssignOpen(true)}
                className="text-[13px] font-medium text-sage hover:text-sage-dark flex items-center gap-1.5 whitespace-nowrap"
              >
                <Server size={14} /> Bulk edit
              </button>
              <button
                onClick={() => setConfirmTarget({ type: 'bulk-delete' })}
                className="text-[12.5px] font-medium text-mauve hover:opacity-75 transition-opacity flex items-center gap-1.5"
              >
                <Trash2 size={13} strokeWidth={2} /> Delete selected
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="ml-auto text-[12.5px] text-ink-muted hover:text-ink transition-colors"
              >
                Clear
              </button>
            </div>
          )}

          {view === 'table' ? (
            <EmployeesTable
              employees={filteredSorted}
              loading={loading}
              selected={selected}
              onToggleSelect={toggleSelect}
              onToggleAll={toggleAll}
              onEdit={(employee) => setFormTarget(employee)}
              onToggleActive={handleToggleActive}
              onDelete={(employee) => setConfirmTarget({ type: 'delete', employee })}
            />
          ) : (
            <EmployeesGrid
              employees={filteredSorted}
              loading={loading}
              selected={selected}
              onToggleSelect={toggleSelect}
              onEdit={(employee) => setFormTarget(employee)}
              onToggleActive={handleToggleActive}
              onDelete={(employee) => setConfirmTarget({ type: 'delete', employee })}
            />
          )}
        </div>
      </div>

      <EmployeeFormModal
        open={formTarget !== undefined}
        onClose={() => setFormTarget(undefined)}
        employee={formTarget}
        onSaved={() => { invalidate.employees(); reload(); }}
      />

      <ImportEmployeesModal open={importOpen} onClose={() => setImportOpen(false)} onImported={() => { invalidate.employees(); reload(); }} />

      <EmployeeDeviceSyncModal open={syncOpen} onClose={() => setSyncOpen(false)} devices={devices} onChanged={reload} />

      <BulkEditEmployeesModal
        open={bulkAssignOpen}
        onClose={() => setBulkAssignOpen(false)}
        selectedIds={selected}
        onAssigned={() => {
          setSelected(new Set());
          invalidate.employees();
          reload();
        }}
      />

      <ConfirmDialog
        open={!!confirmTarget}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.type === 'bulk-delete' ? 'Delete selected employees?' : 'Delete employee?'}
        message={
          confirmTarget?.type === 'bulk-delete'
            ? `Remove ${selected.size} employee${selected.size === 1 ? '' : 's'} from the company list? Attendance history and physical device enrollments will be retained.`
            : `Remove ${confirmTarget?.employee?.name} from the company list? Attendance history and physical device enrollments will be retained.`
        }
        confirmLabel="Delete"
        danger
        loading={working}
        onConfirm={() => (confirmTarget?.type === 'bulk-delete' ? handleBulkDelete() : handleDelete(confirmTarget.employee))}
      />
    </>
  );
}
