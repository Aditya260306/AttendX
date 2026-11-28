const express = require('express');
const router = express.Router();
const reportsController = require('../controllers/reports.controller');

// Analytics Reports
router.get('/attendance-trends', reportsController.getAttendanceTrends);
router.get('/device-health', reportsController.getDeviceHealth);
router.get('/payroll-summary', reportsController.getPayrollSummary);
router.get('/department-summary', reportsController.getDepartmentSummary);
router.get('/overtime-trends', reportsController.getOvertimeTrends);
router.get('/sync-history', reportsController.getSyncHistory);
router.get('/attendance-register', reportsController.getAttendanceRegister);

module.exports = router;
