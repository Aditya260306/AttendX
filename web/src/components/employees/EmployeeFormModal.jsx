import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Input';
import { Dropdown } from '../ui/Dropdown';
import { DatePicker } from '../ui/DatePicker';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';

const EMPLOYMENT_TYPES = [
  { value: 'full-time', label: 'Full-time' },
  { value: 'part-time', label: 'Part-time' },
  { value: 'contract', label: 'Contract' },
];

const EMPTY = {
  enroll_number: '',
  name: '',
  email: '',
  phone: '',
  department: '',
  designation: '',
  employment_type: 'full-time',
  joining_date: '',
  base_salary: '',
  overtime_eligible: true,
};

const toDateInputValue = (value) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(String(value))) return String(value).slice(0, 10);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

export function EmployeeFormModal({ open, onClose, employee, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [devices, setDevices] = useState([]);

  const isEdit = !!employee;

  useEffect(() => {
    api.getDevices().then((res) => {
      setDevices(res.data || []);
    }).catch(console.error);
  }, []);

  useEffect(() => {
    if (!open) return;
    setForm(
      employee
        ? {
            enroll_number: employee.enroll_number,
            name: employee.name || '',
            email: employee.email || '',
            phone: employee.phone || '',
            department: employee.department || '',
            designation: employee.designation || '',
            employment_type: employee.employment_type || 'full-time',
            joining_date: toDateInputValue(employee.joining_date),
            base_salary: employee.base_salary || '',
            primary_device_id: employee.primary_device_id || '',
            overtime_eligible: employee.overtime_eligible !== false,
          }
        : EMPTY
    );
    setError(null);
  }, [open, employee]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.name || !form.enroll_number || !form.base_salary) {
      setError('Enrollment number, name, and base salary are required');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        enroll_number: Number(form.enroll_number),
        base_salary: Number(form.base_salary),
        joining_date: form.joining_date || null,
        primary_device_id: form.primary_device_id || null,
        overtime_eligible: form.overtime_eligible,
      };
      if (isEdit) {
        await api.updateEmployee(employee.id, payload);
        toast.success('Employee updated');
      } else {
        await api.createEmployee(payload);
        toast.success('Employee created');
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
      toast.error(`Error: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit employee' : 'Add employee'} width={440}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Enrollment #">
            <Input
              type="number"
              value={form.enroll_number}
              onChange={set('enroll_number')}
              disabled={isEdit}
              placeholder="1006"
            />
          </Field>
          <Field label="Full name">
            <Input value={form.name} onChange={set('name')} placeholder="Jane Cooper" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set('email')} placeholder="jane@company.com" />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set('phone')} placeholder="9876543210" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Department">
            <Input value={form.department} onChange={set('department')} placeholder="IT" />
          </Field>
          <Field label="Designation">
            <Input value={form.designation} onChange={set('designation')} placeholder="Developer" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Employment type">
            <Dropdown
              value={form.employment_type}
              onChange={(v) => setForm((f) => ({ ...f, employment_type: v }))}
              options={EMPLOYMENT_TYPES}
              className="w-full"
            />
          </Field>
          <Field label="Base salary">
            <Input type="number" value={form.base_salary} onChange={set('base_salary')} placeholder="50000" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Joining date">
            <DatePicker
              value={form.joining_date}
              onChange={(v) => setForm((f) => ({ ...f, joining_date: v }))}
              className="w-full"
            />
          </Field>
          <Field label="Primary device (Optional)">
            <Dropdown
              value={form.primary_device_id}
              onChange={(v) => setForm((f) => ({ ...f, primary_device_id: v }))}
              options={[{ value: '', label: 'All Devices (None)' }, ...devices.map(d => ({ value: d.id, label: d.name }))]}
              className="w-full"
            />
          </Field>
        </div>

        <label className="flex items-center gap-3 cursor-pointer select-none">
          <div className="relative">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={!!form.overtime_eligible}
              onChange={(e) => setForm((f) => ({ ...f, overtime_eligible: e.target.checked }))}
            />
            <div className="w-9 h-5 rounded-full bg-[var(--color-hairline-strong)] peer-checked:bg-[var(--color-sage)] transition-colors" />
            <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
          </div>
          <div>
            <div className="text-[13px] font-medium text-ink">Overtime eligible</div>
            <div className="text-[11.5px] text-ink-muted">Include in overtime pay calculation</div>
          </div>
        </label>

        {error && <div className="text-[13px] text-mauve">{error}</div>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add employee'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
