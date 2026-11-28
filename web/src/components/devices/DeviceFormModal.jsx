import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';

const EMPTY = {
  machine_id: '',
  name: '',
  ip_address: '',
  port: '4370',
  model: '',
  serial_number: '',
  firmware: '',
  mac_address: '',
  device_group: '',
  shift_start: '',
  late_after: '',
  overtime_enabled: true,
  shift_end: '',
};

export function DeviceFormModal({ open, onClose, device, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isEdit = !!device;

  useEffect(() => {
    if (!open) return;
    setForm(
      device
        ? {
            machine_id: device.machine_id,
            name: device.name || '',
            ip_address: device.ip_address || '',
            port: device.port || '4370',
            model: device.model || '',
            serial_number: device.serial_number || '',
            firmware: device.firmware || '',
            mac_address: device.mac_address || '',
            device_group: device.device_group || '',
            shift_start: device.shift_start ? device.shift_start.slice(0, 5) : '',
            late_after: device.late_after ? device.late_after.slice(0, 5) : '',
            overtime_enabled: device.overtime_enabled !== false,
            shift_end: device.shift_end ? device.shift_end.slice(0, 5) : '',
          }
        : EMPTY
    );
    setError(null);
  }, [open, device]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.name || !form.machine_id || !form.ip_address) {
      setError('Machine ID, name, and IP address are required');
      return;
    }
    if (form.shift_start && form.late_after && form.late_after < form.shift_start) {
      setError('Mark late after must be at or after the reporting time.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { late_after, overtime_enabled, ...fields } = form;
      const payload = {
        ...fields,
        machine_id: Number(form.machine_id),
        port: Number(form.port) || 4370,
        shift_start: form.shift_start ? `${form.shift_start}:00` : null,
        // Only sent when it differs from the default, so saving works before database update 008.
        ...(overtime_enabled === false || device?.overtime_enabled === false ? { overtime_enabled } : {}),
        ...(late_after || device?.late_after ? { late_after: late_after ? `${late_after}:00` : null } : {}),
        shift_end: form.shift_end ? `${form.shift_end}:00` : null,
      };
      if (isEdit) {
        await api.updateDevice(device.id, payload);
      } else {
        await api.createDevice(payload);
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit device' : 'Add device'} width={440}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Machine ID">
            <Input
              type="number"
              value={form.machine_id}
              onChange={set('machine_id')}
              disabled={isEdit}
              placeholder="12345"
            />
          </Field>
          <Field label="Device name">
            <Input value={form.name} onChange={set('name')} placeholder="Main Entrance" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="IP address">
            <Input value={form.ip_address} onChange={set('ip_address')} placeholder="192.168.1.101" />
          </Field>
          <Field label="Port">
            <Input type="number" value={form.port} onChange={set('port')} placeholder="4370" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Device group">
            <Input value={form.device_group} onChange={set('device_group')} placeholder="IT" />
          </Field>
          <Field label="Model">
            <Input value={form.model} onChange={set('model')} placeholder="ESSL K30 Pro" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Serial number">
            <Input value={form.serial_number} onChange={set('serial_number')} placeholder="K30P-22011" />
          </Field>
          <Field label="Firmware">
            <Input value={form.firmware} onChange={set('firmware')} placeholder="6.60" />
          </Field>
        </div>

        <Field label="MAC address">
          <Input value={form.mac_address} onChange={set('mac_address')} placeholder="00:1A:2B:11:22:01" />
        </Field>

        <div>
          <div className="text-caption font-medium text-ink-muted uppercase tracking-wide mb-2">Attendance timing (IST)</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Reporting time">
              <Input type="time" value={form.shift_start} onChange={set('shift_start')} placeholder="09:00" />
            </Field>
            <Field label="Mark late after">
              <Input type="time" value={form.late_after} onChange={set('late_after')} />
            </Field>
            <Field label="Shift end">
              <Input type="time" value={form.shift_end} onChange={set('shift_end')} placeholder="18:00" />
            </Field>
          </div>
          <p className="mt-2 text-caption text-ink-muted">A blank reporting time uses the company default. A blank late cutoff uses reporting time plus the company grace period.</p>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5 accent-[var(--color-sage)]"
            checked={!!form.overtime_enabled}
            onChange={(e) => setForm((f) => ({ ...f, overtime_enabled: e.target.checked }))}
          />
          <span>
            <span className="block text-body font-medium text-ink">Count overtime at this device</span>
            <span className="block text-caption text-ink-muted">Overtime is paid only if the employee is eligible and their device counts overtime.</span>
          </span>
        </label>

        {error && <div className="text-body text-mauve">{error}</div>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add device'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
