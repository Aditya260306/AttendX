require('dotenv').config();
// All dates (today, month ends, punch days) are India dates, whatever the host's clock zone is.
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const express = require('express');
const cors = require('cors');
const setupRoutes = require('./routes');

const app = express();
const PORT = Number(process.env.PORT ?? 1300);

// ============================================================================
// Middleware
// ============================================================================

// Parse JSON
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS
// Allowed: the web app (FRONTEND_URL, comma-separated for several) and the Windows desktop app (app://attendx).
const allowedOrigins = new Set([
  ...(process.env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  'app://attendx',
]);
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin)),
  credentials: true,
  exposedHeaders: ['Content-Disposition', 'X-Punch-Count']
}));

// Request logging
app.use((req, res, next) => {
  // Silence the noisy ADMS ping requests from the physical machine
  if (req.path.startsWith('/iclock')) {
    // Optionally return 200 early to make the machine stop retrying aggressively
    // return res.status(200).send('OK'); 
    return next();
  }

  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
  });
  next();
});

// ============================================================================
// Routes
// ============================================================================

setupRoutes(app);

// ============================================================================
// Server Start
// ============================================================================

const server = app.listen(PORT, process.env.LISTEN_HOST || undefined, () => {
  const port = server.address().port;
  if (process.env.ATTENDX_DESKTOP_CHILD === 'true' && process.send) process.send({ port });
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║    AttendX Backend API Server                    ║');
  console.log('║    Running on http://localhost:' + port.toString().padEnd(6, ' ') + '║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log('');
  console.log('Available endpoints:');
  console.log('  GET  /health                    - Health check');
  console.log('  GET  /api/devices               - List all devices');
  console.log('  POST /api/devices               - Create device');
  console.log('  GET  /api/employees             - List all employees');
  console.log('  POST /api/employees             - Create employee');
  console.log('  GET  /api/attendance/daily      - Daily attendance roster');
  console.log('  GET  /api/payroll               - Monthly payroll');
  console.log('  POST /api/payroll/compute       - Compute payroll');
  console.log('  GET  /api/settings/attendance-rules - Attendance rules');
  console.log('  GET  /api/reports/device-health - Device health status');
  console.log('');
});

if (process.env.ATTENDX_DESKTOP_CHILD === 'true') {
  process.on('disconnect', () => server.close(() => process.exit(0)));
}

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

module.exports = app;
