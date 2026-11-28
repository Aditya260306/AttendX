# Quick Start: Complete System Testing

**Goal:** Verify Agent + Backend API + Payroll Logic  
**Time Required:** 45-60 minutes  
**Tools Needed:** Terminal/PowerShell + curl OR Postman

---

## 0️⃣ Verify Agent Code (5 min)

Before starting servers, verify the device manager agent is properly implemented:

### Check Agent Files Exist
```bash
ls agent/src/
```

Expected 8 files:
```
✓ index.js
✓ zk-manager.js
✓ sync-service.js
✓ command-processor.js
✓ device-registry.js
✓ command-executor.js
✓ config.js
✓ logger.js
```

### Verify Bug Fixes
```bash
# Check critical bug fixes
grep "maybeSingle" agent/src/sync-service.js     # Bug #1 fix
grep "syncPromise" agent/src/sync-service.js     # Bug #5 fix
grep "listenersStarted" agent/src/index.js       # Bug #6 fix
grep "Promise.race" agent/src/zk-manager.js      # Bug #8 fix
```

✅ If all show results → Agent code is properly fixed!

**Detailed Agent Review:** See [.agents/AGENT_VERIFICATION.md](.agents/AGENT_VERIFICATION.md)

---

## 1️⃣ Start Backend Server (2 min)

```bash
cd machines
npm install
npm run dev
```

Expected output:
```
╔══════════════════════════════════════════════════╗
║    AttendX Backend API Server                    ║
║    Running on http://localhost:1300              ║
╚══════════════════════════════════════════════════╝
```

---

## 2️⃣ Test Health Endpoint (1 min)

```bash
curl http://localhost:1300/health
```

✅ Response: `{"status":"ok"}`

