# AttendX — Audit, faster-system proposal and feature plan (28 Nov 2026)

Five read-only audits (Sonnet sub-agents): backend API, device agent, database, web app,
architecture/speed. Items marked ✅ were re-checked by hand against the code or the live API.

---

## 0. Do this yourself first (security)

- ✅ `SUPABASE_SERVICE_ROLE_KEY` (plus anon key and device comm keys) is committed in
  `machines/.env` and the root `.env` (commits e03192f, 03ccff7), and pushed to
  **github.com/Aditya260306/AttendX, which is PUBLIC**. Anyone can read and write the whole
  database. **Rotate both Supabase keys now** and make the repo private. I will remove the
  `.env` files from git and add them to `.gitignore`.

---

## 1. Bugs that give wrong pay or attendance (fix first)

| # | Problem | Where | Effect |
|---|---|---|---|
| 1 | ✅ Half-days computed by the system are stored as "Half Day", but payroll looks for "half-day" | payroll.controller.js:176, 202 | Half-days are **paid as full days** |
| 2 | ✅ Month end is built with `toISOString()` in IST | payroll.controller.js:111 | Last day of every month is never read, so it counts as **absent** for everyone |
| 3 | Supabase returns at most 1,000 rows and the code never pages | payroll.controller.js:140, attendance.controller.js:455, reports.controller.js:36, agent sync-service.js:572 | 34 people × 31 days = 1,054 rows, so late-month days drop off. The month summary was observed missing employees on the live API. |
| 4 | ✅ "Compute payroll" upserts `status:'draft', locked:false` on every row | payroll.controller.js:325 | **Finalised payroll is silently unlocked and overwritten** |
| 5 | Payroll ignores the holidays table, future days and joining date | payroll.controller.js:198 | Holidays, not-yet-happened days and pre-joining days are deducted |
| 6 | Sunday-penalty streak walks into the previous month (not loaded) and hard-codes Sunday | payroll.controller.js:196–231 | When the 1st is a Sunday (Nov 2026), many people lose a day |
| 7 | Payable days = `30 − absent` in every month | payroll.controller.js:256 | February and 31-day months are paid wrongly |
| 8 | Payroll uses today's salary (`effective_to IS NULL`) even for past months; a DB trigger recomputes the day rate differently | payroll.controller.js:154, schema v2:396 | Wrong day rate after a salary change; manual edits overwritten |
| 9 | One punch = full paid day; a holiday with punches gets 0 h and no overtime | attendance.controller.js:703–715 | Wrong status and pay |
| 10 | Duplicate `attendance_rules` rows make `.single()` fail | attendance.controller.js:644, sync-service.js:534 | All recompute stops |
| 11 | Raw `req.body` is passed to `.update()` (settings, employees, devices) | settings.controller.js:47, employees.controller.js:172 | Any column can be overwritten |

## 2. Things that can break or lose data

- **No login anywhere.** Anyone on the network can change payroll or queue `clear_logs` on a device. Most tables have no row-level security, so the anon key can read salaries.
- ✅ **`clear_logs` wipes the device without syncing first.** Recent punches are lost (agent command-processor.js:186).
- ✅ **The incremental sync filters by the PC's clock minus 2 minutes.** A device clock running slow **drops punches permanently** (agent sync-service.js:143). The logs show hundreds of "new" punches turning up on a later full sync.
- ✅ **The zklib patch step was removed from `postinstall`.** Some hand edits live only in `node_modules`, so any `npm install` breaks add-user, delete-user, restart and set-time.
- **Agent failures that need a restart:**
  - Commands stuck in `processing` forever.
  - Commands with no `transport` value never run.
  - A device skipped until restart if Supabase was unreachable at boot.
  - TCP sessions leak, and a disconnect can hang for 120 s.
  - `uncaughtException` is swallowed instead of restarting the service.
- **Web app shows wrong or stuck data:**
  - The query cache can show the previous month after switching months.
  - Payroll keeps old rows when a request fails.
  - Settings spins forever on error.
  - Today and the current month are computed in UTC, so between 00:00 and 05:30 IST they show yesterday.
- **Backup upload has no file-size limit and saves nothing.** Every batch fails on `device_id NOT NULL`, yet the response still says success.

