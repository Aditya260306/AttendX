import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Field, Input } from '../ui/Input';

const NO_CHANGE = { value: '', label: 'No change' };
const TOGGLE_OPTIONS = [NO_CHANGE, { value: 'true', label: 'Enable' }, { value: 'false', label: 'Disable' }];

export function BulkEditEmployeesModal({ count, devices, saving, onClose, onSave }) {
  const [department, setDepartment] = useState('');
  const [device, setDevice] = useState('');
  const [tracking, setTracking] = useState('');
  const [overtime, setOvertime] = useState('');

  const fields = {};
  if (department.trim()) fields.department = department.trim();
  if (device) fields.primary_device_id = device === 'none' ? null : device;
  if (tracking) fields.track_attendance = tracking === 'true';
  if (overtime) fields.overtime_eligible = overtime === 'true';

  const close = () => { if (!saving) onClose(); };

  return (
    <Modal open onClose={close} title="Bulk edit employees" subtitle={`${count} selected`}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (!saving && Object.keys(fields).length) onSave(fields);
      }}>
        <Field label="Department">
          <Input value={department} onChange={(event) => setDepartment(event.target.value)} placeholder="No change" />
        </Field>
        <Field label="Primary device">
          <Dropdown className="w-full" value={device} onChange={setDevice} options={[
            NO_CHANGE, { value: 'none', label: 'Unassign device' },
            ...devices.filter((item) => item.is_active !== false).map((item) => ({ value: item.id, label: item.name })),
          ]} />
        </Field>
        <Field label="Attendance tracking">
          <Dropdown className="w-full" value={tracking} onChange={setTracking} options={TOGGLE_OPTIONS} />
        </Field>
        <Field label="Overtime eligibility">
          <Dropdown className="w-full" value={overtime} onChange={setOvertime} options={TOGGLE_OPTIONS} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving || !Object.keys(fields).length}>
            {saving ? 'Applying…' : 'Apply changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
