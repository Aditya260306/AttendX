# Frontend Status

React 19 + Vite + Tailwind v4 + React Router + Recharts + Framer Motion + Axios. No component library (no shadcn/ui, Radix, MUI, etc.) — everything in `components/ui/` is hand-built. See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for the visual language and component inventory.

## Routing map (`web/src/App.jsx`)

| Route | Page component | Status |
|---|---|---|
| `/` | `pages/Dashboard.jsx` | ✅ Built |
| `/attendance` | `pages/Attendance.jsx` | ✅ Built |
| `/employees` | `pages/Employees.jsx` | ✅ Built |
| `/employees/:id` | `pages/EmployeeProfile.jsx` | ✅ Built |
| `/devices` | `pages/ComingSoon.jsx` (placeholder) | ⏳ **Next up** |
| `/payroll` | `pages/ComingSoon.jsx` (placeholder) | ⏳ Pending |
| `/reports` | `pages/ComingSoon.jsx` (placeholder) | ⏳ Pending |
| `/settings` | `pages/ComingSoon.jsx` (placeholder) | ⏳ Pending |

The pages are being built in this order at the user's direction, one at a time, with review between each. Don't jump ahead to Payroll/Reports/Settings without Devices first unless explicitly told to.

## Original 7-screen plan (agreed with user before build started)

1. **Dashboard** — stat cards + charts + activity feed. Done.
2. **Attendance** — employee × date grid (not a month calendar). Done.
3. **Employees** — directory + full profile page. Done.
4. **Devices** — grid/list, right-click sync/restart/edit/delete, command queue, bulk select. **Not started.**
5. **Payroll** — monthly dashboard, compute/finalize, bank export, **no separate salary-slip page** (user explicitly said no — show breakdown inline instead), report export. Not started.
6. **Settings** — attendance rules + company settings. **No holiday panel** (explicit exclusion). Not started.
7. **Reports** — trends/health/summary charts, export button on every report. Not started.

Cross-cutting requirements from the original brief, apply to every remaining page: right-click context menus, multi-select + bulk actions, filter/sort bars, CSV import/export where relevant, toast-free confirm dialogs (use `ConfirmDialog`, never `window.confirm`/`alert`).

## Page-by-page detail

### Dashboard (`pages/Dashboard.jsx`)
- 4 `StatCard`s (today's attendance, active employees, devices online, this month's payroll) — each click-through navigates to the relevant page
- Attendance trend line chart — **monthly** granularity (aggregated client-side from `vw_attendance_trends`, which is employee×month, not daily — there's no daily-trend endpoint, see BACKEND_REFERENCE.md)
- Device health list with right-click sync/restart menu (menu items call the relevant API but device *execution* is agent-side, not verified end-to-end since no physical device is connected)
- Headcount-by-department bar chart (computed client-side from the employees list, not a backend endpoint)
- Recent activity feed (`sync_history`)
- Top overtime list

### Attendance (`pages/Attendance.jsx` + `components/attendance/*`)
- Grid: employees as rows, dates as columns (not a month calendar — this was an explicit correction from the user early on)
- Data fetched via `Promise.allSettled` — one `getEmployeeAttendance` call per employee for the selected month (no bulk "all employees, date range" endpoint exists)
- Filters: department, search, status; sort: name / attendance% / most absences
- **Interaction model** (specific, was iterated on): **hover** a cell → `Tooltip` with status/time/hours (100ms debounce). **Click** a cell → opens `EditAttendanceModal` directly. **Right-click** → `Menu` with Mark present/half-day/absent (instant, calls `PUT /api/attendance/daily`), Edit details…, View raw punches (fetches and shows real punch times in a `Popover`)
- All three custom filter dropdowns use the `Dropdown` component, not native `<select>`

### Employees (`pages/Employees.jsx` + `components/employees/*`)
- Table with checkboxes, right-click menu (view profile / edit / activate–deactivate / delete), bulk toolbar (export selected / delete selected with `ConfirmDialog`)
- CSV import (`ImportEmployeesModal` — upload → client-side parse via `lib/csv.js` → preview → loops `POST /api/employees` per row, no bulk-create backend endpoint exists) and export (`toCSV`/`downloadCSV`, all or selected)
- Row click → `/employees/:id` profile page
- **Profile page** (`EmployeeProfile.jsx`) — 3 tabs with `layoutId`-animated underline:
  - **Overview** — contact/employment fields, base salary stat card
  - **Attendance** — live stats row (from the `stats` object `getEmployeeAttendance` already returns) + a dot-grid daily breakdown for the selected month, with prev/next month nav
  - **Salary** — editable structure form (`SalaryStructureTab.jsx`), live-computed totals (earnings/deductions/net) as you type, saves via `POST /:id/salary-structure` (creates new history row, per backend semantics)

### Devices, Payroll, Settings, Reports
Not built. `pages/ComingSoon.jsx` is a generic placeholder (`<ComingSoon title="X" />`) currently mounted at each of these routes.

## Known gaps / things a fresh session should notice before building further

- **Salary slip is intentionally not a page** (per explicit user instruction) — when building Payroll, show the breakdown as an inline expand/row-click, not a route.
- **`overtime_details` table is never written to** by `computePayroll` — if Payroll's UI wants a per-day overtime breakdown on a slip, that backend gap needs closing first (see DATABASE_SCHEMA.md).
- **Devices table has junk seed data** — reseed before building/demoing the Devices page (see DATABASE_SCHEMA.md).
- **Quick Add menu in the Topbar** (every page) has 4 stub items (Add employee, Add device, Manual punch, Compute payroll) with empty `onClick`. Only the Employees page currently has a *working* local "Add employee" button of its own. Wiring the global Quick Add menu to actually trigger these (probably via routing + query param, or a shared modal-open context) is unfinished — noted but deliberately deferred, not a bug.
- **Dark mode tokens exist and are correct** (see DESIGN_SYSTEM.md) but there is no toggle UI anywhere yet. Natural home for it is the Settings page.
- No auth/login screen exists — the Sidebar shows a static "Admin / admin@attendx.com" block, not wired to anything real.
