const express = require('express');
const router = express.Router();
const employeesController = require('../controllers/employees.controller');
const employeeDeviceController = require('../controllers/employee-device.controller');

// Employee CRUD
router.get('/', employeesController.getAllEmployees);
router.post('/sync', employeeDeviceController.review);
router.post('/device-push', employeesController.devicePush);
router.post('/device-review/:reviewId/remove', employeeDeviceController.removeMissing);
router.post('/device-review/:reviewId/add', employeeDeviceController.addDeviceOnly);
router.get('/:id', employeesController.getEmployeeById);
router.post('/', employeesController.createEmployee);
router.put('/:id', employeesController.updateEmployee);
router.delete('/:id', employeesController.deleteEmployee);

// Salary Structure
router.get('/:id/salary-structure', employeesController.getSalaryStructure);
router.post('/:id/salary-structure', employeesController.updateSalaryStructure);

module.exports = router;
