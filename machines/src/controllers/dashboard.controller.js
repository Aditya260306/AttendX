// GET /api/dashboard?date=YYYY-MM-DD&month=YYYY-MM
// Bundles the seven dashboard requests into one round trip from the browser.
// Each part runs the existing handler in parallel; one failing part doesn't fail the rest.
const attendance = require('./attendance.controller');
const employees = require('./employees.controller');
const reports = require('./reports.controller');
const settings = require('./settings.controller');
const { addDays } = require('../utils/attendance-utils');

function runHandler(handler, query) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      set() { return this; },
      json(body) { resolve(this.statusCode < 400 ? body : { success: false, error: body?.error || 'Request failed' }); return this; },
    };
    Promise.resolve(handler({ query, params: {}, body: {} }, res))
      .catch((err) => resolve({ success: false, error: err.message }));
  });
}

exports.getDashboard = async (req, res) => {
  const { date, month } = req.query;
  if (!date || !month) return res.status(400).json({ success: false, error: 'Missing date or month' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ success: false, error: 'date must be YYYY-MM-DD' });
  const [today, activeEmployees, deviceHealth, payrollSummary, trends, syncHistory, overtime, yesterday, monthSummary, rules] = await Promise.all([
    runHandler(attendance.getDailyAttendance, { work_date: date }),
    runHandler(employees.getAllEmployees, { is_active: 'true' }),
    runHandler(reports.getDeviceHealth, {}),
    runHandler(reports.getPayrollSummary, { month }),
    runHandler(reports.getAttendanceTrends, { month }),
    runHandler(reports.getSyncHistory, { limit: '8' }),
    runHandler(reports.getOvertimeTrends, { month }),
    // Home "Needs attention": yesterday's missing out-punches, people often late, the late rule.
    runHandler(attendance.getDailyAttendance, { work_date: addDays(date, -1) }),
    runHandler(attendance.getMonthSummary, { month }),
    runHandler(settings.getAttendanceRules, {}),
  ]);
  res.json({ success: true, date, month, today, activeEmployees, deviceHealth, payrollSummary, trends, syncHistory, overtime, yesterday, monthSummary, rules });
};
