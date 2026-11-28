import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Field, Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { EditAttendanceModal } from './EditAttendanceModal';
import { todayISO } from '../../lib/format';

// Ribbon "Manual punch": pick the employee and day, then edit that day's in/out times.
export function ManualPunchModal({ open, onClose, employees = [], attendanceFor, onSaved }) {
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [step, setStep] = useState('pick');

  useEffect(() => {
    if (open) { setStep('pick'); setEmployeeId(''); setDate(todayISO()); }
  }, [open]);

  const sorted = useMemo(() => [...employees].sort((a, b) => String(a.name).localeCompare(String(b.name))), [employees]);
  const employee = sorted.find((e) => String(e.id) === employeeId);

  if (!open) return null;
  if (step === 'edit' && employee) {
    return (
      <EditAttendanceModal
        open
        onClose={onClose}
        employee={employee}
        date={date}
        existingRecord={attendanceFor?.(employee, date) || null}
        onSaved={() => { onSaved?.(); onClose(); }}
      />
    );
  }

  return (
    <Modal open onClose={onClose} title="Manual punch" subtitle="Choose who and which day" width={400}>
      <div className="flex flex-col gap-4">
        <Field label="Employee">
          <select
            autoFocus
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="h-8 w-full rounded-control border border-border bg-surface px-2 text-body outline-none focus:border-brand"
          >
            <option value="">Select an employee…</option>
            {sorted.map((e) => <option key={e.id} value={e.id}>{e.name} · #{e.enroll_number}</option>)}
          </select>
        </Field>
        <Field label="Day">
          <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!employee || !date} onClick={() => setStep('edit')}>Next</Button>
        </div>
      </div>
    </Modal>
  );
}
