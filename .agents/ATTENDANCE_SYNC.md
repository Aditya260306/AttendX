# Attendance Syncing & Missing-Punch Workflow Architecture

This document describes the manual attendance sync system, deduplication rules, offline machine safeguards, and missing-punch detection logic.

---

## 1. Overview & Key Rules

- **No Real-Time Punch Listener:** The system operates strictly via manual sync requests (web dashboard) and background catch-up crons. Real-time TCP socket listeners (`safeStartRealTimeListeners`) remain turned off.
- **Timezone & Clock Drift Safety:**
  - `last_sync` in the `devices` table stores local machine ISO strings (`YYYY-MM-DD HH:mm:ss`).
  - Incremental sync applies a **2-minute safety overlap buffer** (`sinceTimestampMs - 120,000ms`) to protect against clock drift between biometric hardware and the server.
- **Punch Deduplication:**
  - `raw_punches` utilizes unique constraints on `(enroll_number, punch_time, device_id)`.
  - Incremental & manual sync calls use `upsert(..., { ignoreDuplicates: true })`. Exact matching punches already in DB are safely ignored.
  - New punches (such as an OUT punch scanned later in the day) are inserted cleanly and update the employee's daily attendance total hours.
- **Protection of Manual Edits:**
  - In `computeDailyAttendance`, any row in `daily_attendance` marked with `is_modified: true` (manually edited by a manager in the UI) is **never overwritten** by automated or device sync computations.

---

## 2. Missing-Punch Detector (1–3 Days Alert)

When a user opens the web application:
1. `MissingPunchBanner.jsx` queries the most recent punch timestamp in `raw_punches` and official company holidays from `holidays` table.
2. It calculates the number of un-synced working days between the last punch date and today.
3. **Exclusions:**
   - **Sundays** (`getDay() === 0`) are automatically excluded.
   - **Official Company Holidays** (listed in `holidays` table) are automatically excluded.
4. **Interactive Prompt & Device Selection:**
   - If missing working days count is $\ge 1$, a banner alerts the user: *"Attendance punches for the last N working day(s) are not synced."*
   - Clicking **"Sync N missing day(s)"** opens a **Device Selection Modal**.
   - Displays all registered active biometric devices with IP address and connection status (`Online` vs `Offline`).
   - The user selects which devices to query, and triggers a date-range sync for the missing range.

---

## 3. Offline Machine Handling

When a biometric device (e.g. ESSL K30 Pro) is unreachable or powered off:
1. `zkManager.connect()` retries the TCP connection 3 times with exponential backoff (0s, 2s, 4s).
2. If connection fails:
   - The system **does not crash or freeze**.
   - Online devices continue syncing cleanly (**non-blocking multi-device sync**).
   - Unreachable devices are marked as `status: 'disconnected'` in `devices` table and logged in `sync_history`.
   - The UI shows an `Offline / Unreachable` badge alongside the device IP.
3. **Internal Memory Catch-Up:**
   - Biometric devices retain up to 100,000 records in internal flash memory while offline.
   - Once the machine network or power is restored, clicking **Sync** pulls all accumulated records with zero data loss.

---

## 4. Backend & API Endpoints

- `POST /api/attendance/sync`: Queues manual range sync for specified `deviceIds` or all active devices.
- `POST /api/payroll/compute`: Computes monthly payroll using `daily_attendance` and `salary_structure` (`monthStart` defined as `YYYY-MM-01`).
- `GET /api/devices`: Returns device list and status.

## 5. Employee device review (2026-11-14)

- Employees → **Sync by device** requires exactly one active device. **Read device** fetches its live user list over LAN through the backend and compares enrollment numbers with current company employees.
- Tabs show **On device**, **Add to database**, and **Missing on device**. Missing includes only current company employees whose primary device is the selected device. Office employees and unassigned employees are excluded from Factory's missing list. Users physically enrolled on the selected machine remain visible in On device even when assigned elsewhere, with an explicit assignment label.
- `POST /api/employees/sync` now requires `{ deviceId }` and returns a read-only comparison and a 15-minute review ID. It no longer queues the previous all-device smart sync, which could push or delete users.
- `POST /api/employees/device-review/:reviewId/remove` accepts `{ employeeIds }` from that review. The UI shows selected names and asks the user to confirm. The server re-reads the machine and rejects records now enrolled, invalid device lists, expired reviews, and IDs outside the missing list.
- `POST /api/employees/device-review/:reviewId/add` accepts `{ enrollNumbers }` for device-only users in the review. After named confirmation, the server re-reads the selected machine and the full employee registry. It creates only selected new employees, assigned to that device, with salary 0 pending profile completion. Archived employee records are restored in place, preserving salary and profile history. Existing current employees on any device cannot be imported as duplicates. Per-record failures are reported accurately; a successful change refreshes the comparison.
- Removal soft-deletes only selected company employee records (`is_deleted=true`, `is_active=false`); it retains attendance history and sends no physical device commands. The general employee CRUD delete endpoint is also database-only after the reliability refinement; the review endpoint additionally validates selected-device membership.
- Inventory reads are serialized; partial device lists fail rather than producing misleading missing-employee results. No default selection or automatic removals.
- The UI reuses the shared Modal, Button, Badge and Dropdown components, serif headings, sage/mauve palette and spring-animated tab underline. Changing devices or tabs clears the current selection.
