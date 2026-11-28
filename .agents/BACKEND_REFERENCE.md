# Backend API Reference

Express.js, port 1300, base path varies by module (`/api/devices`, `/api/employees`, etc). All responses are JSON with a `success: boolean` field; errors are `{ success: false, error: "message" }` with an appropriate HTTP status (400 validation, 404 not found, 500 server error).

Client wrapper: `web/src/lib/api.js` — every endpoint below has a corresponding `api.xxx()` method there. Add new backend endpoints there when you add them here.

**40 endpoints total**, all live-tested against the real Supabase instance. Fully verified working — no known bugs as of this writing.

## Devices (`/api/devices`) — 8 endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/` | List all devices |
| GET | `/:id` | Single device |
| POST | `/` | Create. Validates `ip_address` (regex) and `port` (1–65535) |
| PUT | `/:id` | Update |
| DELETE | `/:id` | Soft delete (`is_active: false`) |
| GET | `/:id/users` | Users enrolled on this device (`device_users` table) |
| GET | `/:id/status` | `{ id, name, status, last_seen, last_sync }` |
| POST | `/:id/commands` | Queue a command (`command_type`, `payload`, `priority`) → inserts into `device_commands` as `pending`. Actual execution happens agent-side, not here. |
| GET | `/:id/commands` | Command history, optional `?status=` filter |

## Employees (`/api/employees`) — 7 endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/` | List. Filters: `?department=`, `?is_active=true\|false` |
| GET | `/:id` | Single employee (UUID) |
| POST | `/` | Create. Required: `enroll_number` (number, unique), `name`, `base_salary` |
| PUT | `/:id` | Update — arbitrary field passthrough |
| DELETE | `/:id` | Soft delete (`is_deleted: true`) |
| GET | `/:id/salary-structure` | Current active structure (`effective_to IS NULL`) |
| POST | `/:id/salary-structure` | Creates a **new** structure row, marks the previous one's `effective_to = today`. This is append-only history, not an in-place edit. |

**Gotcha**: `enroll_number` is `INT` in Postgres. Always send it as a number (`Number(value)`), never a string like `"E001"` — this caused real bugs during development (see PROJECT_LOG.md).

## Attendance (`/api/attendance`) — 6 endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/daily?work_date=YYYY-MM-DD` | Full roster for one day |
| GET | `/employee/:enroll_number?month=YYYY-MM` | One employee's month, plus computed `stats: { total_days, present, half_days, absent, late, avg_hours }` |
| GET | `/punches?enroll_number=&work_date=&device_id=` | Raw punch events, any combination of filters, capped at 500 rows |
| POST | `/punches/manual` | Insert a raw punch. Required: `enroll_number`, `punch_time`, `device_id`. Sets `source: 'manual'`. **Does not** touch `daily_attendance` — see next row. |
| **PUT** | **`/daily`** | **Added during frontend work, not part of the original 39.** Upserts `daily_attendance` directly by `(enroll_number, work_date)`. Body: `{ enroll_number, work_date, status, in_time?, out_time?, total_hours?, is_late? }`. `status` must be one of `present`/`absent`/`half-day`. This is what the Attendance grid's edit modal and right-click "Mark present/absent/half-day" actually call — it's the only way to directly set a day's status from the UI (there's no automatic punch→status computation in the API layer, that logic lives in the agent). |
| GET | `/summary/month?month=YYYY-MM` | All employees, grouped: `{ [enroll_number]: { present, half_days, absent, late } }` |

## Payroll (`/api/payroll`) — 6 endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/?month=YYYY-MM` | Payroll records for a month. **Month gets normalized** — see gotcha below |
| GET | `/employee/:employee_id?month=` | One employee's payroll history (or one month if `month` given) |
| POST | `/compute` | Body `{ month }`. Runs the 8-step calc below for every active employee, upserts `payroll` rows as `status: 'draft'` |
| POST | `/finalize` | Body `{ month }`. Flips all `draft` rows for that month to `finalized`, `locked: true` |
| GET | `/:payroll_id/slip` | One payroll record + the employee's basic info + `overtime_details` rows, assembled via separate queries (not a DB join — see Project Log) |
| GET | `/export/bank?month=` | Finalized-only, formatted as `{ enroll_number, employee_name, account_number: 'TO_BE_ADDED', amount, reference }[]` — bank transfer file starting point |

