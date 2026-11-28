import axios from 'axios';
import toast from 'react-hot-toast';
import { cacheInvalidate } from './queryCache';
import { supabase } from './supabaseClient';

const client = axios.create({
  baseURL: window.desktop?.config?.apiUrl || import.meta.env.VITE_API_URL || 'http://localhost:1300',
  headers: { 'Content-Type': 'application/json' },
});

// ── Cache key constants ───────────────────────────────────────────────────────
// Import these in pages/hooks to keep keys consistent.
export const CK = {
  employees:        'employees:all',
  activeEmployees:  'employees:active',
  dashboard:        (date, month) => `dashboard:${date}:${month}`,
  devices:          'devices',
  deviceHealth:     'device-health',
  settings:         'settings',
  syncHistory:      (limit) => `sync-history:${limit}`,
  dailyAttendance:  (date)  => `attendance:daily:${date}`,
  monthSummary:     (month) => `attendance:month-summary:${month}`,
  attendanceTrends: (month) => `attendance:trends:${month}`,
  payrollSummary:   (month) => `payroll-summary:${month}`,
  deptSummary:      (month) => `dept-summary:${month}`,
  overtimeTrends:   (month) => `overtime:${month}`,
  holidays:         (year)  => `holidays:${year}`,
  employee:         (id)    => `employee:${id}`,
  device:           (id)    => `device:${id}`,
};

// ── Cache invalidation helpers ────────────────────────────────────────────────
export const invalidate = {
  employees:   ()      => cacheInvalidate(/^employees/),
  devices:     ()      => cacheInvalidate(/^device/),
  payroll:     (month) => cacheInvalidate(/^(payroll-summary|dept-summary|overtime):/),
  attendance:  (date)  => { cacheInvalidate(/^(attendance|dashboard):/); },
  reports:     ()      => cacheInvalidate(/^(attendance:trends|attendance:month-summary|payroll-summary|dept-summary|overtime|dashboard):/),
  settings:    ()      => cacheInvalidate('settings'),
  holidays:    ()      => cacheInvalidate(/^holidays:/),
  all:         ()      => cacheInvalidate(() => true),
};

// Attach the signed-in user's session token to every request (refreshed automatically).
client.interceptors.request.use(async (config) => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (res) => res.data,
  (err) => {
    // Session expired or revoked → back to the sign-in screen.
    if (err.response?.status === 401) supabase.auth.signOut();
    // No answer at all: the server or the network is down. One notice, not one per request.
    if (!err.response && err.code !== 'ERR_CANCELED') {
      toast.error('Couldn’t reach the attendance server — check the office network. Data will load when it’s back.', { id: 'server-offline', duration: 6000 });
    }
    const message = err.response?.data?.error || err.message || 'Request failed';
    const e = new Error(message);
    e.status = err.response?.status;
    e.data = err.response?.data; // keep server details (e.g. backup warnings)
    return Promise.reject(e);
  }
);

function afterAttendanceChange(res) {
  invalidate.attendance();
  invalidate.reports();
  return res;
}

function afterPayrollChange(res) {
  invalidate.payroll();
  invalidate.reports();
  return res;
}