## 3. Why it is slow (measured)

- Every Supabase call takes about 290 ms, because the database is far away. `/health` takes 2 ms.
- **Attendance page:** one request per employee per month, so about 40 requests per visit, re-fetched on every visit.
- **Dashboard:** 7 requests; the slowest (`attendance-trends`, 0.9 s) pulls 90 days of every column.
- **Recompute:** about 7 database calls *per day*, one after another, so about 60 s for a month, inside one HTTP request. The agent does the same after every sync.
- **Agent:** downloads the **entire** device log every 5 minutes (5,315 records on Factory), and one lock blocks all commands while it does.
- **Web:** a single 1.95 MB JavaScript file (exceljs 0.9 MB is loaded for one button), and the 34 × 31 grid re-renders fully on every hover.

---

## 4. Proposal: a faster, safer system

Same stack (React + Express + Supabase + office agent), restructured:

1. **One place computes attendance, inside Postgres.**
   - A `compute_attendance(from, to)` SQL function replaces the two copies of the logic (agent and API).
   - It skips manually edited days.
   - **A month goes from about 60 s to under 1 s.**
2. **Payroll is computed inside Postgres too.**
   - `compute_payroll(month)` is one SQL statement.
   - It skips locked slips, reads holidays, leave, joining date and dated salary, and uses the correct days in month.
   - No 1,000-row limit applies.
3. **One request per screen.**
   - `/api/dashboard`, `/api/attendance?from&to` (whole grid in one call) and `/api/payroll?month`, each served from a SQL view or function.
   - **About 300 ms per screen** instead of 1–3 s.
4. **Faster web app.**
   - Load each page only when it's opened; load exceljs only on Export.
   - Memoised grid cells.
   - Fixed query cache, local dates, and errors shown instead of spinners.
   - **First load is about 4× smaller.**
5. **Agent:**
   - **Incremental reads:** only read the device when its record count changes, and checkpoint on the last stored punch time.
   - **Batching and locks:** batched inserts, and a lock per device so commands don't wait behind a sync.
   - **Safety:** sync before `clear_logs`, a nightly device clock sync, and a local outbox so punches survive internet cuts.
   - **Stability:** commit the patched zklib library, and restart on crash.
   - **Live updates:** turn real-time on, so **punches reach the dashboard in seconds**.
6. **Security:**
   - Admin login with Supabase Auth; the API checks the token.
   - Row-level security on every table, and allow-listed fields on every update.
   - Remove the `.env` files from git.
7. **Database clean-up:**
   - One status vocabulary, with a CHECK constraint.
   - Unique `attendance_rules` row; one active salary per employee.
   - Drop the payroll trigger; add the missing indexes.
8. **Safety net:** tests for month ends, IST, half-days, leave and the 1,000-row case, plus a GitHub Actions check.

---

## 5. Your features — proposed design

### A. Leave management (company-declared days off) — revised 28 Nov
- There are **no CL / SL / unpaid leave types**. Leave = a day off the company declares
  (festival, function, shutdown…), for everyone or for selected departments / devices / employees.
- Declared from Settings → Leave (name, date or date range, who it applies to, paid — default yes).
- Attendance shows those days as **LV** (with the name on hover); they are never "Absent" and never
  trigger the weekly-off penalty. Anyone who still punches in is shown as worked (overtime rules apply).
- Payroll counts them as paid days.

### A2. Date of joining (DOJ)
- Set on the employee (already a field). Days before DOJ are **not recorded as Absent**, show as
  "Not joined" in the grid and exports, and are unpaid in payroll without counting as absences.
  ✅ Done in Phase 1 (attendance calculation, agent, payroll, grid, export).

### B. Monthly attendance report export
- **Excel (.xlsx)** with three sheets:
  1. **Register:** the employee × day grid of P / A / H / L / LV / WO / HO, with totals for present, absent, late, leave, paid days and OT hours.
  2. **Daily in/out times:** each day's punch times.
  3. **Summary by department.**
- **PDF** version of the register for printing and signing (A4 landscape, company logo).
- **Filters:** month, department, device. Available from the Attendance ribbon and the File → Export page.

