import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Input';
import { Dropdown } from '../ui/Dropdown';
import { Button } from '../ui/Button';
import { api } from '../../lib/api';
import { formatDateLabel } from '../../lib/format';

export function EditAttendanceModal({ open, onClose, employee, date, existingRecord, onSaved }) {
  const [status, setStatus] = useState('present');
  const [inTime, setInTime] = useState('09:00');
  const [outTime, setOutTime] = useState('18:00');
  const [discardOvertime, setDiscardOvertime] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setStatus(existingRecord?.status || 'present');
    setInTime(existingRecord?.in_time ? existingRecord.in_time.slice(11, 16) : '09:00');
    setOutTime(existingRecord?.out_time ? existingRecord.out_time.slice(11, 16) : '18:00');
    setDiscardOvertime(existingRecord?.discard_overtime || false);
    setError(null);
  }, [open, existingRecord]);

  if (!employee || !date) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const hasTimes = status !== 'absent';
      const inFull = hasTimes ? `${date}T${inTime}:00` : null;
      const outFull = hasTimes ? `${date}T${outTime}:00` : null;
      const hours = hasTimes
        ? Math.max(0, (new Date(outFull) - new Date(inFull)) / 3600000)
        : 0;

      await api.upsertDailyAttendance({
        enroll_number: employee.enroll_number,
        work_date: date,
        status,
        in_time: inFull,
        out_time: outFull,
        total_hours: Number(hours.toFixed(2)),
        is_late: false,
        discard_overtime: discardOvertime,
      });

      onSaved?.({
        status,
        in_time: inFull,
        out_time: outFull,
        total_hours: Number(hours.toFixed(2)),
        is_late: false,
        discard_overtime: discardOvertime,
      });
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Edit attendance" subtitle={`${employee.name} · ${formatDateLabel(date)}`}>
      <div className="flex flex-col gap-4">
        <Field label="Status">
          <Dropdown
            value={status}
            onChange={setStatus}
            className="w-full"
            options={[
              { value: 'present', label: 'Present' },
              { value: 'half-day', label: 'Half-day' },
              { value: 'absent', label: 'Absent' },
            ]}
          />
        </Field>

        {status !== 'absent' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="In time">
              <Input type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} />
            </Field>
            <Field label="Out time">
              <Input type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} />
            </Field>
          </div>
        )}

        {status !== 'absent' && (
          <label className="flex items-center gap-2 text-[13px] text-mauve cursor-pointer">
            <input
              type="checkbox"
              checked={discardOvertime}
              onChange={(e) => setDiscardOvertime(e.target.checked)}
              className="rounded border-slate-300"
            />
            Discard Overtime
          </label>
        )}

        {error && <div className="text-[13px] text-mauve">{error}</div>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
