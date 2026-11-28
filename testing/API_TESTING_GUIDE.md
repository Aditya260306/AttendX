# Backend API Testing Guide

**Server:** http://localhost:1300  
**Frontend:** http://localhost:5173  
**Database:** Supabase PostgreSQL

---

## Setup Before Testing

1. **Install Dependencies:**
   ```bash
   cd machines
   npm install
   ```

2. **Create `.env` file:**
   ```
   PORT=1300
   SUPABASE_URL=your_supabase_url
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   SUPABASE_ANON_KEY=your_anon_key
   FRONTEND_URL=http://localhost:5173
   AGENT_URL=http://localhost:3000
   AGENT_API_KEY=your_agent_key
   ```

3. **Start Backend:**
   ```bash
   npm run dev
   ```
   Expected output:
   ```
   ╔══════════════════════════════════════════════════╗
   ║    AttendX Backend API Server                    ║
   ║    Running on http://localhost:1300              ║
   ╚══════════════════════════════════════════════════╝
   ```

4. **Test Health Endpoint:**
   ```bash
   curl http://localhost:1300/health
   ```
   Response: `{"status":"ok"}`

---

## Test Data Setup

Before testing, insert sample data:

### 1. Create Test Company Settings
```sql
INSERT INTO company_settings (company_name, timezone, currency)
VALUES ('Test Company', 'Asia/Kolkata', 'INR')
ON CONFLICT DO NOTHING;
```

### 2. Create Attendance Rules
```sql
INSERT INTO attendance_rules (
  shift_start, shift_end, late_arrival_time, 
  grace_period_minutes, weekend_days, salary_calculation_method
)
VALUES (
  '09:00:00', '18:00:00', '13:30:00', 
  15, ARRAY['Sunday'], 'daily_30_day'
)
ON CONFLICT DO NOTHING;
```

### 3. Create Sample Employees
```sql
INSERT INTO employees (
  enroll_number, name, email, phone, department, 
  designation, employment_type, joining_date, 
  base_salary, total_salary, is_active
) VALUES
  ('E001', 'John Doe', 'john@test.com', '9876543210', 'IT', 
   'Developer', 'Full-Time', NOW(), 50000, 55000, true),
  ('E002', 'Jane Smith', 'jane@test.com', '9876543211', 'HR', 
   'Manager', 'Full-Time', NOW(), 60000, 66000, true),
  ('E003', 'Bob Johnson', 'bob@test.com', '9876543212', 'Sales', 
   'Executive', 'Full-Time', NOW(), 40000, 44000, true);
```

### 4. Create Sample Devices
```sql
INSERT INTO devices (
  machine_id, name, ip_address, port, serial_number, 
  status, device_group
) VALUES
  ('M001', 'Office Gate', '192.168.1.100', 4370, 'SN001', 'connected', 'Main'),
  ('M002', 'Lab Entrance', '192.168.1.101', 4370, 'SN002', 'disconnected', 'Lab');
```

---

## API Endpoints Testing

### **1. DEVICES MODULE** (`/api/devices`)

#### 1.1 Get All Devices
```bash
curl -X GET http://localhost:1300/api/devices
```
✅ Expected: Array of device objects with id, name, ip_address, port, status, last_seen

#### 1.2 Get Device by ID
```bash
curl -X GET http://localhost:1300/api/devices/{device_id}
```
✅ Expected: Single device object

#### 1.3 Create Device
```bash
curl -X POST http://localhost:1300/api/devices \
  -H "Content-Type: application/json" \
  -d '{
    "machine_id": "M003",
    "name": "Conference Room",
    "ip_address": "192.168.1.102",
    "port": 4370
  }'
```
✅ Expected: Created device with id and timestamps

❌ Test Invalid IP:
```bash
curl -X POST http://localhost:1300/api/devices \
  -H "Content-Type: application/json" \
  -d '{
    "machine_id": "M004",
    "name": "Test Device",
    "ip_address": "invalid_ip",
    "port": 4370
  }'
```
Expected: 400 error "Invalid IP address"

#### 1.4 Update Device
```bash
curl -X PUT http://localhost:1300/api/devices/{device_id} \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Updated Device Name",
    "ip_address": "192.168.1.103"
  }'
```
✅ Expected: Updated device object

#### 1.5 Delete Device
```bash
curl -X DELETE http://localhost:1300/api/devices/{device_id}
```
✅ Expected: `{"success":true,"message":"Device deleted"}`

#### 1.6 Get Device Users
```bash
curl -X GET http://localhost:1300/api/devices/{device_id}/users
```
✅ Expected: Array of device users (enroll_number, name, privilege)