**Gotcha**: `payroll.payroll_month` is a Postgres `DATE` column. The frontend/callers pass `"2026-07"` (7 chars); the backend has a `normalizeMonth()` helper in both `payroll.controller.js` and `reports.controller.js` that appends `-01` when the string is 7 characters. If you add a new payroll/report query filtering by month, use that helper — passing a bare `"2026-07"` straight to `.eq('payroll_month', month)` will throw `invalid input syntax for type date`.

### The payroll calculation (8 steps, in `computePayroll`)

For each active employee, for the given month:
1. **One Day Salary** = `salary_structure.total_salary / 30`
2. **Attendance counts** from `daily_attendance`: `days_attended` (present + half-day), `days_absent`, `days_half`
3. **Overtime**: for each day with `total_hours > 8`, excess hours × (`one_day_salary / 8`) — summed across the month
4. **Base salary earned** = `(one_day_salary × days_attended) − (one_day_salary / 2 × days_half)`
5. **Total earnings** = base earned + overtime amount
6. **Deductions** = `salary_structure.professional_tax + provident_fund_employee`
7. **Net pay** = total earnings − deductions
8. **Cap**: `net_pay = min(net_pay, salary_structure.total_salary)` — safety cap, never pay out more than the structured total

Employees with no active `salary_structure` row are silently skipped (not an error).

## Settings (`/api/settings`) — 7 endpoints

| Method | Path | Notes |
|---|---|---|
| GET / PUT | `/attendance-rules` | Single row in `attendance_rules` (shift times, grace period, weekend days, etc). PUT fetches the existing row's id first, then updates by id — **the table has no natural singleton constraint**, don't try to upsert-by-nothing |
| GET / PUT | `/company` | Company name/timezone/currency — actually stored on the *same* `attendance_rules` row, just a different field subset |
| GET / POST | `/holidays` | **Backend exists and works. Deliberately not wired into the UI** — product decision, no holiday panel in this system |
| DELETE | `/holidays/:id` | Same — exists, unused by frontend |

## Reports (`/api/reports`) — 6 endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/attendance-trends?month=` | Reads `vw_attendance_trends` view — **grouped by employee × month, not by day.** If you need a daily trend line, you must aggregate multiple months' rows client-side (sum across employees per month) — this is what the Dashboard's trend chart does. There is no day-granularity trend endpoint. |
| GET | `/device-health` | All devices + computed `health_status`: `Active` (<5min), `Recently Active` (<1hr), `Inactive (<24h)`, `Offline (>24h)`, `Never Connected` |
| GET | `/payroll-summary?month=` | Totals: earnings, deductions, net pay, avg salary, finalized/draft counts |
| GET | `/department-summary?month=` | Grouped by department (joined client-side in the controller, not a SQL join — employee IDs from payroll rows are looked up separately) |
| GET | `/overtime-trends?month=` | Payroll rows with `overtime_hours > 0`, sorted descending |
| GET | `/sync-history?device_id=&limit=` | `sync_history` table, most recent first |

## A note on joins

Several controllers **used to** use Supabase's embedded-relation syntax (`select('*, employees(name)')`) but this was removed everywhere during bug-fixing — the relation syntax didn't resolve correctly against this schema/PostgREST setup and caused 500s. The fix pattern used throughout: query the base table, then a second query to fetch related rows by ID list, then merge client-side (in the controller) with a `Object.fromEntries(...)` lookup map. If you add a new endpoint needing related data, follow this pattern rather than reaching for embedded relations again.
