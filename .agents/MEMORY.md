# AttendX — Documentation Index

**Read this file first.** It's the map. Each linked doc is self-contained — read the ones relevant to your task, skip the rest. Together they describe the entire system as it exists right now, without needing to open source files.

## What this project is

AttendX is an attendance & payroll management system for ESSL K30 Pro biometric devices. Three independently-runnable parts: a **device agent** (talks to physical biometric hardware), a **backend API** (Express + Supabase), and a **frontend** (React, currently mid-build). See [ARCHITECTURE.md](ARCHITECTURE.md) for how they fit together and how to run each one.

## Current state (as of this writing)

| Part | Status |
|---|---|
| Device agent (`agent/`) | Built, 11 bugs fixed. Not touched in the current frontend-build phase. |
| Backend API (`machines/`) | Complete. 40 endpoints, all tested and working against live Supabase. |
| Database (Supabase) | Schema deployed, 14 tables + 3 views. Seeded with realistic demo data. |
| Frontend (`web/`) | **In progress.** Design system finalized and locked. 4 of 7 pages built: Dashboard, Attendance, Employees (+ profile). Devices, Payroll, Settings, Reports still pending. |

## Documents

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — the three-part system, data flow, how to run each part, ports, env vars
- **[DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)** — the "Quiet Studio" UI/UX philosophy, exact colors/fonts/motion rules, component inventory. **Read this before building or touching any UI.**
- **[BACKEND_REFERENCE.md](BACKEND_REFERENCE.md)** — all 40 API endpoints with request/response shapes, the payroll calculation algorithm, known data-type gotchas
- **[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)** — all 14 tables, columns, constraints, what's seeded right now
- **[FRONTEND_STATUS.md](FRONTEND_STATUS.md)** — page-by-page build status, component inventory, routing map, what's done vs. what's next
- **[PROJECT_LOG.md](PROJECT_LOG.md)** — chronological record of major decisions and why they were made (read this to understand *why* things are the way they are, not just what they are)

## If you're starting a new session and need to act fast

1. Read this file (done).
2. Read [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) if you're touching UI at all — the visual language is deliberate and specific, don't improvise on top of it.
3. Read [FRONTEND_STATUS.md](FRONTEND_STATUS.md) to see what's built and what the user is likely to ask for next (the pages are being built in order: Dashboard → Attendance → Employees → **Devices (next)** → Payroll → Settings → Reports).
4. Skim [BACKEND_REFERENCE.md](BACKEND_REFERENCE.md) for the endpoints relevant to whatever page you're building.
5. Start both servers (see [ARCHITECTURE.md](ARCHITECTURE.md) → Running the system) and use the preview tools to verify visually before calling anything done.

## Known rough edges (don't be surprised by these)

- The `devices` table currently holds junk test data (names like "Updated Name", "T13681") left over from backend endpoint testing — not clean demo data like `employees`. Needs reseeding before the Devices page ships.
- Holiday management endpoints exist in the backend (`/api/settings/holidays`) but were **deliberately excluded from the UI** — the user asked for no holiday panel in the system. Don't build one.
- The `Menu`, `Dropdown`, `Popover`, `Tooltip`, and `Modal` components each manage their own portal + outside-click logic independently (no shared positioning library). See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for the pattern if adding a new one.
- Preview screenshots taken immediately after a client-side route navigation or viewport resize frequently fail/hang on the first attempt in this environment. A restart (`preview_stop` + `preview_start`) or a simple retry reliably fixes it — this is a tooling quirk, not an app bug. Always cross-check with `preview_eval` (check `location.pathname`, element counts) when in doubt.
