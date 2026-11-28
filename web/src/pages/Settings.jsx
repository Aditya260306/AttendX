import { Menu, useContextMenu } from '../components/ui/Menu';
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import { CompanyLeaves } from '../components/settings/CompanyLeaves';
import { Field, Input } from '../components/ui/Input';
import { Button, IconButton } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DatePicker } from '../components/ui/DatePicker';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { usePageChrome } from '../components/layout/ShellContext';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { springBouncy, rowDelay } from '../lib/motion';
import { parseCSV } from '../lib/csv';

// Settings (Figma "Settings · General / Holidays") + Company leave.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hm = (t) => (t ? String(t).slice(0, 5) : '');
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const clock = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** The editable part of the rules, as the form holds it. */
function fromRules(r = {}) {
  return {
    company_name: r.company_name || '',
    shift_start: hm(r.shift_start || r.late_arrival_time || '09:00'),
    grace_period_minutes: String(r.grace_period_minutes ?? 15),
    weekend_days: [...(r.weekend_days || ['Sunday'])].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)),
    working_hours_per_day: String(r.working_hours_per_day ?? 8),
    ot_min_minutes: String(r.ot_min_minutes ?? 30),
  };
}

function Card({ icon, title, children, index = 0 }) {
  return (
    <section style={rowDelay(index, 60)} className="animate-rise rounded-card border border-border bg-surface p-5 flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-title-lg font-semibold"><Icon name={icon} size={20} />{title}</h2>
      {children}
    </section>
  );
}

function General({ rules, form, setForm }) {
  const grace = Number(form.grace_period_minutes) || 0;
  const lateAfter = form.shift_start ? clock(toMin(form.shift_start) + grace) : null;
  const hasOtMin = rules && 'ot_min_minutes' in rules;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleDay = (d) => setForm((f) => ({
    ...f,
    weekend_days: f.weekend_days.includes(d) ? f.weekend_days.filter((x) => x !== d) : [...f.weekend_days, d].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)),
  }));

  return (
    <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-4 items-start max-w-[1140px]">
      <Card icon="building" title="Company" index={0}>
        <Field label="Company name" hint="Shown on salary slips and exports">
          <Input value={form.company_name} onChange={set('company_name')} placeholder="e.g. Building Solutions India Pvt. Ltd." />
        </Field>
      </Card>

      <Card icon="late" title="Late arrival" index={1}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default shift start"><Input type="time" value={form.shift_start} onChange={set('shift_start')} /></Field>
          <Field label="Grace period (minutes)"><Input type="number" min={0} max={240} value={form.grace_period_minutes} onChange={set('grace_period_minutes')} /></Field>
        </div>
        <div className="flex gap-2 px-3 py-2 rounded-control bg-input text-caption text-text-secondary">
          <Icon name="info" size={16} />
          <span>{lateAfter ? <>The default late cutoff is <b className="text-text">{lateAfter}</b>. </> : null}Set a device’s reporting time or late cutoff under Devices → Edit.</span>
        </div>
      </Card>

      <Card icon="weekend" title="Weekly off days" index={2}>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {WEEKDAYS.map((d) => (
            <label key={d} className="flex items-center gap-2 text-body cursor-pointer select-none">
              <input type="checkbox" checked={form.weekend_days.includes(d)} onChange={() => toggleDay(d)} className="size-4 accent-[var(--color-brand)]" />
              {d}
            </label>
          ))}
        </div>
        <div className="text-caption text-text-tertiary">Weekly offs are paid. Changing them recalculates this month’s attendance.</div>
      </Card>

      <Card icon="overtime" title="Overtime" index={3}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="After (hours / day)"><Input type="number" min={1} max={16} step="0.5" value={form.working_hours_per_day} onChange={set('working_hours_per_day')} /></Field>
          <Field label="Minimum (minutes)">
            <Input type="number" min={0} max={240} value={form.ot_min_minutes} disabled={!hasOtMin} title={hasOtMin ? '' : 'Available after database update 008'} onChange={set('ot_min_minutes')} />
          </Field>
        </div>
        <div className="text-caption text-text-tertiary">
          Hours beyond {Number(form.working_hours_per_day) || 8} h a day count when they add up to at least {Number(form.ot_min_minutes) || 0} minutes,
          paid at monthly salary ÷ 30 ÷ 9 per hour. Only for eligible employees, at devices that count overtime.
        </div>
      </Card>

      <Card icon="refresh" title="Automatic sync" index={4}>
        <div className="flex items-center gap-2 h-8 px-2.5 rounded-control bg-input text-body">Every 5 minutes</div>
        <div className="text-caption text-text-tertiary">Runs on the office PC agent, plus a full check at 1:30 AM. It is set on that PC, not here.</div>
      </Card>
    </div>
  );
}

