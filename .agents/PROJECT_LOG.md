# Project Log

Chronological record of what happened and why. Read this when you need to understand *why* something is the way it is, not just what it is — the other docs describe current state; this explains the decisions behind it.

## Phase 1 — Backend build

Built the full Express.js API from scratch against an existing Supabase schema (14 tables, designed up front with trigger-based calculated fields because Postgres 14+ rejects subqueries in `GENERATED ALWAYS AS` columns — this constraint shaped the schema's `payroll`/`salary_structure` design). 39 endpoints across 6 modules, plus the device agent (separately, `agent/` — 8 components, 11 bugs found and fixed during a code audit: `.single()` crashing on empty tables, SQL injection risk in a prune query, missing error handling, device status not updating on punch, a sync race condition, duplicate real-time listeners, and several data-validation gaps).

## Phase 2 — Backend testing found it wasn't actually 100%

First full endpoint test pass came back at 33% success. Root causes, found by actually reading error bodies instead of assuming the code was right:
1. **`enroll_number` type mismatch** — test data used strings like `"E001"`; the column is `INT`. Not a backend bug, a test-data bug, but it looked like a backend bug until inspected.
2. **`payroll_month` is `DATE`**, callers were passing `"2026-07"` (7 chars) instead of a full date — this broke 7+ endpoints across payroll and reports. Fixed with a `normalizeMonth()` helper, not by changing the column type.
3. **Supabase embedded-relation syntax** (`select('*, employees(name)')`) didn't resolve against this schema/PostgREST config — removed everywhere, replaced with a "query base table, then query related rows separately, merge in JS" pattern. This pattern is now the house style for anything needing joined data.
4. Missing `WHERE`-equivalent on a couple of `UPDATE` calls (`attendance_rules` update had no id filter since the table has no natural singleton key).

After these fixes: **39/39 endpoints passing**, verified with real seeded data, not mocks. This is genuinely done — don't re-litigate backend correctness without a specific new symptom.

## Phase 3 — Frontend, round 1: "Claude-inspired but colourful"

First frontend build used a validated 8-color categorical palette (blue/aqua/yellow/green/violet/red/magenta/orange) on warm cream/charcoal surfaces, Fraunces+Instrument Sans typography, glass cards. Dashboard was built and looked good — user confirmed *"this is the best lets keep this only"* for that specific iteration.

## Phase 4 — The design pivot (this is the version that's now locked)

User came back with a much more specific brief (quoted in full in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)): didn't want it to read as "a react dashboard with lucide react icons" or feel like a template. Wanted Framer Motion-driven interactivity on everything, blur + minimalism together, and a **specific 4-color palette**: white, black, sage, mauve.

This meant retiring the 8-color system entirely (it directly conflicted with "4 colors only"). New palette was hand-tuned and run through the project's color validator twice — first attempt failed the chroma floor (`#75876C`/`#9C6F84` read as too gray), second attempt (`#4F8E4A`/`#AD6690`) passed cleanly on both light and dark surfaces. Added: cursor-tracking card tilt, spring-physics buttons, count-up numbers, `layoutId`-animated nav indicators — the "physical motion" requirement.

Rebuilt the Dashboard under this new system. User confirmed: *"this is the best lets keep this only."* — **locked, do not redesign again without being asked.**

## Phase 5 — Page-by-page build, with corrections along the way

**Attendance page** — user's first description ("calendar view") was interpreted as a month-grid calendar; user corrected: they meant employees-as-rows, dates-as-columns (a matrix/timesheet, not a calendar). Built that way from the start once clarified — worth noting as a reminder to confirm ambiguous UI descriptions before building when they're this open to interpretation.

Backend gap found while building this: there was no way to *directly* set a day's attendance status — only `POST /punches/manual` (inserts a raw punch, doesn't touch `daily_attendance`) existed. Added `PUT /api/attendance/daily` (upsert by `enroll_number`+`work_date`) specifically to support the grid's edit/mark-status actions. Tested standalone via curl before wiring the UI to it.

Seed data got cleaned up here too — earlier backend-testing sessions had left junk employees (`Test`, `Test13681`, etc.) in the DB. Removed and reseeded with 5 realistic employees across 4 departments with a real week of varied attendance, specifically so the grid would have something meaningful to render.

**Then three specific UX corrections were requested and applied**, in order:
1. Native `<select>` dropdowns (department/status filters) didn't match the glass/serif theme → built a custom `Dropdown` component and replaced every native select in the app with it.
2. Click-to-preview was the wrong trigger — user wanted **hover** for the info preview, with click freed up for something else. Reworked so hover shows a `Tooltip`, click opens the edit modal directly, right-click still gives the full action menu.
3. Tooltips needed to match the design system properly — built a dedicated `Tooltip` primitive (as opposed to reusing `Popover`, which listens for outside-clicks and Escape — wrong model for a hover-triggered, mouse-follows element).

Bug caught during this pass: `Card`'s hover-glow div used `pointer-events-none` combined with its *own* `:hover` pseudo-class — that combination can never fire, since disabling pointer events also disables hover detection on that element. Fixed with the standard `group`/`group-hover` pattern (hover detected on the parent, applied to the child).

Also caught: simulating hover via `dispatchEvent(new MouseEvent('mouseenter'))` in browser automation silently does nothing — React's synthetic enter/leave system is derived from native `mouseover`/`mouseout` bubbling with `relatedTarget` inspected, not raw `mouseenter`/`mouseleave`. Needed `relatedTarget` set on the synthetic event for React to recognize it. Documented in DESIGN_SYSTEM.md so it doesn't cost time again.

