import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck2, Users, Cpu, Wallet } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Card, CardHeader } from '../components/ui/Card';
import { StatCard } from '../components/ui/StatCard';
import { AttendanceTrendChart } from '../components/charts/AttendanceTrendChart';
import { DepartmentBarChart } from '../components/charts/DepartmentBarChart';
import { DeviceHealthList } from '../components/dashboard/DeviceHealthList';
import { ActivityFeed } from '../components/dashboard/ActivityFeed';
import { OvertimeList } from '../components/dashboard/OvertimeList';
import { api, CK } from '../lib/api';
import { useQuery } from '../lib/useQuery';
import { currentMonth, formatCurrency, formatDateLabel, formatMonthLabel, todayISO } from '../lib/format';
import { normaliseStatus } from '../lib/attendanceStatus';


export default function Dashboard() {
  const navigate = useNavigate();
  const month = currentMonth();
  const today = todayISO();

  // One request for the whole dashboard (cached with SWR — navigating back is instant)
  const { data: dash, loading, refetch } = useQuery(CK.dashboard(today, month), () => api.getDashboard(today, month), { ttl: 60_000 });
  const todayRaw   = dash?.today;
  const empData    = dash?.activeEmployees;
  const healthData = dash?.deviceHealth;
  const payData    = dash?.payrollSummary;
  const trendsData = dash?.trends;
  const syncData   = dash?.syncHistory;
  const otData     = dash?.overtime;

  const todayList   = todayRaw?.data  ?? todayRaw  ?? [];
  const employees   = empData?.data   ?? empData   ?? [];
  const deviceHealth= healthData?.data ?? healthData ?? [];
  const payrollSummary = payData?.summary ?? payData ?? null;
  const syncHistory = syncData?.data  ?? syncData  ?? [];

  const handleRefresh = () => refetch();

  const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  const trendData = useMemo(() => {
    const rows = trendsData?.data ?? trendsData ?? [];
    const byMonth = {};
    for (const r of rows) {
      const key = r.month;
      if (!byMonth[key]) byMonth[key] = { present: 0, absent: 0, late: 0 };
      byMonth[key].present += r.present_days || 0;
      byMonth[key].absent  += r.absent_days  || 0;
      byMonth[key].late    += r.late_days    || 0;
    }
    return Object.entries(byMonth)
      .sort(([a], [b]) => new Date(a) - new Date(b))
      .map(([m, v]) => ({ label: MONTH_NAMES[new Date(m).getMonth()], ...v }));
  }, [trendsData]);

  const overtime = useMemo(() => {
    const empMap = Object.fromEntries(employees.map((e) => [e.id, e]));
    return (otData?.details ?? [])
      .map((p) => ({ ...p, name: empMap[p.employee_id]?.name, department: empMap[p.employee_id]?.department }))
      .sort((a, b) => b.overtime_hours - a.overtime_hours)
      .slice(0, 5);
  }, [otData, employees]);


  const presentCount  = todayList.filter((d) => normaliseStatus(d.status) === 'present').length;
  const absentCount   = todayList.filter((d) => normaliseStatus(d.status) === 'absent').length;
  const halfDayCount  = todayList.filter((d) => normaliseStatus(d.status) === 'half-day').length;
  const lateCount     = todayList.filter((d) => d.is_late).length;
  const onlineDevices = deviceHealth.filter((d) => d.health_status === 'Active' || d.health_status === 'Recently Active').length;

  const departmentData = Object.entries(
    employees.reduce((acc, e) => {
      const dept = e.department || 'Unassigned';
      acc[dept] = (acc[dept] || 0) + 1;
      return acc;
    }, {})
  )
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  return (
    <>
      <Topbar
        title="Dashboard"
        subtitle={formatDateLabel(todayISO())}
        onRefresh={handleRefresh}
      />

      <div className="flex-1 overflow-y-auto p-7">
        <div>
          {/* Stat cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            <StatCard
              label="Today's attendance"
              value={loading ? '—' : `${presentCount + halfDayCount}/${employees.length}`}
              sub={loading ? undefined : `${absentCount} absent · ${lateCount} late`}
              icon={CalendarCheck2}
              loading={loading}
              onClick={() => navigate('/attendance')}
            />
            <StatCard
              label="Active employees"
              numericValue={loading ? undefined : employees.length}
              sub="Across all departments"
              icon={Users}
              loading={loading}
              onClick={() => navigate('/employees')}
            />
            <StatCard
              label="Devices online"
              value={loading ? '—' : `${onlineDevices}/${deviceHealth.length}`}
              sub={
                loading ? undefined
                : deviceHealth.length - onlineDevices > 0
                ? `${deviceHealth.length - onlineDevices} need attention`
                : 'All healthy'
              }
              icon={Cpu}
              loading={loading}
              onClick={() => navigate('/devices')}
            />
            <StatCard
              label={`${formatMonthLabel(currentMonth())} payroll`}
              value={loading ? '—' : payrollSummary ? formatCurrency(payrollSummary.total_net_pay) : '—'}
              sub={
                loading ? undefined
                : payrollSummary
                ? `${payrollSummary.finalized_count} finalized · ${payrollSummary.draft_count} draft`
                : 'Not computed yet'
              }
              icon={Wallet}
              loading={loading}
              onClick={() => navigate('/payroll')}
            />
          </div>

          {/* Main grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2">
              <Card>
                <CardHeader title="Attendance trend" subtitle="Present, late &amp; absent across recent months" />
                <div className="p-6 pt-3">
                  <AttendanceTrendChart data={trendData} loading={loading} />
                </div>
              </Card>
            </div>

            <div>
              <Card>
                <CardHeader title="Device health" subtitle={`${deviceHealth.length} registered`} />
                <div className="px-5 pb-5 pt-2">
                  <DeviceHealthList devices={deviceHealth} loading={loading} />
                </div>
              </Card>
            </div>

            <div>
              <Card>
                <CardHeader title="Headcount by department" />
                <div className="p-6 pt-3">
                  <DepartmentBarChart data={departmentData} loading={loading} />
                </div>
              </Card>
            </div>

            <div>
              <Card>
                <CardHeader title="Recent activity" subtitle="Sync &amp; device events" />
                <div className="px-5 pb-5 pt-2">
                  <ActivityFeed items={syncHistory} loading={loading} />
                </div>
              </Card>
            </div>

            <div>
              <Card>
                <CardHeader title="Top overtime" subtitle={formatMonthLabel(currentMonth())} />
                <div className="p-6 pt-3">
                  <OvertimeList items={overtime} loading={loading} />
                </div>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
