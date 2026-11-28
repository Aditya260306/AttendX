# AttendX System Architecture, Database Mapping & Business Logic Reference

This document provides a comprehensive mapping of the system architecture, database schema, foreign key relationships, table columns, data flow pipelines, and business logic rules across the AttendX platform.

---

## 1. System Entity Relationship Diagram

```
┌─────────────────┐       1:N       ┌───────────────────┐
│     devices     │ ───────────────>│   device_users    │ (device_id, enroll_number UNIQUE)
└────────┬────────┘                 └─────────▲─────────┘
         │ 1:N                                │ N:1
         ├────────────────────────────────────┤
         │                                    │
         ▼ 1:N                                │ N:1
┌─────────────────┐       1:N       ┌─────────┴─────────┐
│   raw_punches   │ <────────────── │     employees     │ (enroll_number UNIQUE)
└─────────────────┘ (enroll_number) └─────────┬─────────┘
                                              │ 1:N
                                              ▼
                                    ┌───────────────────┐
                                    │ salary_structure  │ (employee_id -> employees.id)
                                    └─────────┬─────────┘
                                              │ 1:N
                                              ▼
┌─────────────────┐       1:N       ┌───────────────────┐
│ daily_attendance│ <────────────── │      payroll      │ (employee_id -> employees.id,
└─────────────────┘ (enroll_number) └─────────┬─────────┘  payroll_month DATE)
                                              │ 1:N
                                              ▼
                                    ┌───────────────────┐
                                    │ overtime_details  │ (payroll_id -> payroll.id)
                                    └───────────────────┘
```

---

## 2. Table-by-Table Schema & Foreign Key Map

### A. `attendance_rules` (System & Policy Settings)
* **Primary Key:** `id` (`UUID`)
* **Purpose:** Stores company-wide attendance, shift, grace period, and salary calculation rules.
* **Columns:**
  * `company_name`: `VARCHAR` — Display name on reports and slips.
  * `timezone`: `VARCHAR` — System timezone (default: `'Asia/Kolkata'`).
  * `currency`: `VARCHAR` — System currency (default: `'INR'`).
  * `shift_start`: `TIME` — Global default shift start (e.g. `'09:00:00'`).
  * `shift_end`: `TIME` — Global default shift end (e.g. `'18:00:00'`).
  * `late_arrival_time`: `TIME` — Late arrival threshold (e.g. `'09:15:00'`).
  * `grace_period_minutes`: `INT` — Grace window in minutes (default: `15`).
  * `weekend_days`: `TEXT[]` — List of weekly off days (default: `['Sunday']`).
  * `salary_calculation_method`: `VARCHAR` — Default salary base mode (`'30days'`).
  * `working_hours_per_day`: `INT` — Standard daily working hours (default: `8`).
  * `overtime_rate`: `DECIMAL` — Overtime pay rate multiplier (default: `1.0`).
  * `half_day_threshold_hrs`: `DECIMAL` — Minimum hours required to avoid Half Day penalty (default: `4.5`).

### B. `holidays` (Universal Company Holidays)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `UNIQUE(holiday_date)`
* **Purpose:** Universal company holiday calendar.
* **Columns:**
  * `holiday_date`: `DATE` — Calendar date of holiday (`YYYY-MM-DD`).
  * `holiday_name`: `VARCHAR` — Name of holiday (e.g. `'Independence Day'`).
  * `description`: `TEXT` — Optional description.
  * `is_optional`: `BOOLEAN` — Restricted/optional holiday flag.

### C. `devices` (Biometric Machine Registry)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `machine_id INT UNIQUE`
* **Purpose:** Registered physical ESSL K30 Pro / ZKTeco biometric hardware.
* **Columns:**
  * `machine_id`: `INT` — Unique numerical device ID in agent config.
  * `name`: `VARCHAR` — Friendly name (e.g. `'Office Main Gate'`).
  * `ip_address`: `INET` — LAN IP address of biometric device.
  * `port`: `INT` — TCP port (default: `4370`).
  * `shift_start` / `shift_end`: `TIME` — Optional device-specific shift overrides.
  * `status`: `VARCHAR` — Connectivity state (`'connected'`, `'disconnected'`, `'error'`).
  * `last_seen`: `TIMESTAMPTZ` — Last successful connection timestamp.
  * `last_sync`: `TIMESTAMPTZ` — Last attendance log pull timestamp.

