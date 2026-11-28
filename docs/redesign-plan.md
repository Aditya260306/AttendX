# AttendX redesign plan (Figma)

Goal: a new Figma file that redesigns the attendance & payroll dashboard using the
BSIPL Workspace design system (colours, Inter type scale, BSIPL duotone icons, components,
app-shell pattern). Design only. No code changes until the design is approved.

---

## 1. What the BSIPL system gives us

| Area | What exists | How we use it |
|---|---|---|
| Colour tokens | `bg/*` (app #F5F5F5, surface #FFF, selected #E5F4FF…), `text/*`, `brand/*` (primary #0D99FF), `border/*`, `status/*` (success/warning/danger/info fg+bg) | Every fill and stroke is bound to a variable, with no raw hex. Status colours map to Present / Half-day / Late / Absent. |
| Type | Inter: Display/Large 28, Display 20, Title 16/13/12, Body 11 (Regular/Medium/Strong), Caption 10, Overline | The same text styles are used everywhere. Numbers use tabular figures. |
| Icons | "BSIPL Icons — rounded duotone, 20px grid" (~70 icons: home, customers, calculator, payments, reports, settings, refresh, export, import, filter, sort, clock, building, lock…) | These replace lucide. One icon is missing for attendance: we use `recent`/`approvals` and add a fingerprint/device icon in the same style if needed. |
| Components | Buttons, inputs, dropdowns, checkbox/radio/toggle, tabs, banners, tags/badges, data table, empty state, command palette, dialogs, ribbon, document cards, status bar | Reused as instances. Anything new (attendance grid cell, stat tile) is built from the same tokens. |
| App shell | Title bar, File/Home tabs with a **ribbon** of grouped actions, left nav, centre workspace, right **"Needs attention"** panel, bottom **status bar** | AttendX adopts the same shell, so it feels like a sibling of PI Builder, BOQ Manager, etc. |

**Blocker:** the BSIPL file is **not published as a team library** (a library search returns
nothing). A new file can only link real component instances and variables if it is published.
- **Option A (recommended):** you publish it (Assets → Publish) and I enable it in the new file.
- **Option B:** I recreate the variables, text styles, icons and needed components locally
  inside the new file. This works, but they won't stay in sync with BSIPL updates.

---

## 2. Design principles for this redesign

1. **One shell, one place for actions.** Page actions live in the ribbon, grouped
   (e.g. *Sync · Export · Add*), not as rows of buttons above every table.
2. **One primary action per page** (blue): Attendance → *Sync*, Employees → *Add employee*,
   Payroll → *Compute payroll*, Devices → *Add device*.
3. **Problems come to you.** The right "Needs attention" panel replaces the missing-punch
   banner, the offline-device badges and the draft-payroll reminders.
4. **Fewer controls.** Search plus at most 2 filters per page are visible; the rest sit behind a
   *Filter* button. Sort happens by clicking column headers, not with a separate dropdown.
5. **Status bar shows the truth:** last sync time, devices online (2/2), and whether payroll
   is draft or finalised for the month.
6. **Dense but readable.** Body 11 / Title 13 like BSIPL, 32px table rows, and amounts in
   ₹ en-IN format, right-aligned.
7. Nothing decorative: no tilt, glow or count-up (this matches the cleanup already done).

### Direction: Figma look, Office workflow
- **Figma look:** flat white surfaces on a light grey canvas, hairline borders, one blue accent,
  compact Inter text, no shadows except on dialogs and menus.
- **Office workflow:** a ribbon of grouped commands (*File / Home / View*), File opens a
  Backstage-style page (export, print, settings), contextual tabs appear on selection
  (e.g. select employees → an *Employees* tab with Edit / Deactivate), a status bar,
  and keyboard shortcuts.

### Header (title bar) contains only
| Left | Centre | Right |
|---|---|---|
| BSIPL mark + "Attendance" | Search employees (Ctrl K), only once it actually works | Sync status pill ("Synced 10:42" / "Device offline") |

Removed versus the BSIPL Dashboard header: AI Assistant, notifications bell, theme toggle and
avatar. There is no login, AI or notification feature behind them. Alerts live in the
"Needs attention" panel instead.

### Footer (status bar) contains only
| Left | Right |
|---|---|
| "Ready" / "Syncing…" · record count of the current view (e.g. "34 employees") | Devices online "2/2" · current month payroll "Draft" / "Finalised" |

---

## 3. Screens to design (desktop 1440 × 900, light)

| # | Screen | Key content |
|---|---|---|
| 0 | App shell | Title bar · ribbon (tabs: Home / View) · left nav · attention panel · status bar |
| 1 | **Home** | Greeting + date · 4 tiles (Present today, Late, Devices online, Payroll this month) · today's punch list · attendance trend (30 days) · attention panel |
| 2 | **Attendance – month grid** | Employee × day grid with status cells, legend, month switcher, per-row totals |
| 2a | Day detail (side drawer) | Punches for that day, status, edit / add punch / discard overtime |
| 2b | Sync dialog | ONE flow: choose devices + date range → progress → result (replaces 3 modes + banner) |
| 3 | **Employees – list** | Table, search, department filter, *Add* / *Import* in ribbon |
| 3a | Employee profile | Header + tabs: Overview · Attendance (month calendar) · Salary structure |
| 3b | Add / edit employee dialog | The same form, grouped into sections |
| 4 | **Devices** | Device table/cards with health, last seen, IP, shift time; actions: sync, restart, edit |
| 4a | Add / edit device dialog | Including the per-device shift start/end |
| 5 | **Payroll – month** | Summary tiles · payroll table · row expands into salary slip · Compute / Finalize / Export bank file |
| 5a | Salary slip (print view) | Uses the BSIPL Print Preview pattern |
| 6 | **Reports** | *Only if kept (see decision 2).* |
| 7 | **Settings** | General (company, late arrival, weekends) · Holidays |
| 8 | States | Empty, loading (skeleton), error banner, toasts, confirm dialogs |

---

## 4. Figma file structure

```
AttendX — Redesign
├─ Cover
├─ Foundations      (variables + text styles, or linked from the BSIPL library)
├─ Components       (local additions only: attendance cell, stat tile, punch row, slip)
├─ Screens          (one section per screen, in the order above)
├─ Flows            (Sync flow, Compute → Finalise payroll, Add employee)
└─ Prototype        (click-through between the main screens)
```

---

## 5. Build order & checkpoints (screenshot shared after each)

1. Create the file and set up the foundations (link the library, or rebuild locally) → **checkpoint**
2. Build the app shell + Home screen → **checkpoint: approve the look before continuing**
3. Attendance grid + day drawer + sync dialog
4. Employees list + profile + form
5. Devices
6. Payroll + salary slip
7. Settings, (Reports), and the states page
8. Prototype links + final review against BSIPL (token usage, spacing, icon consistency)

---

## 6. Decisions needed before building

| # | Decision | Default if you don't say |
|---|---|---|
| 1 | Publish the BSIPL file as a library? | You publish it (Option A) |
| 2 | Group C: keep Reports? Keep the employee card-grid view? Keep backup-file upload? | Drop Reports (Home covers it), drop the grid view, keep backup upload under Devices |
| 3 | Dark mode screens too? | Light only for now; dark later using the BSIPL dark tokens |
| 4 | Ribbon shell (like other BSIPL apps) or a simpler sidebar-only layout? | Ribbon shell, for consistency with BSIPL |

---

## 7. Variants built for review (Figma file "BSIPL Attendance — Redesign")

| Page | Variant | Idea |
|---|---|---|
| Home | A — Office start | KPI tiles + today's table + right "Needs attention" panel (closest to BSIPL Dashboard) |
| Home | B — Live board | Today's split bar + live punch feed + "Not in yet" + devices; no side panel |
| Home | C — Month close | 4-step month-close workflow + attendance-by-day calendar + exceptions list |
| Attendance | A — Month grid | Excel-like P/L/H/A grid for the whole month, totals per row, click a cell for a punch popover |
| Attendance | B — Week timesheet | In/out times per day for a week, contextual **Selection** ribbon tab |
| Attendance | C — Split view | Employee list on the left, selected employee's month calendar + day punches on the right |
| Payroll | A — Table + slip | Payroll table, row expands into the slip breakdown |
| Payroll | B — Reading pane | List on the left, printable salary slip preview on the right (Outlook-style) |

## 8. Total screen count (after variants are chosen, light theme)

| Type | Screens | Count |
|---|---|---|
| Main pages | Home · Attendance month · Attendance week · Employees list · Employee profile (Overview, Attendance, Salary) · Devices · Payroll · Settings (General, Holidays) · File backstage | **12** |
| Dialogs & panels | Day detail · Edit punches · Sync (setup, progress/result) · Add/Edit employee · Import employees · Add/Edit device · Backup upload (preview, result) · Compute confirm · Finalise confirm · Edit payroll row · Salary slip print preview · Bank file export | **15** |
| States | Empty states · Loading · Error/offline · Toasts & confirmations · Search results (Ctrl K) | **5** |
| **Total** | | **32** |

Dark mode later would add the 12 main pages again (≈ 44 total).

## 9. Decisions (28 Nov 2026)

- Chosen: **Home A**, **Attendance A**, **Payroll B**, collected on the Figma page "Screens — selected".
- Pay slip shows **earnings only**: basic salary for paid days + overtime. **No PF, no professional tax, no deductions section.**
- Logo: a `Logo` component (Small for the title bar, Large for the pay slip). It is currently a placeholder "B" mark and will be replaced with the real BSIPL logo file.

## 10. Porting to code (started 28 Nov 2026)

The web app now runs in the BSIPL shell and doubles as a Windows desktop app.

| Done | What |
|---|---|
| ✅ | Tokens: BSIPL colours, Inter (bundled, works offline), type scale — `web/src/index.css`. Old token names point at the new values, so unported pages already use the new colours. |
| ✅ | Icons: all 84 BSIPL duotone icons exported from Figma → `web/src/assets/icons`, used through `<Icon name="…" />`. |
| ✅ | Shell: title bar (logo, Ctrl K search, sync pill), ribbon (File · Home · View; double-click a tab or Ctrl+F1 to collapse), navigation pane, status bar — `web/src/components/layout`. Pages describe their ribbon with `usePageChrome()`. |
| ✅ | Home (variant A) — `web/src/pages/Dashboard.jsx`. |
| ✅ | Desktop app — `desktop/` (Electron). `npm run dev` (against Vite), `npm start` (built app), `npm run dist` (Windows installer in `desktop/release`). |
| ✅ | Attendance (A, month grid) + week view — `web/src/pages/Attendance.jsx`, `components/attendance/MonthGrid.jsx`, day codes in `lib/attendanceCodes.js`. Click a day for the punch popover; Ctrl/Shift-click to select several; right-click for actions; keys: arrows move, Space opens the popover, Enter edits, P / H / A mark the selected days, Esc clears. |
| ✅ | Shared controls restyled to BSIPL (buttons, inputs, dropdowns, menus, popovers, dialogs), so every dialog already matches. |
| ✅ | Motion: spring presets in `lib/motion.js`, CSS springs in `index.css` (press, lift, pop, rise). Sliding tab / nav / list indicators, panels and popovers spring in, pages rise in, numbers pop when they change. Follows Windows "reduce motion". |
| ✅ | Payroll (B, reading pane) — list + the real A4 slip (`components/payroll/SalarySlip.jsx`, shared with printing). Finalise / unlock one slip (`POST /api/payroll/:id/finalize`), Excel export, arrow keys move through slips; narrow windows switch between list and slip. |
| ✅ | Employees list — sortable columns, row menu, ribbon (New · Selection · Devices · View). Push to / remove from device via `POST /api/employees/device-push` (the agent carries it out). Lists and profiles show the current salary from the salary history. |
| ✅ | Employee profile — Overview (details, month numbers, recent punches), Attendance (month calendar + day panel with actions), Salary (salary form, history, every slip with view / print). |
| ✅ | Devices — list + detail (users on device vs. assigned employees, punches today, last sync, shift, sync activity incl. queued commands). Ribbon: add / edit / deactivate / remove, sync now, set device time, restart, compare users, upload backup, download log. |
| ✅ | Settings — General (company, late arrival = default shift start + grace, weekly offs, overtime, automatic sync), Holidays (add / edit / remove, year switch, CSV import), Company leave. Save / Discard in the ribbon and a sticky unsaved-changes bar. |
| ✅ | File backstage (`/file/:section`) — Info, Export (register, bank file, slips, employee list, raw punch log for a date range, overtime), Print, Backup & restore, About with keyboard shortcuts. The File tab opens it; ribbon and navigation hide like Office. |
| ✅ | Sign-in screen, device-offline banner on Home (Retry now), one "server unreachable" notice, older dialogs moved onto the BSIPL type scale. |
| ✅ | Reports page removed (decision 28 Nov 2026) — Home, Attendance and File → Export cover it. Charts library (recharts) uninstalled. All planned screens are ported. |

**Responsive rules:** below 1280 px the "Needs attention" panel becomes a button; below 1024 px the navigation becomes an icon rail; tables drop less important columns by available width (container queries); the ribbon scrolls sideways and hides group names on narrow windows. Minimum desktop window 800 × 560.

**Desktop build:** set `VITE_API_URL` (the office server running the API, e.g. `http://192.168.1.10:1300`) plus the Supabase URL/key in `web/.env.production` before `npm run dist`. The API allows the desktop app's origin (`app://attendx`) automatically.
