import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';

export function BulkPunchModal({ open, onClose, selectedCells, onSaved }) {
  const [inTime, setInTime] = useState('09:00');
  const [outTime, setOutTime] = useState('18:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const promises = Array.from(selectedCells).map(key => {
        const [enroll_number, dateStr] = key.split(':');
        const inFull = `${dateStr}T${inTime}:00`;
        const outFull = `${dateStr}T${outTime}:00`;
        const hours = Math.max(0, (new Date(outFull) - new Date(inFull)) / 3600000);

        return api.upsertDailyAttendance({
          enroll_number: Number(enroll_number),
          work_date: dateStr,
          status: hours < 4 ? 'half-day' : 'present',
          in_time: inFull,
          out_time: outFull,
          total_hours: Number(hours.toFixed(2)),
          is_late: false,
        }).catch(() => null);
      });

      await Promise.all(promises);

      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Bulk Manual Punch (${selectedCells.size} cells)`} width={400}>
      <div className="flex flex-col gap-4">
        {error && (
          <div className="p-3 rounded-control bg-mauve/10 text-mauve text-[13px]">
            {error}
          </div>
        )}
        
        <div className="flex gap-4">
          <Field label="Check In" className="flex-1">
            <Input type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} />
          </Field>
          <Field label="Check Out" className="flex-1">
            <Input type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} />
          </Field>
        </div>

        <div className="flex justify-end gap-2 mt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving || selectedCells.size === 0}>
            {saving ? 'Saving...' : 'Save Punches'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