#### 1.7 Get Device Status
```bash
curl -X GET http://localhost:1300/api/devices/{device_id}/status
```
✅ Expected: `{"status":"connected","last_seen":"2026-07-06T10:30:00Z","last_sync":"2026-07-06T10:30:00Z"}`

#### 1.8 Queue Device Command
```bash
curl -X POST http://localhost:1300/api/devices/{device_id}/commands \
  -H "Content-Type: application/json" \
  -d '{
    "command_type": "sync_users",
    "payload": {},
    "priority": "normal"
  }'
```
✅ Expected: Command object with status='pending'

#### 1.9 Get Device Commands
```bash
curl -X GET http://localhost:1300/api/devices/{device_id}/commands?status=pending
```
✅ Expected: Array of command objects

---

### **2. EMPLOYEES MODULE** (`/api/employees`)

#### 2.1 Get All Employees
```bash
curl -X GET http://localhost:1300/api/employees
```
✅ Expected: Array of employee objects

#### 2.2 Filter Employees by Department
```bash
curl -X GET "http://localhost:1300/api/employees?department=IT&is_active=true"
```
✅ Expected: Filtered employee array

#### 2.3 Get Employee by ID
```bash
curl -X GET http://localhost:1300/api/employees/{employee_id}
```
✅ Expected: Single employee object with all details

#### 2.4 Create Employee
```bash
curl -X POST http://localhost:1300/api/employees \
  -H "Content-Type: application/json" \
  -d '{
    "enroll_number": "E004",
    "name": "Alice Cooper",
    "email": "alice@test.com",
    "phone": "9876543213",
    "department": "IT",
    "designation": "Senior Developer",
    "employment_type": "Full-Time",
    "base_salary": 70000,
    "total_salary": 77000
  }'
```
✅ Expected: Created employee with id

#### 2.5 Update Employee
```bash
curl -X PUT http://localhost:1300/api/employees/{employee_id} \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Alice Cooper Updated",
    "department": "Management"
  }'
```
✅ Expected: Updated employee object

#### 2.6 Delete Employee
```bash
curl -X DELETE http://localhost:1300/api/employees/{employee_id}
```
✅ Expected: `{"success":true,"message":"Employee deleted"}`

#### 2.7 Get Salary Structure
```bash
curl -X GET http://localhost:1300/api/employees/{employee_id}/salary-structure
```
✅ Expected: Active salary structure with base_salary, allowances, deductions

#### 2.8 Update Salary Structure
```bash
curl -X POST http://localhost:1300/api/employees/{employee_id}/salary-structure \
  -H "Content-Type: application/json" \
  -d '{
    "base_salary": 75000,
    "allowances": {
      "dearness_allowance": 5000,
      "house_rent_allowance": 10000
    },
    "deductions": {
      "professional_tax": 200,
      "provident_fund_employee": 1500
    }
  }'
```
✅ Expected: New salary structure created (old marked as inactive)

---

### **3. ATTENDANCE MODULE** (`/api/attendance`)

#### 3.1 Get Daily Attendance Roster
```bash
curl -X GET "http://localhost:1300/api/attendance/daily?work_date=2026-07-06"
```
✅ Expected: Array of daily attendance with employee details, in_time, out_time, status

#### 3.2 Get Employee Attendance History
```bash
curl -X GET "http://localhost:1300/api/attendance/employee/E001?month=2026-07"
```
✅ Expected: Employee attendance with stats (present, half, absent, late, avg_hours)

#### 3.3 Get Raw Punches
```bash
curl -X GET "http://localhost:1300/api/attendance/punches?enroll_number=E001&work_date=2026-07-06"
```
✅ Expected: Array of punch records (in/out times with device info)

#### 3.4 Add Manual Punch
```bash
curl -X POST http://localhost:1300/api/attendance/punches/manual \
  -H "Content-Type: application/json" \
  -d '{
    "enroll_number": "E001",
    "punch_time": "2026-07-06T09:15:00Z",
    "device_id": "{device_id}",
    "reason": "Late arrival - traffic"
  }'
```
✅ Expected: Punch record created with source='manual'

#### 3.5 Get Monthly Summary
```bash
curl -X GET "http://localhost:1300/api/attendance/summary/month?month=2026-07"
```
✅ Expected: Grouped attendance counts by employee (present, absent, half-day, late)

---

### **4. PAYROLL MODULE** (`/api/payroll`)

#### 4.1 Get Monthly Payroll
```bash
curl -X GET "http://localhost:1300/api/payroll?month=2026-07"
```
✅ Expected: Array of payroll records with employee info and amounts

