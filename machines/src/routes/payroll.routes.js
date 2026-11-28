const express = require('express');
const router = express.Router();
const payrollController = require('../controllers/payroll.controller');

// Payroll Queries
router.get('/', payrollController.getPayrollMonth);
router.get('/employee/:employee_id', payrollController.getEmployeePayroll);

// Payroll Operations
router.post('/compute', payrollController.computePayroll);
router.post('/finalize', payrollController.finalizePayroll);

// Per-record edit & unlock (must come before /:payroll_id/slip to avoid collision)
router.put('/:id', payrollController.updatePayroll);
router.post('/:id/unlock', payrollController.unlockPayroll);
router.post('/:id/finalize', payrollController.finalizeOne);
router.post('/:id/reset', payrollController.resetPayroll);
router.get('/:id/history', payrollController.getPayrollHistory);

// Salary Slip & Export
router.get('/:payroll_id/slip', payrollController.getSalarySlip);
router.get('/export/bank', payrollController.exportPayroll);

module.exports = router;