function Holidays({ year, setYear, holidays, loading, onChanged, formRef }) {
  const holidayMenu = useContextMenu();
  const [draft, setDraft] = useState({ holiday_date: '', holiday_name: '' });
  const [editing, setEditing] = useState(null); // holiday being edited
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);

  const startEdit = (h) => { setEditing(h); setDraft({ holiday_date: String(h.holiday_date).slice(0, 10), holiday_name: h.holiday_name }); formRef.current?.querySelector('input')?.focus(); };
  const cancel = () => { setEditing(null); setDraft({ holiday_date: '', holiday_name: '' }); };

  const save = async () => {
    if (!draft.holiday_date || !draft.holiday_name.trim()) return;
    setBusy(true);
    try {
      // No "update" endpoint: replace the old holiday (both steps recalculate attendance).
      if (editing) await api.deleteHoliday(editing.id);
      await api.addHoliday({ holiday_date: draft.holiday_date, holiday_name: draft.holiday_name.trim() });
      toast.success(editing ? 'Holiday updated' : `${draft.holiday_name.trim()} added — it counts as a paid day off`);
      cancel();
      onChanged();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    try { await api.deleteHoliday(toDelete.id); toast.success(`${toDelete.holiday_name} removed`); setToDelete(null); onChanged(); } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-1 @4xl:grid-cols-[380px_1fr] gap-4 items-start">
      <section ref={formRef} className="animate-rise rounded-card border border-border bg-surface p-5 flex flex-col gap-3">
        <h2 className="text-title-lg font-semibold">{editing ? 'Edit holiday' : 'Add holiday'}</h2>
        <Field label="Date"><DatePicker value={draft.holiday_date} onChange={(v) => setDraft((d) => ({ ...d, holiday_date: v }))} placeholder="Pick a date" /></Field>
        <Field label="Holiday name">
          <Input value={draft.holiday_name} placeholder="e.g. Diwali" onChange={(e) => setDraft((d) => ({ ...d, holiday_name: e.target.value }))}
            onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
        <div className="flex gap-2">
          {editing && <Button variant="ghost" onClick={cancel}>Cancel</Button>}
          <Button className="flex-1" variant="primary" icon={editing ? 'check' : 'plus'} disabled={busy || !draft.holiday_date || !draft.holiday_name.trim()} onClick={save}>
            {busy ? 'Saving…' : editing ? 'Save holiday' : 'Add holiday'}
          </Button>
        </div>
        <div className="text-caption text-text-tertiary">Holidays are paid and never counted as absent. Adding one for a past day recalculates that day.</div>
      </section>

      <section className="animate-rise rounded-card border border-border bg-surface overflow-hidden" style={rowDelay(1, 60)}>
        <div className="flex items-center gap-1 px-4 py-3 border-b border-border">
          <IconButton icon="chevron-left" onClick={() => setYear(year - 1)} title="Previous year" />
          <span key={year} className="animate-rise text-title-lg font-semibold">{year}</span>
          <IconButton icon="chevron-right" onClick={() => setYear(year + 1)} title="Next year" />
          <span className="ml-auto text-caption text-text-tertiary">{holidays.length} holiday{holidays.length === 1 ? '' : 's'} · paid, not counted as absent</span>
        </div>
        {loading && !holidays.length && <div className="p-4"><div className="h-24 rounded bg-hover animate-pulse" /></div>}
        {!loading && !holidays.length && <div className="px-4 py-12 text-center text-body text-text-tertiary">No holidays for {year} yet</div>}
        {holidays.map((h, i) => {
          const d = new Date(`${String(h.holiday_date).slice(0, 10)}T00:00:00`);
          return (
            <div key={h.id}
              onContextMenu={(event) => holidayMenu.openFor(event, [
                { label: 'Edit holiday', icon: 'edit', onClick: () => startEdit(h) },
                { label: 'Remove holiday…', icon: 'trash', danger: true, disabled: busy, onClick: () => setToDelete(h) },
              ])}
              style={rowDelay(i, 30)} className={`animate-rise group flex items-center gap-3 px-4 py-2.5 border-b border-border last:border-b-0 ${editing?.id === h.id ? 'bg-selected' : 'hover:bg-subtle'}`}>
              <div className="w-10 py-1 rounded-control bg-brand-subtle text-link text-center leading-none">
                <div className="text-caption font-semibold">{d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}</div>
                <div className="text-title-lg font-semibold">{d.getDate()}</div>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-body font-semibold truncate">{h.holiday_name}</div>
                <div className="text-caption text-text-tertiary">{d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</div>
              </div>
              <IconButton icon="edit" title="Edit" onClick={() => startEdit(h)} />
              <IconButton icon="trash" title="Remove" onClick={() => setToDelete(h)} />
            </div>
          );
        })}
      </section>

      <Menu {...holidayMenu.menuProps} />
      <ConfirmDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} title={`Remove ${toDelete?.holiday_name}?`}
        message="If the day has passed, it is recalculated — anyone who didn't punch that day becomes absent."
        confirmLabel="Remove" danger loading={busy} onConfirm={remove} />
    </div>
  );
}

