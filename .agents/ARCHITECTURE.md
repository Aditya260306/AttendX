# System Architecture

## The three parts

```
┌─────────────────────────────────────────────────────────────┐
│  FRONTEND (web/)                                              │
│  React + Vite, port 5173                                      │
│  Talks to Backend API over HTTP (axios)                       │
└───────────────────────────┬─────────────────────────────────┘
                             │ HTTP
┌───────────────────────────▼─────────────────────────────────┐
│  BACKEND API (machines/)                                      │
│  Express.js, port 1300                                        │
│  Talks to Supabase (service role key — full DB access)        │
└───────────────────────────┬─────────────────────────────────┘
                             │ HTTPS (Supabase client)
┌───────────────────────────▼─────────────────────────────────┐
│  DATABASE (Supabase PostgreSQL, hosted)                       │
│  14 tables + 3 views. See DATABASE_SCHEMA.md                  │
└───────────────────────────▲─────────────────────────────────┘
                             │ HTTPS (Supabase client)
┌───────────────────────────┴─────────────────────────────────┐
│  DEVICE AGENT (agent/)                                        │
│  Node.js service — NOT a server, runs standalone               │
│  Talks to physical ESSL K30 Pro devices via TCP/IP (zklib)    │
│  Writes attendance/user data directly into Supabase            │
└─────────────────────────────────────────────────────────────┘
```

The agent and the backend API **do not talk to each other directly**. Both talk to Supabase independently. The agent pushes device data (punches, users) into the DB; the backend API reads/writes the same DB to serve the frontend. This means the agent can be offline and the rest of the system still works off whatever data is already in Supabase.

## Folder map

```
Attandance/
├── agent/              Device manager — zklib TCP/IP client for ESSL K30 Pro
│   └── src/             index.js, zk-manager.js, sync-service.js,
│                         command-processor.js, device-registry.js,
│                         command-executor.js, config.js, logger.js
│
├── machines/            Backend API — Express.js
│   ├── database/
│   │   └── 001_schema_v2.sql   The full DB schema (source of truth)
│   ├── src/
│   │   ├── server.js            Express app entry point
│   │   ├── config/supabase.js   Supabase client (service role)
│   │   ├── controllers/         6 files, business logic
│   │   └── routes/              6 files + index.js, route registration
│   └── .env                     PORT, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, etc.
│
├── web/                 Frontend — React + Vite
│   ├── src/
│   │   ├── App.jsx               Router setup
│   │   ├── index.css             Design system tokens (Tailwind v4 @theme)
│   │   ├── main.jsx               Entry point
│   │   ├── lib/                   api.js, format.js, motion.js, csv.js, attendanceStatus.js
│   │   ├── components/
│   │   │   ├── ui/                Generic primitives (Card, Button, Modal, Dropdown, ...)
│   │   │   ├── layout/            AppShell, Sidebar, Topbar
│   │   │   ├── charts/            Recharts wrappers
│   │   │   ├── dashboard/         Dashboard-specific widgets
│   │   │   ├── attendance/        Attendance grid + related
│   │   │   └── employees/         Employee forms, table, profile tabs
│   │   └── pages/                  One file per route
│   └── .env                       VITE_API_URL=http://localhost:1300
│
└── .agents/              This documentation
```

## Running the system

**Backend** (needed for anything to work):
```bash
cd machines
npm install
npm run dev          # nodemon, watches for changes, port 1300
```
Health check: `curl http://localhost:1300/health`

**Frontend**:
```bash
cd web
npm install
npm run dev           # Vite dev server, port 5173
```
Or via the Claude Code preview tool: `preview_start` with config name `"web"` (defined in `.claude/launch.json`, already set up to run `npm run dev` in the `web/` directory).

**Agent** (only needed when testing against real physical devices — not required for frontend/backend work):
```bash
cd agent
npm install
node src/index.js
```

## Environment variables

`machines/.env`:
```
PORT=1300
SUPABASE_URL=<supabase project url>
SUPABASE_SERVICE_ROLE_KEY=<service role key — full DB access, backend only>
SUPABASE_ANON_KEY=<anon key>
FRONTEND_URL=http://localhost:5173      # CORS allowlist
AGENT_URL=http://localhost:3000
AGENT_API_KEY=<agent auth key>
```

`web/.env`:
```
VITE_API_URL=http://localhost:1300
```

Both `.env` files already exist and are populated with working Supabase credentials — this is a live, connected database, not a mock.

## Data flow examples

**A punch happens on a physical device** → Agent's real-time listener picks it up → writes to `raw_punches` (and updates `daily_attendance` status via its own sync logic) → Backend API serves this to frontend via `GET /api/attendance/daily` etc.

**An admin edits attendance in the UI** → Frontend calls `PUT /api/attendance/daily` (a backend-only concept — no agent/device involvement) → directly upserts `daily_attendance`. This is the manual override path; it does not touch `raw_punches`.

**Payroll is computed** → Frontend calls `POST /api/payroll/compute` → backend reads `daily_attendance` + `salary_structure` for the month → runs the 8-step calculation (see [BACKEND_REFERENCE.md](BACKEND_REFERENCE.md)) → writes `payroll` rows with `status: 'draft'`.

## Design decisions worth knowing

- **Why the frontend calls the backend API instead of Supabase directly**: keeps business logic (payroll math, validation, soft-deletes) server-side and out of client bundles. The frontend has zero Supabase credentials.
- **Why `enroll_number` (not employee UUID) is the join key for attendance data**: it mirrors how the physical devices identify users (device enrollment number), and `daily_attendance`/`raw_punches` are populated by the agent using that same number. `enroll_number` is `INT` in Postgres — always send it as a number from the frontend, not a string. This bit us once (see [PROJECT_LOG.md](PROJECT_LOG.md)).