#### 4.2 Get Employee Payroll History
```bash
curl -X GET "http://localhost:1300/api/payroll/employee/{employee_id}?month=2026-07"
```
✅ Expected: Employee payroll records (single month or all)

#### 4.3 Compute Payroll (CRITICAL - Salary Calculation)
```bash
curl -X POST http://localhost:1300/api/payroll/compute \
  -H "Content-Type: application/json" \
  -d '{
    "month": "2026-07"
  }'
```
✅ Expected: Payroll computed for all active employees
- **Verify calculation:**
  - One Day Salary = Total Salary / 30
  - Base Earned = (One Day Salary × Days Attended) - (One Day Salary/2 × Days Half)
  - Overtime = (One Day Salary / 8) × (Hours Worked - 8) for hours > 8
  - Total Earnings = Base Earned + Overtime
  - Deductions = Professional Tax + Provident Fund
  - Net Pay = Total Earnings - Deductions (capped at Total Salary)

#### 4.4 Finalize Payroll
```bash
curl -X POST http://localhost:1300/api/payroll/finalize \
  -H "Content-Type: application/json" \
  -d '{
    "month": "2026-07"
  }'
```
✅ Expected: Payroll status changed to 'finalized', locked=true

#### 4.5 Get Salary Slip
```bash
curl -X GET "http://localhost:1300/api/payroll/{payroll_id}/slip"
```
✅ Expected: Detailed salary slip with employee, attendance, earnings, deductions, overtime details

#### 4.6 Export Payroll for Bank
```bash
curl -X GET "http://localhost:1300/api/payroll/export/bank?month=2026-07"
```
✅ Expected: CSV/JSON with enroll_number, employee_name, amount, reference for bank transfer

---

### **5. SETTINGS MODULE** (`/api/settings`)

#### 5.1 Get Attendance Rules
```bash
curl -X GET http://localhost:1300/api/settings/attendance-rules
```
✅ Expected: shift_start, shift_end, late_arrival_time, grace_period_minutes, weekend_days

#### 5.2 Update Attendance Rules
```bash
curl -X PUT http://localhost:1300/api/settings/attendance-rules \
  -H "Content-Type: application/json" \
  -d '{
    "shift_start": "08:30:00",
    "shift_end": "17:30:00",
    "late_arrival_time": "14:00:00",
    "grace_period_minutes": 20,
    "weekend_days": ["Sunday", "Saturday"]
  }'
```
✅ Expected: Updated rules returned

#### 5.3 Get Company Settings
```bash
curl -X GET http://localhost:1300/api/settings/company
```
✅ Expected: company_name, timezone, currency

#### 5.4 Update Company Settings
```bash
curl -X PUT http://localhost:1300/api/settings/company \
  -H "Content-Type: application/json" \
  -d '{
    "company_name": "My Company Ltd.",
    "timezone": "Asia/Kolkata",
    "currency": "INR"
  }'
```
✅ Expected: Updated settings

#### 5.5 Get Holidays
```bash
curl -X GET "http://localhost:1300/api/settings/holidays?year=2026"
```
✅ Expected: Array of holidays with dates and descriptions

#### 5.6 Add Holiday
```bash
curl -X POST http://localhost:1300/api/settings/holidays \
  -H "Content-Type: application/json" \
  -d '{
    "holiday_date": "2026-08-15",
    "holiday_name": "Independence Day",
    "description": "National holiday",
    "is_optional": false
  }'
```
✅ Expected: Holiday created

#### 5.7 Delete Holiday
```bash
curl -X DELETE http://localhost:1300/api/settings/holidays/{holiday_id}
```
✅ Expected: `{"success":true,"message":"Holiday deleted"}`

---

### **6. REPORTS MODULE** (`/api/reports`)

#### 6.1 Get Attendance Trends
```bash
curl -X GET "http://localhost:1300/api/reports/attendance-trends?month=2026-07"
```
✅ Expected: Attendance summary by department (present, absent, late counts)

#### 6.2 Get Device Health
```bash
curl -X GET http://localhost:1300/api/reports/device-health
```
✅ Expected: Device health status
- Active: last_seen < 1 hour
- Recently Active: last_seen < 24 hours
- Inactive: last_seen > 24 hours
- Offline: status = 'disconnected'

#### 6.3 Get Payroll Summary
```bash
curl -X GET "http://localhost:1300/api/reports/payroll-summary?month=2026-07"
```
✅ Expected: Total earnings, deductions, net pay, avg salary, finalized/draft count

#### 6.4 Get Department Summary
```bash
curl -X GET "http://localhost:1300/api/reports/department-summary?month=2026-07"
```
✅ Expected: Grouped by department: count, total_salary, total_overtime, total_deductions