export default function Settings() {
  const [tab, setTab] = useState('general');
  const [year, setYear] = useState(new Date().getFullYear());
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const holidayForm = useRef(null);
  const importInput = useRef(null);

  const { data: rulesRes, loading, error, refetch } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const { data: holRes, loading: holLoading, refetch: refetchHol } = useQuery(CK.holidays(year), () => api.getHolidays(year), { ttl: 5 * 60_000 });
  const rules = rulesRes?.data;
  const holidays = useMemo(() => [...(holRes?.data || [])].sort((a, b) => String(a.holiday_date).localeCompare(String(b.holiday_date))), [holRes]);

  const saved = useMemo(() => (rules ? fromRules(rules) : null), [rules]);
  useEffect(() => { if (saved && !form) setForm(saved); }, [saved, form]);
  const dirty = Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(saved));

  const save = async () => {
    setSaving(true);
    try {
      const weekChanged = JSON.stringify(form.weekend_days) !== JSON.stringify(saved.weekend_days);
      await Promise.all([
        form.company_name !== saved.company_name ? api.updateCompanySettings({ company_name: form.company_name.trim() }) : null,
        api.updateAttendanceRules({
          shift_start: `${form.shift_start}:00`,
          late_arrival_time: `${form.shift_start}:00`, // older screens read this one
          grace_period_minutes: Number(form.grace_period_minutes) || 0,
          weekend_days: form.weekend_days,
          working_hours_per_day: Number(form.working_hours_per_day) || 8,
          ...(rules && 'ot_min_minutes' in rules ? { ot_min_minutes: Number(form.ot_min_minutes) || 0 } : {}),
        }),
      ]);
      invalidate.settings();
      const res = await refetch();
      setForm(fromRules(res?.data || { ...rules, ...form }));
      toast.success(weekChanged ? 'Settings saved — this month’s attendance was recalculated' : 'Settings saved');
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  };

  const importHolidays = async (file) => {
    if (!file) return;
    const { rows } = parseCSV(await file.text());
    const items = rows.map((r) => ({ holiday_date: (r.holiday_date || r.date || '').trim(), holiday_name: (r.holiday_name || r.name || '').trim() }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.holiday_date) && r.holiday_name);
    if (!items.length) { toast.error('No rows found — use columns date,name with dates like 2026-10-20'); return; }
    const results = await Promise.allSettled(items.map((h) => api.addHoliday(h)));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    invalidate.holidays();
    refetchHol();
    if (ok === items.length) toast.success(`${ok} holidays imported`); else toast.error(`${ok} of ${items.length} imported (duplicates or bad rows skipped)`);
  };

  usePageChrome({
    status: tab === 'general' ? (dirty ? 'Unsaved changes' : 'All changes saved') : tab === 'holidays' ? `${holidays.length} holidays in ${year}` : 'Company leave',
    busy: saving,
    groups: tab === 'general' ? [
      { label: 'Changes', items: [
        { label: 'Save', icon: 'check', primary: true, disabled: !dirty || saving, onClick: save },
        { label: 'Discard', icon: 'close', size: 'small', disabled: !dirty || saving, onClick: () => setForm(saved) },
      ] },
    ] : tab === 'holidays' ? [
      { label: 'Holidays', items: [
        { label: 'Add holiday', icon: 'holiday', primary: true, onClick: () => holidayForm.current?.querySelector('button, input')?.focus() },
        { label: 'Import list', icon: 'import', size: 'small', onClick: () => importInput.current?.click(), title: 'CSV with columns date,name' },
      ] },
    ] : [],
  });

  const TABS = [['general', 'General'], ['holidays', 'Holidays', holidays.length], ['leave', 'Company leave']];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto @container">
      <div className="px-4 sm:px-6 pt-5 pb-6 flex flex-col gap-4">
        <h1 className="text-display font-semibold">Settings</h1>
        <div role="tablist" className="flex items-end gap-1 border-b border-border">
          {TABS.map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`relative flex items-center gap-1.5 px-2.5 pb-2 pt-1 text-body font-medium ${tab === id ? 'text-text' : 'text-text-secondary hover:text-text'}`}>
              {label}
              {count != null && <span className={`px-1.5 rounded-full text-caption ${tab === id ? 'bg-brand-subtle text-link' : 'bg-pressed text-text-secondary'}`}>{count}</span>}
              {id === 'general' && dirty && <span className="size-1.5 rounded-full bg-warning" title="Unsaved changes" />}
              {tab === id && <motion.span layoutId="settings-tab" transition={springBouncy} className="absolute left-1 right-1 -bottom-px h-[2px] rounded bg-brand" />}
            </button>
          ))}
        </div>

        {tab === 'general' && (
          error && !form ? (
            <div className="flex items-center gap-2 px-3 py-2 rounded-control bg-danger-bg text-danger text-body">
              <Icon name="alert" size={16} /> Couldn’t load settings: {error.message || String(error)}
              <button type="button" onClick={refetch} className="ml-auto font-semibold underline">Try again</button>
            </div>
          ) : !form || loading && !rules ? (
            <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-4 max-w-[1140px]">{[0, 1, 2, 3].map((i) => <div key={i} className="h-40 rounded-card bg-hover animate-pulse" />)}</div>
          ) : (
            <>
              <General rules={rules} form={form} setForm={setForm} />
              {dirty && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={springBouncy}
                  className="sticky bottom-0 flex items-center gap-3 px-4 py-2.5 rounded-card border border-border bg-surface shadow-[0_-4px_16px_rgba(0,0,0,0.06)] max-w-[1140px]">
                  <span className="size-2 rounded-full bg-warning" />
                  <span className="text-body">You have unsaved changes</span>
                  <Button className="ml-auto" variant="ghost" onClick={() => setForm(saved)} disabled={saving}>Discard</Button>
                  <Button variant="primary" icon="check" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                </motion.div>
              )}
            </>
          )
        )}
        {tab === 'holidays' && (
          <Holidays year={year} setYear={setYear} holidays={holidays} loading={holLoading} formRef={holidayForm}
            onChanged={() => { invalidate.holidays(); refetchHol(); }} />
        )}
        {tab === 'leave' && <CompanyLeaves />}
      </div>
      <input ref={importInput} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { importHolidays(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