### D. `employees` (Master Employee Records)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `enroll_number INT UNIQUE`
* **Foreign Key:** `primary_device_id` -> `devices(id)`
* **Purpose:** Master employee profiles linked to biometric enrollment IDs.
* **Columns:**
  * `enroll_number`: `INT` — Numerical biometric enrollment ID programmed on hardware.
  * `name`: `VARCHAR` — Employee full name.
  * `department` / `designation`: `VARCHAR` — Department and role assignment.
  * `base_salary`: `DECIMAL(12,2)` — Monthly base pay used for 30-day daily rate.
  * `primary_device_id`: `UUID` — Primary biometric device assignment.
  * `track_attendance`: `BOOLEAN` — Flag to include/exclude employee from attendance ledger.
  * `overtime_eligible`: `BOOLEAN` — Flag to enable/disable daily overtime.
  * `is_active` / `is_deleted`: `BOOLEAN` — Active and soft-delete status flags.

### E. `device_users` (Device Enrollment Slots)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `UNIQUE(device_id, enroll_number)`
* **Foreign Keys:** `device_id` -> `devices(id) ON DELETE CASCADE`
* **Purpose:** Tracks user slot numbers (`device_uid`) on individual physical machines.
* **Columns:**
  * `device_id`: `UUID` — Hardware device reference.
  * `enroll_number`: `INT` — Employee biometric enrollment ID.
  * `device_uid`: `INT` — Hardware slot index (1..65535).
  * `synced_at`: `TIMESTAMPTZ` — Last user push/pull timestamp.

### F. `raw_punches` (Biometric Punch Audit Trail)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `UNIQUE(enroll_number, punch_time, device_id)`
* **Foreign Keys:** `device_id` -> `devices(id) ON DELETE CASCADE`
* **Purpose:** Immutable raw punch log received directly from biometric machines.
* **Columns:**
  * `enroll_number`: `INT` — Join key to `employees.enroll_number`.
  * `punch_time`: `TIMESTAMP` — Local device time (`YYYY-MM-DD HH:mm:ss`).
  * `device_id`: `UUID` — Biometric machine that recorded the punch.
  * `verify_mode`: `INT` — `0` = fingerprint, `1` = card, `2` = password.
  * `source`: `VARCHAR` — `'device'`, `'manual'`, `'api'`.

### G. `daily_attendance` (Per-Day Attendance Summary)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `UNIQUE(work_date, enroll_number)`
* **Purpose:** Daily attendance ledger serving the web Attendance matrix.
* **Columns:**
  * `work_date`: `DATE` — Attendance date (`YYYY-MM-DD`).
  * `enroll_number`: `INT` — Employee enrollment ID.
  * `in_time` / `out_time`: `TIMESTAMP` — First and last punch timestamps.
  * `total_hours`: `DECIMAL(5,2)` — Duration in hours between `out_time` and `in_time`.
  * `status`: `VARCHAR` — Status string (`'Present'`, `'Present (No Out)'`, `'Half Day'`, `'Absent'`, `'Holiday'`, `'Weekend'`).
  * `is_late`: `BOOLEAN` — `true` if `in_time > shift_start + grace_period`.
  * `late_by_mins`: `INT` — Minutes arrived late.
  * `discard_overtime`: `BOOLEAN` — Daily overtime exclusion toggle.
  * `is_modified`: `BOOLEAN` — `true` if edited manually by manager in UI (protects row from machine overwrite).
  * `modification_history`: `JSONB` — Historical audit trail of manual changes.

### H. `salary_structure` (Compensation Breakdown)
* **Primary Key:** `id` (`UUID`)
* **Foreign Key:** `employee_id` -> `employees(id) ON DELETE CASCADE`
* **Purpose:** Per-employee compensation and tax breakdown.
* **Columns:**
  * `employee_id`: `UUID` — Employee reference.
  * `base_salary`: `DECIMAL(12,2)` — Monthly base pay.
  * `dearness_allowance`, `house_rent_allowance`, `transport_allowance`, `special_allowance`: `DECIMAL` — Allowance components.
  * `professional_tax`: `DECIMAL` — Monthly tax deduction.
  * `provident_fund_employee`: `DECIMAL` — Employee PF deduction.
  * `total_salary`: `DECIMAL` — Total gross pay.

