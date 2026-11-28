const express = require('express');
const devicesRoutes = require('./devices.routes');
const employeesRoutes = require('./employees.routes');
const attendanceRoutes = require('./attendance.routes');
const payrollRoutes = require('./payroll.routes');
const settingsRoutes = require('./settings.routes');
const reportsRoutes = require('./reports.routes');
const { cacheMiddleware } = require('../utils/response-cache');
const { requireAuth } = require('../middleware/auth');
const dashboardController = require('../controllers/dashboard.controller');

module.exports = (app) => {
  // Health check
  app.get('/health', (req, res) => {
    res.json({
      success: true,
      message: 'AttendX Backend API is running',
      timestamp: new Date().toISOString()
    });
  });

  // Every /api route needs a signed-in admin (see middleware/auth.js). /health stays public.
  app.use('/api', requireAuth);

  // Short cache for slow-changing lists; cleared by any write.
  app.use('/api', cacheMiddleware);

  // One-request bundle for the dashboard (runs the individual handlers in parallel).
  app.get('/api/dashboard', dashboardController.getDashboard);

  // API routes
  app.use('/api/devices', devicesRoutes);
  app.use('/api/employees', employeesRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/reports', reportsRoutes);

  // 404 handler
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: 'Route not found',
      path: req.path
    });
  });

  // Error handler
  app.use((err, req, res, next) => {
    console.error('Error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Internal server error'
    });
  });
};