### C. Overtime eligibility (employee and device)
- **Employee:** an "Eligible for overtime" switch (`employees.overtime_eligible` already exists in the database).
- **Device:** an "Overtime counted at this device" switch.
- **Rule:** overtime is paid only if the employee is eligible **and** the day's punches came from an OT-enabled device.
- **Bulk editing:** set eligibility for a whole department or device at once.
- **Settings:** minimum OT (default 30 min), OT starts after N hours (default 8) and rate (default 1×).

### D. Fully editable payslip
- **What you can edit (until finalised):**
  - Every number: paid days, half-days, absent, leave, OT hours, OT rate, basic earned.
  - Extra lines you add yourself, e.g. bonus, incentive, arrears, or adjustment.
  - The slip's notes.
- **Live totals:** net pay recalculates as you type.
- **Audit trail:** every change stores who, when, old value, new value and reason, shown in the slip's history.
- **Recompute keeps your edits.** Recomputing payroll won't overwrite an edited slip unless you choose "Reset to calculated".
- **Finalise locks the slip. Unlock** is logged.
- The printed slip shows exactly the edited lines, still with **no PF or tax**.

---

## 6. Implementation order

| Phase | What | Result |
|---|---|---|
| 1 | Correctness fixes in §1 + agent data-loss fixes | Correct pay and attendance |
| 2 | Postgres functions, one-request screens, web speed-ups, agent incremental + realtime | Fast and smooth |
| 3 | Security (login, RLS, allow-lists, secrets out of git) | Safe |
| 4 | Features A–D | Leave, export, OT rules, editable payslip |
| 5 | Tests + CI, then re-audit | Stays working |

Each phase is tested against your running app before the next one starts. Database changes are
written as new migration files and applied only after you OK them.

## 7. Decisions needed (defaults used if you don't say otherwise)

1. Leave = company-declared days off (festivals etc.), paid by default.
2. Payslip extra lines: allow **additions only** (bonus, incentive, arrears), **or** also allow
   negative adjustment lines such as advance recovery? Default: additions plus a
   clearly-labelled "Adjustment" line that can be negative (no PF/tax lines).
3. Login: one or more admin users with email + password through Supabase Auth.

## 8. Phase 1 — done (28 Nov 2026)
- Payroll: rewritten as a tested pure module (`machines/src/services/payroll-calc.js`): half-day spelling,
  month end, 1,000-row paging, finalised slips never overwritten, holidays, future days, DOJ,
  weekly-off penalty limited to loaded data, correct salary per month, calendar-day pay basis,
  `dry_run` option. 13 tests in `testing/payroll-calc.test.cjs`.
- Attendance: one batched recompute for a whole range (`services/attendance-calc.js`) — identical
  results, ~60 s → 0.8 s per month; never writes future dates or days before DOJ; worked holidays count.
- API: allow-listed updates (employees, devices, settings), single settings row, device passwords
  no longer returned, trends report fixed and paged.
- Agent: 24 h overlap (no lost punches on slow clocks), sync before clear_logs, stuck/transport-less
  commands, device retry, socket cleanup, restart on crash, zklib edits saved as a patch-package patch.
- Web: local dates, month-switch cache bug, cache keys, payroll errors/races, settings retry,
  backup import recompute, payroll caches refresh after changes, "Not joined" days.

## 9. Phase 2 — done (28 Nov 2026)
Measured against the live Supabase database (each query ≈ 0.3 s away):

| What | Before | After |
|---|---|---|
| Attendance page requests | ~40 (one per employee) | 6 (grid = 1 request, 0.67 s) |
| Dashboard | 7 requests, slowest 1.5 s | 1 request, 0.6 s |
| Attendance trends | 1.5 s | 0.57 s |
| Month summary | 0.93 s | 0.56 s |
| Employees/devices/settings lists | 0.3 s | 0.002 s when cached (30 s, cleared on any edit) |
| First page load (JS) | 1.95 MB | ~0.8 MB; Excel library (0.93 MB) only on Export |
| Hover over attendance grid | re-rendered ~1,000 cells | only the touched cell |
| Agent cycle, no new punches | full log download (~60 s) | punch-count check, download skipped |

New endpoints: `GET /api/attendance/range?start&end`, `GET /api/dashboard?date&month`.
The web app falls back to the old endpoints if the API hasn't been restarted yet.
SQL functions were not needed: recompute is already 0.8 s/month after Phase 1.

