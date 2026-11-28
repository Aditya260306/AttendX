import { Menu, useContextMenu } from '../ui/Menu';
import { useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, X, Palmtree } from 'lucide-react';
import { Card, CardHeader } from '../ui/Card';
import { Field, Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { api, CK } from '../../lib/api';
import { useQuery } from '../../lib/useQuery';

// Company leave = days off the company declares (festival, function, shutdown…), for everyone
// or only some departments / devices / employees. Paid unless unticked. Saving recalculates
// attendance for those days, so the grid shows "Leave" and payroll counts them as paid.

const SCOPES = [
  { id: 'all', label: 'Everyone' },
  { id: 'departments', label: 'Departments' },
  { id: 'devices', label: 'Devices' },
  { id: 'employees', label: 'Employees' },
];
const EMPTY = { name: '', start_date: '', end_date: '', paid: true, scope: 'all', scope_values: [], note: '' };

const fmt = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function CompanyLeaves() {
  const leaveMenu = useContextMenu();
  const year = new Date().getFullYear();
  const { data: leavesRaw, loading, error: loadError, refetch } = useQuery(`leaves:${year}`, () => api.getLeaves(year), { ttl: 60_000 });
  const { data: empRaw } = useQuery(CK.employees, () => api.getEmployees(), { ttl: 5 * 60_000 });
  const { data: devRaw } = useQuery(CK.devices, () => api.getDevices(), { ttl: 5 * 60_000 });

  const leaves = leavesRaw?.data ?? [];
  const employees = useMemo(() => empRaw?.data ?? [], [empRaw]);
  const devices = devRaw?.data ?? [];
  const departments = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);

  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const options = form.scope === 'departments' ? departments.map((d) => ({ value: d, label: d }))
    : form.scope === 'devices' ? devices.map((d) => ({ value: d.id, label: d.name }))
    : form.scope === 'employees' ? employees.map((e) => ({ value: e.id, label: `${e.name} · ${e.enroll_number}` }))
    : [];

  const toggleValue = (v) => setForm((f) => ({
    ...f, scope_values: f.scope_values.includes(v) ? f.scope_values.filter((x) => x !== v) : [...f.scope_values, v],
  }));

  const startEdit = (lv) => {
    setEditingId(lv.id);
    setForm({ ...EMPTY, ...lv, start_date: String(lv.start_date).slice(0, 10), end_date: String(lv.end_date).slice(0, 10), note: lv.note || '' });
    setError(null); setDone(null);
  };
  const cancel = () => { setEditingId(null); setForm(EMPTY); setError(null); };

  const save = async () => {
    setBusy(true); setError(null); setDone(null);
    try {
      const body = { ...form, end_date: form.end_date || form.start_date };
      const res = editingId ? await api.updateLeave(editingId, body) : await api.createLeave(body);
      setDone(`Saved. ${res.recomputed ? `Attendance updated for ${res.recomputed.dates} day(s).` : 'It will apply when those days come.'}`);
      cancel();
      refetch();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (lv) => {
    if (!window.confirm(`Remove "${lv.name}"? Attendance for those days will be recalculated.`)) return;
    setBusy(true); setError(null);
    try { await api.deleteLeave(lv.id); refetch(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const scopeText = (lv) => {
    if (lv.scope === 'all') return 'Everyone';
    const names = (lv.scope_values || []).map((v) => (
      lv.scope === 'devices' ? devices.find((d) => d.id === v)?.name
        : lv.scope === 'employees' ? employees.find((e) => e.id === v)?.name : v) || v);
    return `${SCOPES.find((s) => s.id === lv.scope)?.label}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Card>
        <CardHeader
          title={editingId ? 'Edit company leave' : 'Declare company leave'}
          subtitle="A festival or any day the company is closed — never counted as absent"
          action={editingId ? <Button variant="ghost" size="sm" icon={X} onClick={cancel}>Cancel</Button> : null}
        />
        <div className="p-6 pt-3 flex flex-col gap-4">
          <Field label="Name">
            <Input value={form.name} placeholder="e.g. Diwali, Factory maintenance shutdown"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              <Input type="date" value={form.start_date} onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value, end_date: f.end_date || e.target.value }))} />
            </Field>
            <Field label="To">
              <Input type="date" value={form.end_date} min={form.start_date} onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))} />
            </Field>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-body font-medium text-ink-secondary">Applies to</span>
            <div className="flex flex-wrap gap-1.5">
              {SCOPES.map((s) => (
                <button key={s.id} type="button"
                  onClick={() => setForm((f) => ({ ...f, scope: s.id, scope_values: [] }))}
                  className={`h-8 px-3 rounded-control text-body border transition-colors ${form.scope === s.id
                    ? 'bg-sage text-white border-sage' : 'border-[var(--color-hairline-strong)] text-ink-secondary hover:bg-[var(--color-hairline)]'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            {form.scope !== 'all' && (
              <div className="max-h-[180px] overflow-y-auto rounded-control border border-[var(--color-hairline)] p-2 grid grid-cols-2 gap-1">
                {options.map((o) => (
                  <label key={o.value} className="flex items-center gap-2 text-body text-ink px-1.5 py-1 rounded hover:bg-[var(--color-hairline)] cursor-pointer">
                    <input type="checkbox" className="accent-[var(--color-sage)]" checked={form.scope_values.includes(o.value)} onChange={() => toggleValue(o.value)} />
                    <span className="truncate">{o.label}</span>
                  </label>
                ))}
                {!options.length && <div className="text-caption text-ink-muted p-2">Nothing to choose from.</div>}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-body text-ink cursor-pointer">
            <input type="checkbox" className="accent-[var(--color-sage)]" checked={form.paid} onChange={(e) => setForm((f) => ({ ...f, paid: e.target.checked }))} />
            Paid day off
          </label>
          <Field label="Note (optional)">
            <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
          </Field>

          {error && <div className="text-body text-mauve bg-mauve-soft rounded-control px-3 py-2">{error}</div>}
          {done && <div className="text-body text-sage bg-sage-soft rounded-control px-3 py-2">{done}</div>}
          <Button variant="primary" icon={editingId ? Pencil : Plus} onClick={save}
            disabled={busy || !form.name.trim() || !form.start_date || (form.scope !== 'all' && !form.scope_values.length)}>
            {busy ? 'Saving…' : editingId ? 'Save changes' : 'Add company leave'}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title={`Company leave in ${year}`} subtitle={`${leaves.length} declared`} />
        <Menu {...leaveMenu.menuProps} />
        <div className="px-5 pb-5 pt-3 max-h-[560px] overflow-y-auto flex flex-col gap-2">
          {loading && <div className="h-14 rounded-control bg-[var(--color-hairline)] animate-pulse" />}
          {loadError && <div className="text-body text-mauve py-6 text-center">{loadError}</div>}
          {!loading && !loadError && !leaves.length && (
            <div className="py-10 text-center text-body text-ink-muted flex flex-col items-center gap-2">
              <Palmtree size={22} className="text-ink-muted" />No company leave declared this year
            </div>
          )}
          {leaves.map((lv) => (
            <div key={lv.id}
              onContextMenu={(event) => leaveMenu.openFor(event, [
                { label: 'Edit company leave', icon: 'edit', onClick: () => startEdit(lv) },
                { label: 'Remove company leave…', icon: 'trash', danger: true, disabled: busy, onClick: () => remove(lv) },
              ])}
              className="flex items-center gap-3 px-3 py-2.5 rounded-control border border-[var(--color-hairline)]">
              <div className="w-[74px] shrink-0 text-center rounded-control bg-sage-soft text-sage py-1.5">
                <div className="text-caption font-semibold leading-tight">{fmt(lv.start_date)}</div>
                {String(lv.end_date) !== String(lv.start_date) && <div className="text-caption leading-tight">to {fmt(lv.end_date)}</div>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-body font-medium text-ink truncate">{lv.name}{lv.paid === false && <span className="ml-2 text-caption text-mauve">unpaid</span>}</div>
                <div className="text-caption text-ink-muted truncate">{scopeText(lv)}</div>
              </div>
              <button type="button" title="Edit" onClick={() => startEdit(lv)} className="w-7 h-7 flex items-center justify-center rounded-control text-ink-muted hover:bg-[var(--color-hairline)]"><Pencil size={13} /></button>
              <button type="button" title="Remove" onClick={() => remove(lv)} disabled={busy} className="w-7 h-7 flex items-center justify-center rounded-control text-ink-muted hover:bg-mauve-soft hover:text-mauve"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
