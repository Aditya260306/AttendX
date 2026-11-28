import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Mail, Phone, Calendar, Briefcase, Pencil } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Card, CardHeader } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button, IconButton } from '../components/ui/Button';
import { StatCard } from '../components/ui/StatCard';
import { EmployeeFormModal } from '../components/employees/EmployeeFormModal';
import { SalaryStructureTab } from '../components/employees/SalaryStructureTab';
import { api } from '../lib/api';
import { currentMonth, daysInMonth, formatCurrency, formatMonthLabel, formatTime, shiftMonth } from '../lib/format';

const TABS = ['Overview', 'Attendance', 'Salary'];

export default function EmployeeProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('Overview');
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getEmployee(id);
      setEmployee(res.data);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <>
        <Topbar title="Employee" />
        <div className="flex-1 flex items-center justify-center text-[13px] text-ink-muted">Loading…</div>
      </>
    );
  }

  if (!employee) {
    return (
      <>
        <Topbar title="Employee" />
        <div className="flex-1 flex items-center justify-center text-[13px] text-ink-muted">Employee not found</div>
      </>
    );
  }

  return (
    <>
      <Topbar title={employee.name} subtitle={`#${employee.enroll_number} · ${employee.department || 'Unassigned'}`} />

      <div className="flex-1 overflow-y-auto p-7">
        <div>
          <button
            onClick={() => navigate('/employees')}
            className="flex items-center gap-1.5 text-[12.5px] text-ink-muted hover:text-ink transition-colors mb-4"
          >
            <ArrowLeft size={13} strokeWidth={2} /> Back to employees
          </button>

          <Card className="p-6 mb-5 flex items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-sage-soft flex items-center justify-center text-[20px] font-serif text-sage shrink-0">
              {employee.name?.[0]?.toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2.5">
                <h2 className="font-serif text-[20px] text-ink">{employee.name}</h2>
                <Badge status={employee.is_active ? 'good' : 'neutral'}>{employee.is_active ? 'Active' : 'Inactive'}</Badge>
              </div>
              <div className="text-[13px] text-ink-secondary mt-0.5">{employee.designation || '—'}</div>
            </div>
            <Button variant="secondary" icon={Pencil} onClick={() => setEditOpen(true)}>
              Edit
            </Button>
          </Card>

          <div className="flex items-center gap-1 mb-5 border-b border-[var(--color-hairline)]">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`relative px-4 py-2.5 text-[13.5px] font-medium transition-colors ${
                  tab === t ? 'text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t}
                {tab === t && (
                  <div className="absolute left-0 right-0 -bottom-px h-[2px] bg-sage" />
                )}
              </button>
            ))}
          </div>

          {tab === 'Overview' && <OverviewTab employee={employee} />}
          {tab === 'Attendance' && <AttendanceTab employee={employee} />}
          {tab === 'Salary' && <SalaryStructureTab employee={employee} onSaved={load} />}
        </div>
      </div>

      <EmployeeFormModal open={editOpen} onClose={() => setEditOpen(false)} employee={employee} onSaved={load} />
    </>
  );
}

function OverviewTab({ employee }) {
  const rows = [
    { icon: Mail, label: 'Email', value: employee.email || '—' },
    { icon: Phone, label: 'Phone', value: employee.phone || '—' },
    { icon: Briefcase, label: 'Employment type', value: employee.employment_type || '—' },
    { icon: Calendar, label: 'Joined', value: employee.joining_date ? new Date(employee.joining_date).toLocaleDateString() : '—' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2">
        <Card>
          <CardHeader title="Details" />
          <div className="p-6 pt-3 grid grid-cols-2 gap-4">
            {rows.map((r) => (
              <div key={r.label} className="flex items-start gap-2.5">
                <r.icon size={15} strokeWidth={1.5} className="text-ink-muted mt-0.5 shrink-0" />
                <div>
                  <div className="text-[11.5px] text-ink-muted">{r.label}</div>
                  <div className="text-[13.5px] text-ink font-medium">{r.value}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div>
        <StatCard label="Base salary" value={formatCurrency(employee.base_salary)} sub="Monthly · paid for attended days + overtime" />
      </div>
    </div>
  );
}

function AttendanceTab({ employee }) {
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getEmployeeAttendance(employee.enroll_number, month)
      .then((res) => setData(res))
      .finally(() => setLoading(false));
  }, [employee.enroll_number, month]);

  const days = useMemo(() => daysInMonth(month), [month]);
  const byDate = useMemo(() => {
    const map = {};
    (data?.data || []).forEach((r) => (map[r.work_date] = r));
    return map;
  }, [data]);

  const dotStyle = (record, isWeekend, isFuture) => {
    if (isFuture) return { opacity: 0, background: 'transparent', border: 'none' };
    if (!record) {
      if (isWeekend) return { background: 'var(--color-hairline)', border: 'none' };
      return { background: 'transparent', border: '1.5px dashed var(--color-hairline-strong)' };
    }
    const s = (record.status || '').toLowerCase().trim();
    if (s === 'present' || s === 'present (no out)') return { background: 'var(--color-sage)', border: 'none' };
    if (s === 'half day' || s === 'half-day') return { background: 'color-mix(in oklab, var(--color-sage) 55%, var(--color-mauve))', border: 'none' };
    if (s === 'absent') return { background: 'var(--color-mauve)', border: 'none' };
    return { background: 'transparent', border: '1.5px dashed var(--color-hairline-strong)' };
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Present" value={loading ? '—' : data?.stats?.present ?? 0} loading={loading} />
        <StatCard label="Half-day" value={loading ? '—' : data?.stats?.half_days ?? 0} loading={loading} />
        <StatCard label="Absent" value={loading ? '—' : data?.stats?.absent ?? 0} loading={loading} />
        <StatCard label="Late" value={loading ? '—' : data?.stats?.late ?? 0} loading={loading} />
        <StatCard label="Avg hours/day" value={loading ? '—' : data?.stats?.avg_hours ?? '0'} loading={loading} />
      </div>

      <div>
        <Card>
          <div className="flex items-center justify-between px-6 pt-6">
            <h3 className="text-[14.5px] font-medium text-ink">Daily breakdown</h3>
            <div className="flex items-center gap-1 rounded-control border border-[var(--color-hairline-strong)]">
              <IconButton icon={ChevronLeft} size={32} onClick={() => setMonth((m) => shiftMonth(m, -1))} />
              <span className="text-[12.5px] font-medium text-ink px-1 min-w-[92px] text-center">{formatMonthLabel(month)}</span>
              <IconButton icon={ChevronRight} size={32} onClick={() => setMonth((m) => shiftMonth(m, 1))} />
            </div>
          </div>
          <div className="p-6 pt-4 flex flex-wrap gap-2">
            {days.map((day) => {
              const record = byDate[day.iso];
              return (
                <div key={day.iso} className="flex flex-col items-center gap-1 w-9">
                  <span className="text-[10px] text-ink-muted">{day.dayNum}</span>
                  <span
                    title={record ? `${record.status}${record.in_time ? ` · ${formatTime(record.in_time)}–${formatTime(record.out_time)}` : ''}` : 'No record'}
                    style={{ width: 16, height: 16, borderRadius: '50%', display: 'block', ...dotStyle(record, day.isWeekend, day.isFuture) }}
                  />
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
