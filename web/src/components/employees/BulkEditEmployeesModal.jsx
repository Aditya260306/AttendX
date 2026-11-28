import { useState, useEffect } from 'react';
import { Server, Users } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';

export function BulkEditEmployeesModal({ open, onClose, selectedIds, onAssigned }) {
  const [devices, setDevices] = useState([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [overtimeEligible, setOvertimeEligible] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      api.getDevices().then((res) => setDevices(res.data || [])).catch(console.error);
      setSelectedDevice('');
      setOvertimeEligible('');
    }
  }, [open]);

  const handleSave = async () => {
    if (!selectedDevice && !overtimeEligible) {
      toast.error('Please select at least one field to update');
      return;
    }
    setSaving(true);
    const assignToast = toast.loading(`Updating ${selectedIds.size} employees...`);
    try {
      await Promise.allSettled(
        [...selectedIds].map(id => {
          const payload = {};
          if (selectedDevice) {
            payload.primary_device_id = selectedDevice === 'none' ? null : selectedDevice;
          }
          if (overtimeEligible) {
            payload.overtime_eligible = overtimeEligible === 'true';
          }
          return api.updateEmployee(id, payload);
        })
      );
      toast.success('Employees updated successfully', { id: assignToast });
      onAssigned?.();
      onClose();
    } catch (e) {
      toast.error(`Update failed: ${e.message}`, { id: assignToast });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk Edit Employees"
      icon={<Users size={18} className="text-sage" />}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving || (!selectedDevice && !overtimeEligible)}>
            Apply Changes
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <p className="text-[13px] text-ink-muted">
          You are updating <strong>{selectedIds?.size || 0}</strong> selected employees. 
          Fields left as "No change" will keep their current values.
        </p>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-ink-muted uppercase tracking-wide px-1">
              Primary Device
            </label>
            <Dropdown
              value={selectedDevice}
              onChange={setSelectedDevice}
              options={[
                { value: '', label: 'No change' },
                { value: 'none', label: 'None (Do not sync)' },
                ...devices.map(d => ({ value: d.id, label: d.name }))
              ]}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-ink-muted uppercase tracking-wide px-1">
              Overtime Eligibility
            </label>
            <Dropdown
              value={overtimeEligible}
              onChange={setOvertimeEligible}
              options={[
                { value: '', label: 'No change' },
                { value: 'true', label: 'Eligible for overtime' },
                { value: 'false', label: 'Not eligible' }
              ]}
              className="w-full"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
