import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, UserPlus, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Dropdown } from '../ui/Dropdown';
import { api, invalidate } from '../../lib/api';

export function EmployeeDeviceSyncModal({ open, onClose, devices, onChanged }) {
  const [deviceId, setDeviceId] = useState('');
  const [report, setReport] = useState(null);
  const [tab, setTab] = useState('onDevice');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const deviceNames = useMemo(() => new Map(devices.map(d => [d.id, d.name])), [devices]);
  const adding = tab === 'deviceOnly';
  const actionable = adding || tab === 'missing';
  const keyFor = row => adding ? row.enroll_number : row.id;
  const rows = (report?.[tab] || []).filter(row => `${row.name} ${row.device_name || ''} ${row.enroll_number}`.toLowerCase().includes(search.toLowerCase()));
  const chosen = (report?.[tab] || []).filter(row => selected.has(keyFor(row)));
  const canSelect = actionable && !!report?.reviewId && !report?.invalidRecords && !busy;
  const allVisible = rows.length > 0 && rows.every(row => selected.has(keyFor(row)));
  const deviceName = report?.device.name || devices.find(d => d.id === deviceId)?.name || 'this device';

  useEffect(() => {
    if (!open) { setReport(null); setSelected(new Set()); setConfirmation(null); setSearch(''); setError(''); setNotice(''); }
  }, [open]);

  const reset = () => { setReport(null); setSelected(new Set()); setConfirmation(null); setSearch(''); setError(''); setNotice(''); };
  const readDevice = async () => {
    setBusy(true); reset();
    try { setReport(await api.syncEmployees({ deviceId })); setTab('onDevice'); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const applySelection = async () => {
    setBusy(true); setError('');
    try {
      const result = confirmation === 'add'
        ? await api.addDeviceEmployees(report.reviewId, [...selected])
        : await api.removeMissingEmployees(report.reviewId, [...selected]);
      setReport(null); setSelected(new Set()); setConfirmation(null); setNotice(result.message);
      const failures = result.failed?.map(row => `#${row.enroll_number}: ${row.error}`).join('; ');
      if (failures) setError(failures);
      invalidate.employees(); onChanged?.();
      try { setReport(await api.syncEmployees({ deviceId })); }
      catch (failure) { setError([failures, `Changes were saved. Read the device again to refresh: ${failure.message}`].filter(Boolean).join('; ')); }
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const toggle = key => setSelected(previous => {
    const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next;
  });
  const toggleVisible = () => setSelected(previous => {
    const next = new Set(previous); rows.forEach(row => { if (allVisible) next.delete(keyFor(row)); else next.add(keyFor(row)); }); return next;
  });

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Employee sync" subtitle="A clear view of who belongs on each machine." width="min(980px, calc(100vw - 32px))">
      <div className="space-y-5" aria-busy={busy}>
        <fieldset disabled={busy || !!confirmation} className="flex items-end justify-between gap-4 flex-wrap disabled:opacity-60 disabled:pointer-events-none border-t border-[var(--color-hairline)] pt-5">
          <div className="space-y-1.5 min-w-48 flex-1 max-w-sm">
            <p className="text-[12.5px] font-medium text-ink-secondary">Review one device</p>
            <Dropdown value={deviceId} onChange={id => { setDeviceId(id); reset(); }} className="w-full" options={[
              { value: '', label: 'Choose a device…' }, ...devices.filter(d => d.is_active !== false).map(d => ({ value: d.id, label: `${d.name} · ${d.ip_address || 'No IP configured'}` })),
            ]} />
          </div>
          <Button icon={RefreshCw} variant="primary" onClick={readDevice} disabled={!deviceId || busy || !!confirmation}>{busy ? 'Working…' : report ? 'Refresh device' : 'Read device'}</Button>
        </fieldset>
        {busy && <p role="status" className="text-[13px] text-ink-muted flex items-center gap-2"><RefreshCw size={13} strokeWidth={1.5} className="animate-spin" />{confirmation ? 'Rechecking your selection and saving changes…' : 'Reading the selected machine…'}</p>}
        {error && <p role="alert" className="rounded-control bg-mauve-soft text-mauve px-4 py-3 text-[13px]">{error}</p>}
        {notice && <p role="status" className="rounded-control bg-sage-soft text-sage px-4 py-3 text-[13px]">{notice}</p>}
        {!report && !busy && !error && !notice && <div className="py-12 text-center space-y-2"><p className="font-serif text-[24px]">Start with one machine</p><p className="text-[13px] text-ink-muted max-w-sm mx-auto leading-relaxed">Choose a device to review its enrolled employees, add new people to your company list, or clean up missing records.</p></div>}
        {report && !confirmation && <>
          <div className="flex items-center justify-between gap-3 text-[12px] text-ink-muted flex-wrap"><div className="flex items-center gap-2"><Badge status="good">Live device list</Badge><span>{deviceName}</span></div><span>Checked {new Date(report.checkedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span></div>
          {!!report.invalidRecords && <p role="alert" className="text-[13px] text-mauve">Some device records could not be read reliably. Add and remove actions are disabled until you get a complete list.</p>}
          <div role="tablist" aria-label="Device employee comparison" className="flex border-b border-[var(--color-hairline)] gap-2 sm:gap-6">
            {[['onDevice', 'On device'], ['deviceOnly', 'Add to database'], ['missing', 'Missing on device']].map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} disabled={busy}
              onClick={() => { setTab(key); setSearch(''); setSelected(new Set()); }}
              className={`relative flex-1 sm:flex-none flex items-center justify-center gap-2 pb-3 px-1 text-[12px] sm:text-[13px] font-medium ${tab === key ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}>
              {label}<span className="font-serif text-[19px] font-normal">{report[key].length}</span>{tab === key && <span className="absolute bottom-0 inset-x-0 h-0.5 bg-sage rounded-full" />}
            </button>)}
          </div>
          <div className="flex justify-between gap-3 items-center flex-wrap">
            <p className="text-[13px] text-ink-secondary max-w-md leading-relaxed">{tab === 'onDevice' ? `Everyone physically enrolled on ${deviceName}.` : adding ? `People enrolled on ${deviceName} who can be added or restored to your company list.` : `Employees assigned to ${deviceName} who are absent from its live list. Other devices’ employees are excluded.`}</p>
            <label className="flex items-center gap-2 border border-[var(--color-hairline-strong)] rounded-control px-3 h-9 w-60 max-w-full"><Search size={14} strokeWidth={1.5} className="text-ink-muted shrink-0" /><input aria-label="Search device employees" placeholder="Search name or ID…" value={search} onChange={event => setSearch(event.target.value)} className="bg-transparent text-[13px] min-w-0 w-full outline-none" /></label>
          </div>
          <div className="max-h-[35vh] overflow-auto rounded-control border border-[var(--color-hairline)]">
            <table className="w-full text-[13px] text-left">
              <thead className="sticky top-0 z-10 bg-[var(--color-surface-solid)] text-ink-muted text-[10.5px] uppercase tracking-wider"><tr>
                {actionable && <th className="px-4 py-3 w-10"><input type="checkbox" aria-label="Select all visible employees" className="w-4 h-4 accent-[var(--color-sage)]" checked={allVisible} disabled={!canSelect || !rows.length} onChange={toggleVisible} /></th>}
                <th className="px-4 py-3 font-medium">Employee</th><th className="px-4 py-3 font-medium">{adding ? 'Action' : 'Device assignment'}</th><th className="px-4 py-3 font-medium">Status</th>
              </tr></thead>
              <tbody>{rows.map(row => <tr key={row.enroll_number} className={`border-t border-[var(--color-hairline)] ${selected.has(keyFor(row)) ? 'bg-sage-soft/50' : 'hover:bg-[var(--color-hairline)]'}`}>
                {actionable && <td className="px-4 py-3.5"><input type="checkbox" className="w-4 h-4 accent-[var(--color-sage)]" aria-label={`Select ${row.name} (${row.enroll_number})`} checked={selected.has(keyFor(row))} disabled={!canSelect} onChange={() => toggle(keyFor(row))} /></td>}
                <td className="px-4 py-3.5"><p className="font-medium">{row.name}</p><p className="text-[11px] text-ink-muted mt-0.5">#{row.enroll_number}{row.department ? ` · ${row.department}` : ''}</p>{row.name_differs && <p className="text-[11px] text-ink-muted">On machine: {row.device_name}</p>}</td>
                <td className="px-4 py-3.5 text-ink-secondary">{adding ? row.is_archived ? 'Restore archived employee' : 'Create employee record' : row.primary_device_id ? deviceNames.get(row.primary_device_id) || 'Another device' : 'Unassigned'}</td>
                <td className="px-4 py-3.5"><Badge status={tab === 'missing' ? 'attention' : adding ? 'neutral' : 'good'}>{tab === 'missing' ? 'Missing' : adding ? row.is_archived ? 'Archived' : 'Not in database' : row.in_database ? 'In database' : row.is_archived ? 'Archived' : 'Device only'}</Badge>{row.assigned_elsewhere && <p className="text-[11px] text-ink-muted mt-1">Enrolled here · assigned elsewhere</p>}</td>
              </tr>)}</tbody>
            </table>
            {!rows.length && <div className="py-10 px-5 text-center space-y-1"><p className="font-serif text-[20px]">{search ? 'No matches' : tab === 'missing' ? 'Everyone is accounted for' : adding ? 'Your employee list is up to date' : 'No employees on this device'}</p><p className="text-[12px] text-ink-muted">{search ? 'Try another name or enrollment number.' : tab === 'missing' ? `All employees assigned to ${deviceName} are enrolled.` : adding ? 'Every enrolled employee already has a company record.' : 'Check that you selected the correct machine.'}</p></div>}
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap border-t border-[var(--color-hairline)] pt-4"><p className="text-[12px] text-ink-muted">{selected.size ? `${selected.size} selected` : actionable ? 'Select employees to review a change.' : 'Matched by enrollment number.'}</p>
            {actionable && <Button icon={adding ? UserPlus : Trash2} variant={adding ? 'primary' : 'secondary'} className={adding ? '' : 'text-mauve'} disabled={!selected.size || !canSelect} onClick={() => { setError(''); setConfirmation(adding ? 'add' : 'remove'); }}>{adding ? 'Review addition' : 'Review removal'}</Button>}
          </div>
        </>}
        {report && confirmation && <div className="space-y-4">
          <div className="space-y-2"><p className="text-[11px] uppercase tracking-widest text-ink-muted">Review your selection</p><h4 className="font-serif text-[24px]">{confirmation === 'add' ? 'Add to your company list' : 'Remove from your company list'}</h4>
            <p className="text-[13px] text-ink-secondary leading-relaxed">{confirmation === 'add' ? `Add or restore these ${chosen.length} employee(s) from ${deviceName}, with ${deviceName} as their primary device. New records start with a salary of ₹0; complete their profiles before payroll. Restored records keep their existing details.` : `Remove these ${chosen.length} employee(s) assigned to ${deviceName}. Attendance history will be retained. Physical device enrollments stay as they are.`}</p>
          </div>
          <div className="max-h-56 overflow-auto rounded-control border border-[var(--color-hairline)] divide-y divide-[var(--color-hairline)]">{chosen.map(row => <div key={row.enroll_number} className="px-4 py-3 flex justify-between items-center gap-3 text-[13px]"><div><p className="font-medium">{row.name}</p><p className="text-[11px] text-ink-muted mt-0.5">Enrollment #{row.enroll_number}</p></div><span className="text-ink-muted">{confirmation === 'add' ? row.is_archived ? 'Restore' : 'Add new' : 'Remove'} · {deviceName}</span></div>)}</div>
          <div className="flex justify-end gap-2 pt-2"><Button disabled={busy} onClick={() => { setConfirmation(null); setError(''); }}>Back to review</Button><Button variant="primary" disabled={busy || !chosen.length} className={confirmation === 'remove' ? '!bg-mauve !text-white' : ''} onClick={applySelection}>{busy ? 'Saving…' : confirmation === 'add' ? 'Confirm addition' : 'Confirm database removal'}</Button></div>
        </div>}
      </div>
    </Modal>
  );
}
