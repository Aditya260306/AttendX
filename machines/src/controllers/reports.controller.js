const { supabase } = require('../config/supabase');
const { buildRegister } = require('../services/register');
const { fetchAll, normaliseStatus, monthBounds: monthBoundsU } = require('../utils/attendance-utils');

// Normalize "YYYY-MM" or "YYYY-MM-DD" to a full "YYYY-MM-01" date string
function normalizeMonth(month) {
  if (!month) return month;
  return month.length === 7 ? `${month}-01` : month;
}

// Get attendance trends
exports.getAttendanceTrends = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month (YYYY-MM)'
      });
    }

    // Three months ending with the requested month, fetched in parallel and fully paged.
    const { end } = monthBoundsU(month);
    const [y, m] = month.slice(0, 7).split('-').map(Number);
    const first = new Date(y, m - 3, 1);
    const startDateStr = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;

    const [daRows, empRes] = await Promise.all([
      fetchAll(() => supabase
        .from('daily_attendance')
        .select('id, enroll_number, work_date, status, is_late, total_hours')
        .gte('work_date', startDateStr)
        .lte('work_date', end)
        .order('work_date')
        .order('id')),
      supabase.from('employees').select('enroll_number, name, department').eq('is_deleted', false),
    ]);
    if (empRes.error) throw empRes.error;
    const empRows = empRes.data;

    const empMap = Object.fromEntries(empRows.map(e => [e.enroll_number, e]));

    // Group by enroll_number and month
    const grouped = {};
    for (const row of daRows) {
      const emp = empMap[row.enroll_number];
      if (!emp) continue; // Skip if employee is deleted/not found

      const monthKey = row.work_date.slice(0, 7) + '-01'; // normalise to YYYY-MM-01
      const groupKey = `${row.enroll_number}_${monthKey}`;

      if (!grouped[groupKey]) {
        grouped[groupKey] = {
          enroll_number: row.enroll_number,
          name: emp.name,
          department: emp.department,
          month: monthKey,
          present_days: 0,
          half_days: 0,
          absent_days: 0,
          late_days: 0,
          total_hours_sum: 0,
          days_count: 0
        };
      }

      const g = grouped[groupKey];
      const status = normaliseStatus(row.status);

      if (status === 'present') {
        g.present_days++;
      } else if (status === 'half-day') {
        g.half_days++;
      } else if (status === 'absent') {
        g.absent_days++;
      }

      if (row.is_late) {
        g.late_days++;
      }

      g.total_hours_sum += Number(row.total_hours) || 0;
      g.days_count++;
    }

    const data = Object.values(grouped).map(g => ({
      enroll_number: g.enroll_number,
      name: g.name,
      department: g.department,
      month: g.month,
      present_days: g.present_days,
      half_days: g.half_days,
      absent_days: g.absent_days,
      late_days: g.late_days,
      avg_hours: g.days_count > 0 ? Number((g.total_hours_sum / g.days_count).toFixed(2)) : 0
    }));

    // Sort by month desc, name asc
    data.sort((a, b) => {
      if (a.month !== b.month) return b.month.localeCompare(a.month);
      return a.name.localeCompare(b.name);
    });

    res.json({
      success: true,
      month,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get device health status
exports.getDeviceHealth = async (req, res) => {
  try {
    const { data: devices, error } = await supabase
      .from('devices')
      .select('id, name, ip_address, status, last_seen, is_active')
      .order('name', { ascending: true });

    if (error) throw error;

    // Calculate health status
    const health = devices.map(d => ({
      ...d,
      health_status: !d.last_seen ? 'Never Connected' :
        new Date() - new Date(d.last_seen) < 5 * 60 * 1000 ? 'Active' :
        new Date() - new Date(d.last_seen) < 60 * 60 * 1000 ? 'Recently Active' :
        new Date() - new Date(d.last_seen) < 24 * 60 * 60 * 1000 ? 'Inactive (<24h)' :
        'Offline (>24h)',
      offline_minutes: d.last_seen ?
        Math.floor((new Date() - new Date(d.last_seen)) / 60000) : null
    }));

    res.json({
      success: true,
      count: health.length,
      data: health
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get payroll summary
exports.getPayrollSummary = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month (YYYY-MM-01)'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .select('*')
      .eq('payroll_month', normalizeMonth(month))
      .order('created_at');

    if (error) throw error;

    // Calculate summary stats
    const summary = {
      total_employees: data.length,
      total_earnings: 0,
      total_deductions: 0,
      total_net_pay: 0,
      avg_salary: 0,
      finalized_count: 0,
      draft_count: 0
    };

    data.forEach(p => {
      summary.total_earnings += p.total_earnings;
      summary.total_deductions += p.total_deductions;
      summary.total_net_pay += Math.max(0, Number(p.net_pay));
      if (p.status === 'finalized') summary.finalized_count++;
      if (p.status === 'draft') summary.draft_count++;
    });

    summary.avg_salary = summary.total_earnings / data.length || 0;

    const cleanedDetails = data.map(p => ({
      ...p,
      net_pay: Math.max(0, Number(p.net_pay))
    }));

    res.json({
      success: true,
      month,
      summary,
      details: cleanedDetails
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get department-wise summary
exports.getDepartmentSummary = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .select('*')
      .eq('payroll_month', normalizeMonth(month));

    if (error) throw error;

    const employeeIds = data.map(p => p.employee_id);
    const { data: employees } = employeeIds.length
      ? await supabase.from('employees').select('id, department').in('id', employeeIds)
      : { data: [] };
    const departmentMap = Object.fromEntries((employees || []).map(e => [e.id, e.department]));

    // Group by department
    const summary = {};
    data.forEach(p => {
      const dept = departmentMap[p.employee_id] || 'Unassigned';
      if (!summary[dept]) {
        summary[dept] = {
          count: 0,
          total_salary: 0,
          total_overtime: 0,
          total_deductions: 0
        };
      }
      summary[dept].count++;
      summary[dept].total_salary += p.total_earnings;
      summary[dept].total_overtime += p.overtime_amount;
      summary[dept].total_deductions += p.total_deductions;
    });

    res.json({
      success: true,
      month,
      summary
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get overtime trends
exports.getOvertimeTrends = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: month'
      });
    }

    const { data, error } = await supabase
      .from('payroll')
      .select('*')
      .eq('payroll_month', normalizeMonth(month))
      .gt('overtime_hours', 0)
      .order('overtime_hours', { ascending: false });

    if (error) throw error;

    const totals = {
      total_overtime_hours: 0,
      total_overtime_amount: 0,
      employees_with_ot: data.length
    };

    data.forEach(p => {
      totals.total_overtime_hours += p.overtime_hours;
      totals.total_overtime_amount += p.overtime_amount;
    });

    const cleanedDetails = data.map(p => ({
      ...p,
      net_pay: Math.max(0, Number(p.net_pay))
    }));

    res.json({
      success: true,
      month,
      totals,
      details: cleanedDetails
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get sync history
exports.getSyncHistory = async (req, res) => {
  try {
    const { device_id, limit = 50 } = req.query;

    let query = supabase
      .from('sync_history')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(parseInt(limit));

    if (device_id) {
      query = query.eq('device_id', device_id);
    }

    const { data, error } = await query;

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Monthly attendance register (Excel/PDF export). GET /api/reports/attendance-register?month=YYYY-MM&department=
exports.getAttendanceRegister = async (req, res) => {
  try {
    const { month, department } = req.query;
    if (!/^\d{4}-\d{2}$/.test(month || '')) return res.status(400).json({ success: false, error: 'month must be YYYY-MM' });
    const data = await buildRegister(month, { department: department || null });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};