export const api = {
  // Devices
  getDevices: () => client.get('/api/devices'),
  getDevice: (id) => client.get(`/api/devices/${id}`),
  createDevice: (data) => client.post('/api/devices', data),
  updateDevice: (id, data) => client.put(`/api/devices/${id}`, data),
  deleteDevice: (id) => client.delete(`/api/devices/${id}`),
  getDeviceUsers: (id) => client.get(`/api/devices/${id}/users`),
  getDeviceStatus: (id) => client.get(`/api/devices/${id}/status`),
  queueCommand: (id, data) => client.post(`/api/devices/${id}/commands`, data),
  getDeviceCommands: (id, status) => client.get(`/api/devices/${id}/commands`, { params: { status } }),
  previewBackupFile: (formData) => client.post('/api/devices/preview-backup', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  uploadBackupFile: (formData) => client.post('/api/devices/upload-backup', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),

  // Employees
  syncEmployees: (data) => client.post('/api/employees/sync', data),
  /** action 'add' puts employees on their device (or deviceId); 'remove' takes them off. */
  devicePush: (employeeIds, action = 'add', deviceId = null) => client.post('/api/employees/device-push', { employee_ids: employeeIds, action, device_id: deviceId }),
  removeMissingEmployees: (reviewId, employeeIds) => client.post(`/api/employees/device-review/${reviewId}/remove`, { employeeIds }),
  addDeviceEmployees: (reviewId, enrollNumbers) => client.post(`/api/employees/device-review/${reviewId}/add`, { enrollNumbers }),
  getEmployees: (params) => client.get('/api/employees', { params }),
  getEmployee: (id) => client.get(`/api/employees/${id}`),
  createEmployee: (data) => client.post('/api/employees', data),
  updateEmployee: (id, data) => client.put(`/api/employees/${id}`, data),
  deleteEmployee: (id) => client.delete(`/api/employees/${id}`),
  getSalaryStructure: (id) => client.get(`/api/employees/${id}/salary-structure`),
  getSalaryHistory: (id) => client.get(`/api/employees/${id}/salary-structure`, { params: { all: 1 } }),
  updateSalaryStructure: (id, data) => client.post(`/api/employees/${id}/salary-structure`, data),

  // Attendance
  getDailyAttendance: (work_date) => client.get('/api/attendance/daily', { params: { work_date } }),
  // Whole grid in one request. Falls back to per-employee calls on an older API (404).
  getAttendanceRange: async (start, end) => {
    try {
      return await client.get('/api/attendance/range', { params: { start, end } });
    } catch (e) {
      if (e.status !== 404) throw e;
      const emps = (await client.get('/api/employees')).data || [];
      const months = [];
      for (let m = start.slice(0, 7); m <= end.slice(0, 7);) {
        months.push(m);
        const [y, mo] = m.split('-').map(Number);
        m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
      }
      const parts = await Promise.all(emps.flatMap((emp) => months.map((m) =>
        client.get(`/api/attendance/employee/${emp.enroll_number}`, { params: { month: m } }))));
      const data = parts.flatMap((p) => p.data || []).filter((r) => r.work_date >= start && r.work_date <= end);
      return { success: true, data };
    }
  },
  // Dashboard in one request. Falls back to the individual endpoints on an older API (404).
  getDashboard: async (date, month) => {
    try {
      return await client.get('/api/dashboard', { params: { date, month } });
    } catch (e) {
      if (e.status !== 404) throw e;
      const settle = (p) => p.catch((err) => ({ success: false, error: err.message }));
      const [today, activeEmployees, deviceHealth, payrollSummary, trends, syncHistory, overtime] = await Promise.all([
        settle(client.get('/api/attendance/daily', { params: { work_date: date } })),
        settle(client.get('/api/employees', { params: { is_active: true } })),
        settle(client.get('/api/reports/device-health')),
        settle(client.get('/api/reports/payroll-summary', { params: { month } })),
        settle(client.get('/api/reports/attendance-trends', { params: { month } })),
        settle(client.get('/api/reports/sync-history', { params: { limit: 8 } })),
        settle(client.get('/api/reports/overtime-trends', { params: { month } })),
      ]);
      return { success: true, today, activeEmployees, deviceHealth, payrollSummary, trends, syncHistory, overtime };
    }
  },
  getEmployeeAttendance: (enroll_number, month) => client.get(`/api/attendance/employee/${enroll_number}`, { params: { month } }),
  getPunches: (params) => client.get('/api/attendance/punches', { params }),
  requestAttlogExport: (data) => client.post('/api/attendance/attlog-export', data),
  getAttlogExportStatus: (commandId) => client.get(`/api/attendance/attlog-export/${commandId}/status`),
  downloadAttlogExport: (commandId, params) =>
    client.get(`/api/attendance/attlog-export/${commandId}`, { params, responseType: 'blob' }),
  addManualPunch: (data) => client.post('/api/attendance/punches/manual', data).then(afterAttendanceChange),
  getMonthSummary: (month) => client.get('/api/attendance/summary/month', { params: { month } }),
  upsertDailyAttendance: (data) => client.put('/api/attendance/daily', data).then(afterAttendanceChange),
  rewindAttendance: (data) => client.post('/api/attendance/rewind', data).then(afterAttendanceChange),
  syncAttendanceRange: (data) => client.post('/api/attendance/sync', data),
  getSyncStatus: (commandId) => client.get(`/api/attendance/sync/${commandId}/status`),
  syncAttendance: (data) => client.post('/api/attendance/sync', data),
  recomputeAttendance: (data) => client.post('/api/attendance/recompute', data).then(afterAttendanceChange),



  // Payroll
  getPayroll: (month) => client.get('/api/payroll', { params: { month } }),
  getEmployeePayroll: (employee_id, month) => client.get(`/api/payroll/employee/${employee_id}`, { params: { month } }),
  // Payroll mutations refresh every cached payroll/report view once they succeed.
  computePayroll: (month, { preserveEdited = false } = {}) => client.post('/api/payroll/compute', { month, preserve_edited: preserveEdited }).then(afterPayrollChange),
  finalizePayroll: (month) => client.post('/api/payroll/finalize', { month }).then(afterPayrollChange),
  getSalarySlip: (payroll_id) => client.get(`/api/payroll/${payroll_id}/slip`),
  exportPayroll: (month) => client.get('/api/payroll/export/bank', { params: { month } }),
  updatePayroll: (id, data) => client.put(`/api/payroll/${id}`, data).then(afterPayrollChange),
  unlockPayroll: (id) => client.post(`/api/payroll/${id}/unlock`).then(afterPayrollChange),
  finalizeOne: (id) => client.post(`/api/payroll/${id}/finalize`).then(afterPayrollChange),
  resetPayroll: (id, reason) => client.post(`/api/payroll/${id}/reset`, { reason }).then(afterPayrollChange),
  getPayrollHistory: (id) => client.get(`/api/payroll/${id}/history`),

  // Company leave (festivals / declared days off). Changes recalculate attendance on the server.
  getLeaves: (year) => client.get('/api/settings/leaves', { params: { year } }),
  createLeave: (data) => client.post('/api/settings/leaves', data).then(afterAttendanceChange),
  updateLeave: (id, data) => client.put(`/api/settings/leaves/${id}`, data).then(afterAttendanceChange),
  deleteLeave: (id) => client.delete(`/api/settings/leaves/${id}`).then(afterAttendanceChange),

  // Monthly attendance register (same day rules as payroll)
  getAttendanceRegister: (month, department) => client.get('/api/reports/attendance-register', { params: { month, department: department || undefined } }),

  // Settings
  getAttendanceRules: () => client.get('/api/settings/attendance-rules'),
  updateAttendanceRules: (data) => client.put('/api/settings/attendance-rules', data).then(afterAttendanceChange),
  getCompanySettings: () => client.get('/api/settings/company'),
  updateCompanySettings: (data) => client.put('/api/settings/company', data),
  getHolidays: (year) => client.get('/api/settings/holidays', { params: { year } }),
  // Holiday / weekly-off changes recalculate past attendance on the server.
  addHoliday: (data) => client.post('/api/settings/holidays', data).then(afterAttendanceChange),
  deleteHoliday: (id) => client.delete(`/api/settings/holidays/${id}`).then(afterAttendanceChange),

  // Reports
  getAttendanceTrends: (month) => client.get('/api/reports/attendance-trends', { params: { month } }),
  getDeviceHealth: () => client.get('/api/reports/device-health'),
  getPayrollSummary: (month) => client.get('/api/reports/payroll-summary', { params: { month } }),
  getDepartmentSummary: (month) => client.get('/api/reports/department-summary', { params: { month } }),
  getOvertimeTrends: (month) => client.get('/api/reports/overtime-trends', { params: { month } }),
  getSyncHistory: (params) => client.get('/api/reports/sync-history', { params }),
};

export default api;