**Employees page** — built directory + full profile (3 tabs) + CSV import/export + bulk actions in one pass, per the original cross-cutting requirements list. No corrections needed after — user reviewed and said to proceed to the next page (Devices).

## Phase 6 — Reliable Attendance Sync, Timezone Skew Fix & Missing-Punch Detector

1. **Timezone & Clock Drift Fixes**: Fixed `last_sync` timestamp evaluation in `sync-service.js`. Added a 2-minute safety overlap buffer (`sinceTimestampMs - 120,000ms`) to eliminate clock drift discrepancies between server and physical hardware.
2. **Protection of Manual Edits**: `computeDailyAttendance` now filters out records with `is_modified: true` before upserting, ensuring manual manager overrides in the UI are never overwritten by automated machine syncs.
3. **No Real-Time Punch Listener**: Kept real-time socket listeners disabled per user specification.
4. **Missing-Punch Prompt & Device Selection Modal**: Built `MissingPunchBanner.jsx` to automatically detect missing punch days (1–3+ days). Automatically excludes Sundays and official company holidays from the count. Triggers a device selector modal allowing users to choose specific devices or all devices before queuing a date range sync.
5. **Backend & Devices UI Bug Fixes**:
   - Fixed `monthStart is not defined` inside `computePayroll` in `payroll.controller.js`.
   - Fixed `load()` ReferenceError in `Devices.jsx` by replacing with `reload()`.
6. **Documentation**: Created `.agents/ATTENDANCE_SYNC.md` documenting architecture, offline device safeguards, and missing punch workflows.

## 2026-11-14 — Manual sync and attendance display diagnosis

- Read-only hardware comparison: Factory returned 4,952 punches. All 271 November punches, including all 15 punches for November 14, matched raw_punches. Historical differences remain: 41 in August, 1,180 in September, and 365 in October; no historical backfill was performed.
- Fixed November attendance reads and monthly summaries failing on nonexistent November 31. Month bounds now handle short months and leap years.
- Manual sync now returns command IDs, waits for completion/failure in the dialog, and reloads attendance on completion. Attendance reads report failures instead of silently displaying an empty grid.
- Recompute date enumeration now uses UTC calendar arithmetic so selecting an IST date does not recompute the previous date.
- Verified live November/February reads, monthly summary, existing Factory command status, frontend production build, month boundary checks, mocked queue/status tests, and recompute date test. Browser confirmed November grid displaying records. No attendance database or physical device data was changed during diagnosis; agent scheduler remains unchanged.

## Recurring lessons worth remembering

### 2026-11-14 — Device employee imports and device-specific missing lists

Added reviewed addition/restoration of device-only users. New employees use the selected primary device and salary 0; archived employees are restored without replacing existing profile or salary details. The server rechecks both device membership and company records before changes, rejects forged/stale selections, and reports partial failures. Missing now includes only employees assigned to the selected device, excluding other-device and unassigned records. Refined the modal to use shared theme controls, badges, typography, spring tab motion and selection/review actions.

Validation: ten focused tests pass, frontend build and undefined-reference checks pass, and live read-only Office/Factory comparisons show no wrong-device missing records. Browser verified the addition confirmation and returned without applying it. Screenshot: testing/employee-sync-review.jpg. No live employees were imported, restored or removed during verification.

### 2026-11-14 — Reliability refinement

Audited attendance and employee sync end to end. Fixed timer reset/overlap, atomic command claims, live slot resolution, device-read error propagation, durable sync checkpoints, real duplicate counts, local-date boundaries, computation error handling, invalid date validation, stale attendance UI responses, bulk deletion feedback and database-only regular employee removal. Added page error recovery. Preserved the existing design system.

Twenty isolated regression tests pass; build and syntax checks pass. Live API and browser checks verified November attendance and device-scoped lists (Factory 23, Office 10). Restarted the agent as background PID 33400; runtime logs are in agent/logs/runtime-refinement.*. No live employee mutations were used for testing. See testing/REFINEMENT_AUDIT_2026-11-14.md for detailed evidence and limits.

### 2026-11-14 — Employee sync by device

Replaced the Employees page's all-device sync with a live comparison for one chosen device. Added enrolled/missing/device-only lists, enrollment-number matching, primary-device labels, search, explicit selection, and a named confirmation before database-only removal. The server rechecks device membership, rejects incomplete/expired reviews, and retains attendance history. The legacy smart-sync endpoint no longer queues automatic device pushes/deletions.

Validated live read-only inventory on Factory (23 enrolled users) and Office (11), production frontend build, undefined-reference lint check, five focused comparison/removal tests with a mocked database, and browser review/selection/confirmation/back navigation. No live employee removals or device writes were executed.

- **Verify against the live backend, not assumptions** — nearly every "bug" found in this project was found by actually calling the endpoint and reading the error, not by reading the code and reasoning about it. Keep doing that.
- **Screenshot tooling in this environment is flaky on the first attempt after a client-side navigation or viewport resize.** A `preview_stop`/`preview_start` cycle or a simple retry fixes it reliably. Cross-check with `preview_eval` (DOM state, `location.pathname`) when a screenshot won't cooperate — don't conclude the app is broken just because a screenshot timed out.
- **`preview_resize` sometimes triggers a full reload back to `/`** — re-navigate after resizing, don't assume the route survived.
- When the user gives a very specific, quotable brief (like the design pivot brief), treat it as close to spec-grade — it's worth preserving verbatim in docs rather than paraphrasing, because paraphrasing loses the specific constraints ("four colors," "not a template job") that matter most.
