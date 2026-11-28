import { useEffect, useState } from 'react';
import { Card, CardHeader } from '../ui/Card';
import { Field, Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';
import { formatCurrency } from '../../lib/format';

const FIELDS = [{ key: 'base_salary', label: 'Base salary (monthly)' }];

export function SalaryStructureTab({ employee, onSaved }) {
  const [structure, setStructure] = useState(null);
  const [form, setForm] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  const load = () => {
    setLoading(true);
    api
      .getSalaryStructure(employee.id)
      .then((res) => {
        setStructure(res.data);
        setForm(
          res.data || { base_salary: employee.base_salary || 0 }
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(load, [employee.id]);

  const baseSalary = Number(form.base_salary || 0);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await api.updateSalaryStructure(employee.id, { base_salary: form.base_salary });
      setSaved(true);
      load();
      onSaved?.(); // re-fetch the parent employee so profile stat card stays in sync
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-40 rounded-control bg-[var(--color-hairline)] animate-pulse" />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2">
        <Card>
          <CardHeader
            title="Salary structure"
            subtitle={structure ? `Effective from ${new Date(structure.effective_from).toLocaleDateString()}` : 'No structure set yet'}
          />
          <div className="p-6 pt-3 grid grid-cols-2 gap-4">
            {FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <Input
                  type="number"
                  value={form[f.key] ?? 0}
                  onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
          {error && <div className="px-6 pb-2 text-[13px] text-mauve">{error}</div>}
          <div className="flex items-center gap-3 px-6 pb-6">
            <Button variant="primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save new structure'}
            </Button>
            {saved && <span className="text-[12.5px] text-sage font-medium">Saved</span>}
          </div>
        </Card>
      </div>

      <Card className="p-6 flex flex-col gap-4 h-fit">
        <div>
          <div className="text-[12px] text-ink-muted mb-1">Base salary</div>
          <div className="font-serif text-[22px] text-ink">{formatCurrency(baseSalary)}</div>
        </div>
        <div className="pt-3 border-t border-[var(--color-hairline)] text-[12.5px] text-ink-secondary leading-relaxed">
          Paid as {formatCurrency(baseSalary / 30)} per paid day, plus overtime. No PF or tax is deducted.
        </div>
      </Card>
    </div>
  );
}