#### 6.5 Get Overtime Trends
```bash
curl -X GET "http://localhost:1300/api/reports/overtime-trends?month=2026-07"
```
✅ Expected: Employees with overtime > 0, hours worked, overtime hours, amounts

#### 6.6 Get Sync History
```bash
curl -X GET "http://localhost:1300/api/reports/sync-history?device_id=&limit=50"
```
✅ Expected: Device sync logs with action, records_count, status, duration_ms

---

## Testing Checklist

### Phase 1: Basic CRUD Operations ✓
- [ ] Create device with valid IP (192.168.x.x format)
- [ ] Create device with invalid IP (reject with error)
- [ ] Create employee with all required fields
- [ ] Update employee details
- [ ] Delete employee (soft delete, is_deleted = true)
- [ ] Create 3+ employees across 2+ departments

### Phase 2: Attendance Operations ✓
- [ ] Get daily attendance roster
- [ ] Get employee attendance with stats (present, half, absent)
- [ ] Add manual punch entry
- [ ] Verify manual punch shows in raw punches

### Phase 3: Payroll Calculation (CRITICAL) ✓
- [ ] Ensure employees have salary structure
- [ ] Compute payroll for a month
- [ ] **Verify calculation:**
  - [ ] One Day Salary = Total / 30
  - [ ] Days Attended counted correctly
  - [ ] Days Half counted correctly
  - [ ] Overtime only for hours > 8/day
  - [ ] Net Pay = Earnings - Deductions
  - [ ] Net Pay never exceeds Total Salary
- [ ] Finalize payroll (status → finalized, locked → true)
- [ ] Get salary slip (shows breakdown)
- [ ] Export payroll (bank transfer format)

### Phase 4: Settings & Rules ✓
- [ ] Get attendance rules (shift times, grace period, weekend days)
- [ ] Update rules (change shift_start to 08:30)
- [ ] Verify change reflected in system
- [ ] Get/update company settings
- [ ] Add holidays
- [ ] Delete holiday

### Phase 5: Reports & Analytics ✓
- [ ] Get device health (shows all devices with status)
- [ ] Get payroll summary (totals correct)
- [ ] Get department summary (grouped correctly)
- [ ] Get overtime trends (overtime > 0 filtered)
- [ ] Get sync history (logs present)

### Phase 6: Error Handling ✓
- [ ] Create device with invalid IP → 400 error
- [ ] Create device with port > 65535 → 400 error
- [ ] Get non-existent employee → 404 error
- [ ] Create employee without required fields → 400 error
- [ ] Finalize already finalized payroll → 400 error

### Phase 7: Data Validation ✓
- [ ] Salary structure total = base + allowances - deductions
- [ ] Attendance rules updated system-wide
- [ ] Soft deletes don't remove data
- [ ] Timestamps consistent (UTC)

---

## Success Criteria

✅ **PASS** if:
- All 39 endpoints respond with correct status codes
- CRUD operations work (Create, Read, Update, Delete)
- Payroll calculation logic verified correct
- Error handling returns proper error messages
- Filtering/sorting works as expected
- All validation rules enforced

❌ **FAIL** if:
- Any endpoint returns 500 error
- Payroll calculation incorrect
- Soft deletes don't work
- Filters don't filter
- Missing error handling

---

## Postman Collection

For easier testing, import this Postman environment:

```json
{
  "info": {
    "name": "AttendX Backend API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Devices",
      "item": [
        {"name": "Get All Devices", "request": {"method": "GET", "url": "{{base_url}}/api/devices"}},
        {"name": "Create Device", "request": {"method": "POST", "url": "{{base_url}}/api/devices"}},
        {"name": "Get Device Status", "request": {"method": "GET", "url": "{{base_url}}/api/devices/{{device_id}}/status"}}
      ]
    }
  ],
  "variable": [
    {"key": "base_url", "value": "http://localhost:1300"},
    {"key": "device_id", "value": ""},
    {"key": "employee_id", "value": ""}
  ]
}
```

---

## Common Issues & Fixes

| Issue | Solution |
|-------|----------|
| CORS Error | Check FRONTEND_URL in .env = http://localhost:5173 |
| Database Connection Error | Verify SUPABASE_URL and SERVICE_ROLE_KEY in .env |
| Port 1300 in use | `lsof -i :1300` then `kill -9 <PID>` |
| Salary calculation wrong | Check salary_structure.total_salary includes allowances |
| Endpoints return 404 | Ensure routes are registered in src/routes/index.js |
| Timestamp format issues | All times should be ISO 8601 UTC format |

---

**Ready to test?** Start with Phase 1 and report results! 🚀

