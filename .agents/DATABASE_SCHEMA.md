# Database Schema

Supabase PostgreSQL. Source of truth: `machines/database/001_schema_v2.sql`. 14 tables + 3 views, all deployed and live.

## Tables

### `attendance_rules`
Singleton-ish config row (no enforced singleton constraint — code fetches "the first row" by convention). Also doubles as company settings storage.
`company_name, timezone, currency, shift_start, shift_end, late_arrival_time, grace_period_minutes, weekend_days[], salary_calculation_method, working_hours_per_day, overtime_rate, enable_gatekeeper, enable_leave_management, enable_pf_calculation`

### `holidays`
`holiday_date (unique), holiday_name, description, is_optional`. Backend CRUD exists; **not exposed in the UI** (product decision).

### `devices`
`machine_id (unique int), name, ip_address (inet), port, serial_number, firmware, mac_address, model, status, last_seen, last_sync, grace_period_override, device_group, is_active`

### `employees`
`enroll_number (unique int, NOT the same as id), name, email, phone, department, designation, employment_type, joining_date, base_salary, allowances (jsonb), deductions (jsonb), total_salary, track_attendance, primary_device_id (→devices), assigned_devices (uuid[]), is_active, is_deleted, password, privilege, card_number`

**`enroll_number` is `INT`, not the primary key.** The primary key is `id (uuid)`. Attendance/punch tables reference employees by `enroll_number`, not by `id` — this is intentional (mirrors how physical devices identify users) but means you sometimes need both: `id` for API path params, `enroll_number` for attendance queries.

### `device_users`
Users as seen enrolled *on a specific device* (may differ from the employees table until synced). `device_id, enroll_number, device_uid, name, privilege, card_number, synced_at`. Unique on `(device_id, enroll_number)`.

### `raw_punches`
Every individual punch event. `enroll_number, punch_time, device_id, verify_mode, source ('device'|'manual'), added_by, reason`. Unique on `(enroll_number, punch_time, device_id)`.

### `daily_attendance`
The computed/authoritative daily status — this is what the Attendance grid reads and writes. `work_date, enroll_number, in_time, out_time (both TIMESTAMP, not just TIME), total_hours, status ('present'|'absent'|'half-day'), is_late, late_by_mins, grace_applied, is_excluded, computed_at`. Unique on `(work_date, enroll_number)` — this is what makes the `PUT /api/attendance/daily` upsert work.

### `salary_structure`
Append-only history, not edited in place. `employee_id, effective_from, effective_to (null = current), base_salary, dearness_allowance, house_rent_allowance, transport_allowance, special_allowance, other_allowances (jsonb), total_salary, professional_tax, provident_fund_employee, provident_fund_employer, other_deductions (jsonb)`. **No unique constraint on `(employee_id, effective_from)`** — don't assume you can upsert on that pair.

### `payroll`
One row per employee per month. `employee_id, payroll_month (DATE), total_days, working_days, days_attended, days_absent, days_half, max_consecutive_absence, absence_window_start/end, sundays_deducted, one_day_salary, base_salary_earned, overtime_hours, overtime_amount, total_earnings, professional_tax, provident_fund, other_deductions, total_deductions, net_pay, status ('draft'|'finalized'), locked, prepared_by, approved_by, approved_at, notes`. Unique on `(employee_id, payroll_month)` — this is what `computePayroll`'s upsert relies on.

Note: several columns exist in the schema but aren't populated by the current `computePayroll` logic (`max_consecutive_absence`, `absence_window_start/end`, `sundays_deducted`) — reserved for a more advanced consecutive-absence rule that was designed but not implemented in the calculation function.

### `overtime_details`
Per-day overtime breakdown, meant to back the salary slip. `payroll_id, work_date, enroll_number, hours_worked, overtime_hours, hourly_rate, overtime_amount, notes`. **Currently never written to** — `computePayroll` calculates overtime totals but doesn't insert per-day rows here. The salary slip endpoint queries this table and will return an empty array until that's wired up.

### `device_commands`
Queue for agent-executed commands. `device_id, command_type, payload (jsonb), priority, status ('pending'|...), result, executed_at, retries, max_retries`.

### `sync_history`
Agent sync event log. `device_id, device_name, action, records_count, status, message, duration_ms`.

### `agent_heartbeat`
One row per agent instance. `agent_id (PK), last_ping, ip_address, version, status, machine_statuses (jsonb)`.

### `audit_log`
Generic change log. `table_name, record_id, action, old_values (jsonb), new_values (jsonb), ...` — exists in schema, not actively written to by any current controller.

## Views

- **`vw_attendance_trends`** — joins `daily_attendance` + `employees`, grouped by **employee × month** (not by day), last 90 days. Columns: `enroll_number, name, department, month, present_days, half_days, absent_days, late_days, avg_hours`.
- **`vw_current_payroll_summary`** — current month payroll rollup.
- **`vw_device_health`** — device status view (the `reports.controller.js` `getDeviceHealth` endpoint actually recomputes health status in JS from the raw `devices` table rather than using this view directly, but the view exists for direct SQL use).

## Current seed state (as of this writing)

**`employees`** — 5 clean rows, deliberately seeded for demo purposes:
| enroll_number | name | department | designation |
|---|---|---|---|
| 1001 | John Doe | IT | Senior Developer |
| 1002 | Priya Sharma | HR | Manager |
| 1003 | Arjun Mehta | Sales | Executive |
| 1004 | Sara Khan | IT | Designer |
| 1005 | Vikram Rao | Finance | Analyst |

Each has a `salary_structure` row and roughly a week of varied `daily_attendance` data (July 2026, mix of present/absent/half-day/late) — enough to exercise the Attendance grid, Dashboard charts, and payroll computation meaningfully.

**`devices`** — 6 rows, **but this is junk test data** left over from backend endpoint testing (names like "Updated Name", "T13681", IPs like `192.168.1.199`). Not curated demo data. **Needs reseeding with realistic device names/IPs before or while building the Devices page.**

**`payroll`** — gets populated/wiped by whoever last ran `POST /api/payroll/compute` and tested things; don't assume it's in a particular state, always compute fresh when demoing.
