const express = require('express');
const router = express.Router();
const leavesController = require('../controllers/leaves.controller');
const settingsController = require('../controllers/settings.controller');

// Attendance Rules
router.get('/attendance-rules', settingsController.getAttendanceRules);
router.put('/attendance-rules', settingsController.updateAttendanceRules);

// Company Settings
router.get('/company', settingsController.getCompanySettings);
router.put('/company', settingsController.updateCompanySettings);

// Holidays
router.get('/holidays', settingsController.getHolidays);

// Company leave (festivals / declared days off)
router.get('/leaves', leavesController.listLeaves);
router.post('/leaves', leavesController.createLeave);
router.put('/leaves/:id', leavesController.updateLeave);
router.delete('/leaves/:id', leavesController.deleteLeave);
router.post('/holidays', settingsController.addHoliday);
router.delete('/holidays/:id', settingsController.deleteHoliday);

module.exports = router;