### I. `payroll` (Monthly Computed Payroll Ledger)
* **Primary Key:** `id` (`UUID`)
* **Constraints:** `UNIQUE(employee_id, payroll_month)`
* **Foreign Key:** `employee_id` -> `employees(id) ON DELETE CASCADE`
* **Purpose:** Monthly payroll records for banking export and salary slips.
* **Columns:**
  * `payroll_month`: `DATE` — First day of month (`YYYY-MM-01`).
  * `days_attended` / `days_absent` / `days_half`: `INT` — Calculated attendance counts.
  * `one_day_salary`: `DECIMAL` — `base_salary / 30`.
  * `base_salary_earned`: `DECIMAL` — `(30 - days_absent - 0.5 * days_half) * (base_salary / 30)`.
  * `overtime_hours`: `DECIMAL` — Monthly accumulated overtime hours (>8 hrs/day).
  * `overtime_amount`: `DECIMAL` — Overtime earnings.
  * `total_earnings`: `DECIMAL` — Gross earnings before tax (`base_salary_earned + overtime_amount`).
  * `total_deductions`: `DECIMAL` — Sum of PT + PF + other deductions.
  * `net_pay`: `DECIMAL` — `total_earnings - total_deductions`.
  * `status`: `VARCHAR` — `'draft'` or `'finalized'`.
  * `locked`: `BOOLEAN` — Locks record against further edits once finalized.

### J. `overtime_details` (Per-Day Overtime Items)
* **Primary Key:** `id` (`UUID`)
* **Foreign Key:** `payroll_id` -> `payroll(id) ON DELETE CASCADE`
* **Purpose:** Itemized daily overtime breakdown attached to monthly payroll slips.
* **Columns:**
  * `payroll_id`: `UUID` — Reference to parent monthly `payroll` row.
  * `work_date`: `DATE` — Date overtime occurred.
  * `enroll_number`: `INT` — Employee enrollment ID.
  * `hours_worked`: `DECIMAL` — Total hours worked on date.
  * `overtime_hours`: `DECIMAL` — Excess hours above standard 8 hours.
  * `hourly_rate`: `DECIMAL` — Daily hourly rate (`one_day_salary / 8`).
  * `overtime_amount`: `DECIMAL` — Overtime pay earned on date.

---

## 3. Core Business Logic & Pipelines

### A. Punch Sync & Deduplication Pipeline
1. Physical device records punch -> Agent reads via `getAttendances()`.
2. Agent formats timestamp to local string (`YYYY-MM-DD HH:mm:ss`).
3. Agent executes batch upsert into `raw_punches` with `ignoreDuplicates: true`.
4. PostgreSQL ignores duplicate exact timestamps `(enroll_number, punch_time, device_id)`.
5. New timestamps (e.g. evening OUT punch) are inserted into `raw_punches`.

### B. Daily Attendance Ledger Calculation Rules
1. `computeDailyAttendance(dateStr)` fetches `raw_punches` for `work_date = dateStr`.
2. Checks `holidays` table for `dateStr`.
3. Checks `isWeekend` against `attendance_rules.weekend_days`.
4. Inspects existing `daily_attendance` rows: if `is_modified === true`, the row is **preserved** and not overwritten by automated machine sync.
5. Status determination logic:
   - **Holiday & 0 punches:** `status = 'Holiday'` (0 deduction).
   - **Holiday & 1+ punches:** `status = 'Holiday'`, calculates `in_time`, `out_time`, `total_hours`.
   - **Weekend & 0 punches:** `status = 'Weekend'` (0 deduction).
   - **0 punches on regular workday:** `status = 'Absent'` (1 day salary deduction).
   - **1 punch:** `status = 'Present (No Out)'`, `in_time` recorded, `total_hours = 0`, checks late arrival against shift start + grace period.
   - **2+ punches:** `in_time` = first punch, `out_time` = last punch, `total_hours` = difference in hours. If `total_hours < 4.5`, `status = 'Half Day'`; else `status = 'Present'`.

### C. Monthly Payroll Computation Formula
$$\text{One Day Salary} = \frac{\text{Base Salary}}{30}$$
$$\text{Payable Days} = 30 - \text{Days Absent} - (0.5 \times \text{Days Half})$$
$$\text{Base Salary Earned} = \text{Payable Days} \times \text{One Day Salary}$$
$$\text{Overtime Amount} = \text{Overtime Hours} \times \left(\frac{\text{One Day Salary}}{8}\right) \times \text{Overtime Rate}$$
$$\text{Net Pay} = \text{Base Salary Earned} + \text{Overtime Amount} - \text{Total Deductions}$$

- Universal company holidays do **not** contribute to `Days Absent`.
- Holidays break unexcused continuous absence streaks so adjacent Sundays/holidays are not penalized.