## 10. Phase 3 — security (28 Nov 2026)
- API: every `/api` route needs a signed-in Supabase user (`machines/src/middleware/auth.js`).
  Tokens are verified locally against the project's ES256 public keys; `/health` stays public.
  Optional `ADMIN_EMAILS` allow-list. Missing, garbage and forged tokens → 401 (tested).
- Web: sign-in page, session token sent with every request, sign-out in the sidebar,
  cache cleared on sign-out, expired session → back to sign-in.
- Database: `machines/database/007_security_rls.sql` — RLS on every table, all old policies
  dropped, views security-invoker, anon/authenticated privileges revoked. Before it, the public
  anon key could read salary_structure, raw_punches, device_commands and attendance_rules.
- Git: root `.env` no longer tracked; `.gitignore` blocks every `.env`; `.env.example` templates.
- Still needed (by you): rotate Supabase keys, make the GitHub repo private / purge history,
  create admin users, turn off public sign-ups, run 007 in the SQL editor, restart the API.

## 11. Phase 4 — features (28 Nov 2026)

- **Company leave** (festival / closure only — no CL/SL system): Settings → Company leave. Date range, paid or unpaid, applies to everyone or chosen departments / devices / employees. Saving recalculates attendance for past days; the grid shows "Leave", payroll pays it (unless unpaid). Needs migration 008.
- **Date of joining**: days before an employee's DOJ are never marked absent (grid shows "–", payroll and register show NJ).
- **Overtime eligibility**: per employee (`overtime_eligible`) and per device ("Count overtime at this device"). Settings → Overtime sets the threshold (default 8 h), minimum (default 30 min, needs 008) and rate.
- **Edit everything on the payslip**: every number, plus extra lines (bonus / adjustment, needs 008), with a required reason, change history and "Reset to calculated". Edited slips are skipped by Compute payroll unless reset.
- **Printing**: A4 salary slip (single or all for a month) with the logo, amount in words and a DRAFT marker; A4 landscape attendance register. Use "Save as PDF" in the print dialog.
- **Monthly report export**: Attendance → Monthly report gives an Excel file with Register, In-out times and Department summary sheets. Codes and paid days come from the same rules as payroll.
- Verified: 38 unit tests pass; register for Nov builds in 1.2 s; payroll dry run total unchanged (₹4,17,282); edit modal, print slips, print register, Settings tabs checked in the browser.
- For local testing without a login: `VITE_AUTH_DISABLED=true` (dev server only) with an API started with `AUTH_REQUIRED=false`. Never set either in production.

## 12. Phase 5 — tests, CI and re-audit (28 Nov 2026)

- **Tests**: 52 unit tests (`cd machines && npm test`), no database needed. New: payslip edit rules, company leave scope, monthly register, 1,000-row paging, Sat+Sun weekly-off penalty, holiday over a stored absence.
- **CI**: `.github/workflows/ci.yml` runs on every push/PR: API + agent install (checks the node-zklib patch applies), API load check, unit tests, web lint + build.
- **Re-audit fixes**
  - Agent: device is locked while "Clear logs" reads, stores and wipes, so no punch is lost; day punches read in pages; tolerant connect on ESSL firmware; India time zone forced.
  - API: new employees get a salary structure (and payroll falls back to base salary); salary changes apply from the 1st of this month and earlier months keep the old salary; compute and finalise for a month run one at a time; adding/removing a holiday or changing weekly offs recalculates attendance; a holiday wins over a stored "Absent"; the absence streak steps over weekly offs (Sat+Sun); manual day edits are protected and never turned into half-days (late is flagged instead); "Reset" reports when nothing was recalculated; device PIN no longer returned; audit fields record the user's email; India time zone forced; caches never store a read that raced an edit.
  - Web: failed saves in the grid reload real data and say so; bulk mark recalculates every month touched; attendance edits refresh dashboard/reports; payslip editor can't save blank or negative numbers; print pages can't crash to a blank screen.
- **Your decision needed**: employees with attendance tracking off are paid as if absent every day; unpaid company leave currently also makes holidays/weekly offs inside it unpaid.
