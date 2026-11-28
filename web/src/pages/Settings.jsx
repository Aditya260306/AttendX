import { useEffect, useState } from 'react';
import { Save, Clock, CalendarDays, CheckCircle2, AlertCircle, Plus, Trash2, Palmtree, Timer } from 'lucide-react';
import { CompanyLeaves } from '../components/settings/CompanyLeaves';
import { Topbar } from '../components/layout/Topbar';
import { Card, CardHeader } from '../components/ui/Card';
import { Field, Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { api, CK, invalidate } from '../lib/api';
import { useQuery } from '../lib/useQuery';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const TABS = [
  { id: 'general',  label: 'General',  icon: Clock },
  { id: 'holidays', label: 'Holidays', icon: CalendarDays },
  { id: 'leave',    label: 'Company leave', icon: Palmtree },
];

const toTimeInput = (hms) => (hms ? hms.slice(0, 5) : '');
const fromTimeInput = (hm) => (hm ? `${hm}:00` : null);

function StatusBanner({ saved, error }) {
  if (!saved && !error) return null;
  return (
    <div
      className={`flex items-center gap-2 px-4 py-2.5 rounded-control text-[13px] font-medium ${
        saved ? 'text-sage bg-sage-soft' : 'text-mauve bg-mauve-soft'
      }`}
    >
      {saved ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
      {saved ? 'Settings saved successfully' : error}
    </div>
  );
}

export default function Settings() {
  const [form, setForm]     = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState(null);
  const [saved, setSaved]   = useState(false);
  const [tab, setTab]       = useState('general');

  const [newHoliday, setNewHoliday]       = useState({ holiday_date: '', holiday_name: '' });
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [deletingId, setDeletingId]       = useState(null);

  const year = new Date().getFullYear();
  const { data: settingsRaw, loading, error: loadError, refetch: reload } = useQuery(CK.settings, () => api.getAttendanceRules(), { ttl: 5 * 60_000 });
  const { data: holRaw, loading: holidayLoading, refetch: reloadHolidays } = useQuery(CK.holidays(year), () => api.getHolidays(year), { ttl: 5 * 60_000 });

  const holidays = holRaw?.data ?? holRaw ?? [];

  useEffect(() => {
    const raw = settingsRaw?.data ?? settingsRaw;
    if (raw && !form) setForm(raw);
  }, [settingsRaw, form]);

  const toggleWeekendDay = (day) => {
    setForm((f) => {
      const days = f.weekend_days || [];
      return { ...f, weekend_days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] };
    });
  };

  const lateTime  = form?.late_input ?? toTimeInput(form?.late_arrival_time);
  const graceMins = Number(form?.grace_period_minutes) || 0;

  const effectiveLateAfter = (() => {
    if (!lateTime) return null;
    const [h, m] = lateTime.split(':').map(Number);
    const total = h * 60 + m + graceMins;
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  })();

  const handleSave = async () => {
    setSaving(true); setError(null); setSaved(false);
    try {
      await Promise.all([
        api.updateCompanySettings({ company_name: form.company_name }),
        api.updateAttendanceRules({
          late_arrival_time:    fromTimeInput(lateTime),
          grace_period_minutes: graceMins,
          weekend_days:         form.weekend_days || [],
          working_hours_per_day: Number(form.working_hours_per_day) || 8,
          overtime_rate:         Number(form.overtime_rate) || 1,
          // Column exists only after database update 008.
          ...('ot_min_minutes' in form ? { ot_min_minutes: Number(form.ot_min_minutes) || 0 } : {}),
        }),
      ]);
      setSaved(true);
      setTimeout(() => setSaved(false), 4000);
      invalidate.settings();
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddHoliday = async () => {
    if (!newHoliday.holiday_date || !newHoliday.holiday_name) return;
    setAddingHoliday(true);
    try {
      await api.addHoliday(newHoliday);
      setNewHoliday({ holiday_date: '', holiday_name: '' });
      invalidate.holidays();
      reloadHolidays();
    } catch (e) { setError(e.message); }
    finally { setAddingHoliday(false); }
  };

  const handleDeleteHoliday = async (id) => {
    setDeletingId(id);
    try { await api.deleteHoliday(id); invalidate.holidays(); reloadHolidays(); }
    catch (e) { setError(e.message); }
    finally { setDeletingId(null); }
  };

  if (loadError && !form) {
    return (
      <>
        <Topbar title="Settings" subtitle="Company &amp; attendance policy" />
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-7">
          <StatusBanner error={`Couldn't load settings: ${loadError}`} />
          <Button variant="secondary" onClick={reload}>Try again</Button>
        </div>
      </>
    );
  }

  if (loading || !form) {
    return (
      <>
        <Topbar title="Settings" subtitle="Company &amp; attendance policy" />
        <div className="flex-1 overflow-y-auto p-7">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {[1, 2].map((i) => <div key={i} className="h-64 rounded-card bg-[var(--color-hairline)] animate-pulse" />)}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="Settings" subtitle="Company &amp; attendance policy" />

      <div className="flex-1 overflow-y-auto p-7">

        {/* Tab nav + save */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--color-hairline)] mb-6">
          <div className="flex items-center gap-1">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-4 py-2.5 -mb-px border-b-2 text-[13px] font-medium transition-colors ${
                  tab === id ? 'text-ink border-sage' : 'text-ink-muted border-transparent hover:text-ink'
                }`}
              >
                <Icon size={13} strokeWidth={1.75} />
                {label}
              </button>
            ))}
          </div>
          {tab === 'general' && (
            <div className="flex items-center gap-3 pb-2">
              <StatusBanner saved={saved} error={error} />
              <Button variant="primary" icon={Save} onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          )}
        </div>

        {tab === 'general' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

            <Card>
              <CardHeader title="Company" subtitle="Shown on reports and exports" />
              <div className="p-6 pt-3">
                <Field label="Company name">
                  <Input
                    value={form.company_name || ''}
                    onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
                    placeholder="e.g. Sunrise Industries Pvt. Ltd."
                  />
                </Field>
              </div>
            </Card>

            <Card>
              <CardHeader title="Late arrival" subtitle="When an employee is marked late" />
              <div className="p-6 pt-3 flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Mark late after">
                    <Input type="time" value={lateTime} onChange={(e) => setForm((f) => ({ ...f, late_input: e.target.value }))} />
                  </Field>
                  <Field label="Grace period (mins)">
                    <Input
                      type="number" min={0} max={120} placeholder="0"
                      value={form.grace_period_minutes ?? 0}
                      onChange={(e) => setForm((f) => ({ ...f, grace_period_minutes: e.target.value }))}
                    />
                  </Field>
                </div>
                <div className="text-[12.5px] text-ink-secondary leading-relaxed">
                  {effectiveLateAfter && <>Employees arriving after <span className="font-medium text-ink">{effectiveLateAfter}</span> are marked late. </>}
                  Devices with their own shift start (Devices → Edit) use that time instead.
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Weekend days" subtitle="Excluded from working day calculations" />
              <div className="p-6 pt-3 grid grid-cols-4 gap-2">
                {WEEKDAYS.map((day) => {
                  const active = (form.weekend_days || []).includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekendDay(day)}
                      className={`h-10 rounded-control text-[13px] font-medium border transition-colors ${
                        active
                          ? 'bg-sage text-white border-sage'
                          : 'text-ink-secondary border-[var(--color-hairline)] hover:bg-[var(--color-hairline)]'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card>
              <CardHeader title="Overtime" subtitle="Who gets overtime is set per employee and per device" />
              <div className="p-6 pt-3 flex flex-col gap-4">
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Overtime after (hours/day)">
                    <Input type="number" min={1} max={16} step="0.5" value={form.working_hours_per_day ?? 8}
                      onChange={(e) => setForm((f) => ({ ...f, working_hours_per_day: e.target.value }))} />
                  </Field>
                  <Field label="Minimum overtime (min)">
                    <Input type="number" min={0} max={240} value={form.ot_min_minutes ?? 30} disabled={!('ot_min_minutes' in form)}
                      title={'ot_min_minutes' in form ? '' : 'Available after database update 008'}
                      onChange={(e) => setForm((f) => ({ ...f, ot_min_minutes: e.target.value }))} />
                  </Field>
                  <Field label="Overtime rate (×)">
                    <Input type="number" min={0} max={5} step="0.25" value={form.overtime_rate ?? 1}
                      onChange={(e) => setForm((f) => ({ ...f, overtime_rate: e.target.value }))} />
                  </Field>
                </div>
                <div className="flex items-start gap-2 text-[12.5px] text-ink-secondary leading-relaxed">
                  <Timer size={14} className="mt-0.5 shrink-0 text-ink-muted" />
                  <span>
                    Hours worked beyond {Number(form.working_hours_per_day) || 8} h a day count as overtime if they add up to at least{' '}
                    {Number(form.ot_min_minutes ?? 30)} minutes, paid at {Number(form.overtime_rate) || 1}× the hourly rate
                    (monthly salary ÷ 30 ÷ {Number(form.working_hours_per_day) || 8}). Only for employees marked eligible, at devices that count overtime.
                  </span>
                </div>
              </div>
            </Card>

          </div>
        )}

        {tab === 'leave' && <CompanyLeaves />}

        {tab === 'holidays' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

            <Card>
              <CardHeader title="Add holiday" subtitle={`Public holidays for ${year} — marked as non-working days`} />
              <div className="p-6 pt-3 flex flex-col gap-4">
                <Field label="Date">
                  <Input
                    type="date"
                    value={newHoliday.holiday_date}
                    onChange={(e) => setNewHoliday((h) => ({ ...h, holiday_date: e.target.value }))}
                  />
                </Field>
                <Field label="Holiday name">
                  <Input
                    value={newHoliday.holiday_name}
                    onChange={(e) => setNewHoliday((h) => ({ ...h, holiday_name: e.target.value }))}
                    placeholder="e.g. Diwali, Republic Day…"
                    onKeyDown={(e) => e.key === 'Enter' && handleAddHoliday()}
                  />
                </Field>
                <Button
                  variant="primary"
                  icon={Plus}
                  onClick={handleAddHoliday}
                  disabled={addingHoliday || !newHoliday.holiday_date || !newHoliday.holiday_name}
                >
                  {addingHoliday ? 'Adding…' : 'Add holiday'}
                </Button>
                {error && <StatusBanner error={error} />}
              </div>
            </Card>

            <Card>
              <CardHeader title="Holiday list" subtitle={`${holidays.length} holiday${holidays.length !== 1 ? 's' : ''} configured`} />
              <div className="px-5 pb-5 pt-3 max-h-[480px] overflow-y-auto">
                {holidayLoading ? (
                  <div className="flex flex-col gap-2">
                    {[1, 2, 3].map((i) => <div key={i} className="h-14 rounded-control bg-[var(--color-hairline)] animate-pulse" />)}
                  </div>
                ) : holidays.length === 0 ? (
                  <div className="py-10 text-center text-[13px] text-ink-muted">No holidays configured for this year</div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {holidays.map((h) => {
                      const d = new Date(h.holiday_date + 'T00:00:00');
                      return (
                        <div key={h.id} className="flex items-center gap-3 px-3 py-2.5 rounded-control border border-[var(--color-hairline)]">
                          <div className="w-10 h-10 rounded-control flex flex-col items-center justify-center shrink-0 text-white text-[10px] font-bold leading-tight bg-mauve">
                            <span>{d.toLocaleDateString('en', { month: 'short' }).toUpperCase()}</span>
                            <span className="text-[16px] leading-none">{d.getDate()}</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[13.5px] font-medium text-ink">{h.holiday_name}</div>
                            <div className="text-[12px] text-ink-muted">
                              {d.toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteHoliday(h.id)}
                            disabled={deletingId === h.id}
                            title="Delete holiday"
                            className="w-7 h-7 flex items-center justify-center rounded-control hover:bg-mauve-soft text-ink-muted hover:text-mauve transition-colors disabled:opacity-50"
                          >
                            <Trash2 size={13} strokeWidth={2} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

          </div>
        )}

      </div>
    </>
  );
}
