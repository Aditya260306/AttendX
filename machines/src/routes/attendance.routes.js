const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendance.controller');

// Daily Attendance
router.get('/daily', attendanceController.getDailyAttendance);
router.get('/range', attendanceController.getAttendanceRange);
router.get('/employee/:enroll_number', attendanceController.getEmployeeAttendance);
router.get('/punches', attendanceController.getRawPunches);
router.post('/punches/manual', attendanceController.addManualPunch);

// Attlog export — queue a live pull from the physical device, then download the file
router.post('/attlog-export', attendanceController.requestAttlogExport);
router.get('/attlog-export/:commandId/status', attendanceController.getAttlogExportStatus);
router.get('/attlog-export/:commandId', attendanceController.getAttlogExport);
router.put('/daily', attendanceController.upsertDailyAttendance);
router.post('/rewind', attendanceController.rewindAttendance);

// Manual Sync (queues command to agent to pull from hardware)
router.post('/sync', attendanceController.syncAttendanceRange);
router.get('/sync/:commandId/status', attendanceController.getSyncStatus);

// Recompute daily_attendance from existing raw_punches (no hardware needed)
router.post('/recompute', attendanceController.recomputeAttendanceRange);


// Monthly Summary
router.get('/summary/month', attendanceController.getMonthSummary);

module.exports = router;