If fails → check .env file (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

---

## 3️⃣ Quick Test Sequence (20 min)

### A. Create Test Data
Copy-paste into your database tool (Supabase dashboard):

```sql
-- 1. Add company settings
INSERT INTO company_settings (company_name, timezone, currency) VALUES 
('My Company', 'Asia/Kolkata', 'INR') ON CONFLICT DO NOTHING;

-- 2. Add attendance rules
INSERT INTO attendance_rules (shift_start, shift_end, late_arrival_time, 
  grace_period_minutes, weekend_days, salary_calculation_method) VALUES 
('09:00:00', '18:00:00', '13:30:00', 15, ARRAY['Sunday'], 'daily_30_day') 
ON CONFLICT DO NOTHING;

-- 3. Add sample employees
INSERT INTO employees (enroll_number, name, email, phone, department, 
  designation, employment_type, joining_date, base_salary, total_salary, is_active) VALUES
('E001', 'John Doe', 'john@test.com', '9876543210', 'IT', 'Developer', 
  'Full-Time', NOW(), 60000, 60000, true),
('E002', 'Jane Smith', 'jane@test.com', '9876543211', 'HR', 'Manager', 
  'Full-Time', NOW(), 70000, 70000, true),
('E003', 'Bob Johnson', 'bob@test.com', '9876543212', 'Sales', 'Executive', 
  'Full-Time', NOW(), 50000, 50000, true);

-- 4. Add salary structures
INSERT INTO salary_structure (employee_id, effective_from, base_salary, 
  dearness_allowance, house_rent_allowance, professional_tax, 
  provident_fund_employee, total_salary) VALUES
((SELECT id FROM employees WHERE enroll_number='E001'), NOW(), 60000, 
  3000, 6000, 200, 1500, 67800),
((SELECT id FROM employees WHERE enroll_number='E002'), NOW(), 70000, 
  3500, 7000, 200, 1750, 79050),
((SELECT id FROM employees WHERE enroll_number='E003'), NOW(), 50000, 
  2500, 5000, 200, 1250, 56750);

-- 5. Add sample devices
INSERT INTO devices (machine_id, name, ip_address, port, serial_number, status) VALUES
('M001', 'Office Gate', '192.168.1.100', 4370, 'SN001', 'connected'),
('M002', 'Lab Entrance', '192.168.1.101', 4370, 'SN002', 'disconnected');

-- 6. Add sample attendance
INSERT INTO daily_attendance (work_date, enroll_number, in_time, out_time, 
  total_hours, status, is_late) VALUES
('2026-07-01', 'E001', '09:00', '18:00', 9.0, 'present', false),
('2026-07-02', 'E001', '09:00', '19:00', 10.0, 'present', false),
('2026-07-03', 'E001', '09:00', '18:00', 9.0, 'present', false),
('2026-07-04', 'E001', NULL, NULL, 0, 'absent', false),
('2026-07-05', 'E001', NULL, NULL, 0, 'absent', false),
('2026-07-06', 'E001', '14:00', '18:00', 4.0, 'half-day', true);
```

### B. Test Devices
```bash
# Get all devices
curl http://localhost:1300/api/devices

# Create new device
curl -X POST http://localhost:1300/api/devices \
  -H "Content-Type: application/json" \
  -d '{"machine_id":"M003","name":"Test Device","ip_address":"192.168.1.102","port":4370}'

# Get device by ID (replace {id} with actual device id)
curl http://localhost:1300/api/devices/{id}

# Get device status
curl http://localhost:1300/api/devices/{id}/status
```

### C. Test Employees
```bash
# Get all employees
curl http://localhost:1300/api/employees

# Get single employee (replace {id})
curl http://localhost:1300/api/employees/{id}

# Get salary structure
curl http://localhost:1300/api/employees/{id}/salary-structure
```

### D. Test Attendance
```bash
# Get daily roster
curl "http://localhost:1300/api/attendance/daily?work_date=2026-07-01"

# Get employee attendance
curl "http://localhost:1300/api/attendance/employee/E001?month=2026-07"

# Get punches
curl "http://localhost:1300/api/attendance/punches?enroll_number=E001"

# Add manual punch
curl -X POST http://localhost:1300/api/attendance/punches/manual \
  -H "Content-Type: application/json" \
  -d '{"enroll_number":"E001","punch_time":"2026-07-06T09:30:00Z","device_id":"1","reason":"Late - traffic"}'
```

### E. Test Payroll (CRITICAL)
```bash
# Compute payroll for July
curl -X POST http://localhost:1300/api/payroll/compute \
  -H "Content-Type: application/json" \
  -d '{"month":"2026-07"}'

# Get payroll records
curl "http://localhost:1300/api/payroll?month=2026-07"

# Get salary slip (replace {payroll_id} with actual id)
curl http://localhost:1300/api/payroll/{payroll_id}/slip

# Finalize payroll
curl -X POST http://localhost:1300/api/payroll/finalize \
  -H "Content-Type: application/json" \
  -d '{"month":"2026-07"}'
```

### F. Test Settings
```bash
# Get attendance rules
curl http://localhost:1300/api/settings/attendance-rules

# Update rules
curl -X PUT http://localhost:1300/api/settings/attendance-rules \
  -H "Content-Type: application/json" \
  -d '{"shift_start":"08:30:00","shift_end":"17:30:00","late_arrival_time":"14:00:00","grace_period_minutes":20,"weekend_days":["Sunday","Saturday"]}'

# Get company settings
curl http://localhost:1300/api/settings/company

# Add holiday
curl -X POST http://localhost:1300/api/settings/holidays \
  -H "Content-Type: application/json" \
  -d '{"holiday_date":"2026-08-15","holiday_name":"Independence Day","description":"National holiday","is_optional":false}'
```

### G. Test Reports
```bash
# Device health
curl http://localhost:1300/api/reports/device-health

# Payroll summary
curl "http://localhost:1300/api/reports/payroll-summary?month=2026-07"

# Department summary
curl "http://localhost:1300/api/reports/department-summary?month=2026-07"

# Attendance trends
curl "http://localhost:1300/api/reports/attendance-trends?month=2026-07"

# Overtime trends
curl "http://localhost:1300/api/reports/overtime-trends?month=2026-07"

# Sync history
curl http://localhost:1300/api/reports/sync-history
```

---

## 4️⃣ Payroll Verification (10 min)

After running compute payroll, check the JSON response:

✅ **These values should match your test data:**

For Employee E001 (₹60,000 total salary):
- One Day Salary = 60,000 / 30 = **₹2,000** ✓
- If 20 present days: Base Earned = 2,000 × 20 = **₹40,000** ✓
- If 1 day with 10 hours: OT = 2 × (2,000/8) = **₹500** ✓
- Total Earnings = 40,000 + 500 = **₹40,500** ✓
- Deductions = 200 + 1,500 = **₹1,700** ✓
- Net Pay = 40,500 - 1,700 = **₹38,800** ✓

---

## 5️⃣ Final Verification Checklist

Go through [API_TESTING_GUIDE.md](API_TESTING_GUIDE.md) Checklist:

- [ ] Phase 1: Basic CRUD (Create/Read/Update/Delete all modules)
- [ ] Phase 2: Attendance Operations
- [ ] Phase 3: Payroll Calculation (CRITICAL - verify numbers)
- [ ] Phase 4: Settings & Rules
- [ ] Phase 5: Reports & Analytics
- [ ] Phase 6: Error Handling (test invalid input)
- [ ] Phase 7: Data Validation

---

## 6️⃣ Report Results

Once testing complete, tell me:

```
✅ BACKEND TESTING RESULTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Devices: [PASS/FAIL]
Employees: [PASS/FAIL]
Attendance: [PASS/FAIL]
Payroll: [PASS/FAIL] (payroll calculation correct? ✓)
Settings: [PASS/FAIL]
Reports: [PASS/FAIL]
Error Handling: [PASS/FAIL]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Any issues found: [list if any]

GREEN LIGHT ✅ [YES/NO]
```

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `CORS Error` | Check .env: FRONTEND_URL=http://localhost:5173 |
| `Database Connection Error` | Verify .env: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY |
| `Port 1300 in use` | Kill: `netstat -ano \| findstr :1300` → `taskkill /PID {PID} /F` |
| `404 on endpoints` | Check server is running (check console output) |
| `Payroll math wrong` | Review [PAYROLL_CALCULATION_GUIDE.md](.agents/PAYROLL_CALCULATION_GUIDE.md) |
| `Empty response` | Check test data is inserted in database |

---

**Ready? Start with Step 1! 🚀**

Once you complete testing and verify everything works, reply with:
```
TESTING COMPLETE - [STATUS]
GREEN LIGHT FOR FRONTEND ✅
```

Then we'll build the React frontend! 💪

