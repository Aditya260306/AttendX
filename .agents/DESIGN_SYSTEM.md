# Design System — "Quiet Studio"

Read this before writing or modifying any UI. The visual language is deliberate and was arrived at after an explicit pivot away from a generic "React dashboard" look — don't reintroduce genericness by improvising outside these rules.

## The brief that produced this system

The user's own words, verbatim, because they're the actual spec:

> "I don't want this to look like a react dashboard with lucid react icons. I don't want this to feel normal it should be properly configured with a design style which does not feel like a template job... I want that user should feel good while using it... it should be interactive and animations with all the buttons and cards to use react framer motion with beautiful animated designs and interactive UI with the blur and minimalism both integrated in it. Use white, black, sage and mauve colour in it."

And after seeing the result: **"this is the best lets keep this only."** This is now locked. Do not propose a different palette, different fonts, or a different motion language without being asked.

## The philosophy

**Restraint reads as premium.** Four colors, one accent used sparingly. Motion that responds to the user's touch rather than decorating on load. Typography carries the personality that icons would otherwise be asked to carry — icons stay thin, monochrome, and quiet.

Five working principles:
1. **Palette** — warm paper white, warm near-black ink, sage (positive/growth), mauve (attention/highlight). Nothing else. No 8-color rainbow categorical system, no bright saturated UI chrome.
2. **Typography as personality** — a quiet editorial serif for numbers and headlines, paired with a restrained sans for UI chrome.
3. **Glass + depth, not flat cards** — frosted, layered surfaces with soft blur and hairline borders, not solid boxes with drop shadows.
4. **Motion is physical, not decorative** — spring physics on every interactive element, not linear ease fades.
5. **Icons recede** — thin single-weight strokes, never sitting inside a colored badge circle. Used sparingly.

## Color tokens

Defined in `web/src/index.css` under `@theme`. Tailwind v4 auto-generates utility classes from any `--color-*` token (e.g. `--color-sage` → `bg-sage`, `text-sage`, `border-sage`).

### Light mode
| Token | Hex/value | Utility classes | Use |
|---|---|---|---|
| `--color-paper` | `#fbfaf7` | `bg-paper` | Page background |
| `--color-surface` | `rgba(255,255,255,0.72)` | `bg-surface` (via `.glass`) | Card backgrounds — always paired with backdrop-blur |
| `--color-surface-solid` | `#ffffff` | `bg-surface-solid` | Opaque surfaces where blur would be wrong (dropdown option rows' hover states, modal body) |
| `--color-ink` | `#17160f` | `text-ink`, `bg-ink` | Primary text, primary buttons |
| `--color-ink-secondary` | `#5c594e` | `text-ink-secondary` | Secondary text |
| `--color-ink-muted` | `#8b8779` | `text-ink-muted` | Labels, placeholders, muted icons |
| `--color-hairline` | `rgba(23,22,15,0.09)` | `border-hairline`, `bg-hairline` | Default borders, hover washes |
| `--color-hairline-strong` | `rgba(23,22,15,0.14)` | | Input borders, stronger dividers |
| `--color-sage` | `#4f8e4a` | `bg-sage`, `text-sage` | Positive/present/growth accent |
| `--color-sage-soft` | `#e4efe1` | `bg-sage-soft` | Sage tint background (badges, avatars) |
| `--color-mauve` | `#ad6690` | `bg-mauve`, `text-mauve` | Attention/highlight/late/overtime accent |
| `--color-mauve-soft` | `#f3e5ec` | `bg-mauve-soft` | Mauve tint background |

### Dark mode
Selected via `:root[data-theme="dark"]` — **not wired to a toggle yet** (tokens exist, no UI control built). Values:
`--color-paper: #17160f`, `--color-surface: rgba(37,35,28,0.65)`, `--color-ink: #f7f5f0`, `--color-sage: #63a85f`, `--color-mauve: #c374a0` (full list in `index.css`).

### Palette validation
The sage/mauve pair was run through the project's color-accessibility validator (the `dataviz` skill's `validate_palette.js`) against both the light paper surface and dark surface — passes lightness band, chroma floor, and CVD (colorblind) separation checks. Do not casually retint sage or mauve without re-running that validator; the specific hex values were tuned twice to clear the chroma floor.

### Semantic color mapping (used consistently across the app)
- **Present** → sage
- **Half-day / Late / Attention** → mauve
- **Absent / Critical** → ink (hollow ink-bordered circle, not a solid fill — reads as "empty/missing" rather than alarming)
- **No record / neutral** → dashed hairline border
- Charts follow the same mapping — see Attendance trend chart (present=sage, late=mauve, absent=ink) and Department bar chart (single sage hue, magnitude only, no per-bar rainbow).

## Typography

Loaded via Google Fonts `<link>` in `web/index.html`:
- **Serif** — Fraunces (variable, weights 400/500/600) — `font-serif` utility, token `--font-serif`. Used for: page titles in the Topbar, big numbers (StatCard values, hero figures, currency totals), employee names on profile pages, modal titles, "AttendX" wordmark.
- **Sans** — Instrument Sans (weights 400/500/600) — `font-sans` utility, token `--font-sans`, applied globally via `body`. Used for everything else: labels, body text, buttons, table content, nav.

Rule of thumb: **if it's a number the user should feel good about seeing, or a heading, it's serif. Everything functional/UI-chrome is sans.**

## Motion system

Defined in `web/src/lib/motion.js`. Three spring presets, no linear/ease-based transitions for interactive elements:

```js
springSnappy = { type: 'spring', stiffness: 500, damping: 30, mass: 0.5 }   // button press, menu open
springSoft   = { type: 'spring', stiffness: 260, damping: 28, mass: 0.6 }   // card hover, tab underline
springLazy   = { type: 'spring', stiffness: 160, damping: 22, mass: 0.8 }   // (reserved, not yet used)
```

Also: `fadeUp` (opacity+y entrance variant), `staggerContainer(stagger, delay)`, `listItem` (x-offset entrance for list rows) — used to stagger page content and list rows in on mount.

**Signature interactions** (reuse these patterns, don't invent new ones per page):
- **Card hover-tilt**: `<Card tilt>` tracks cursor position via `useMotionValue` and applies a subtle `rotateX`/`rotateY` (±4°) plus a sage radial glow that follows the cursor (`group`/`group-hover` — **not** `pointer-events-none` + own `:hover`, that combination silently never fires, see Project Log for the bug this caused).
- **Button press**: `whileHover={{ scale: 1.015 }}`, `whileTap={{ scale: 0.965 }}`, `springSnappy`.
- **Count-up numbers**: `<CountUp value={n} />` — spring-animates from 0 to the target value once the element scrolls into view (`useInView`, `once: true`). Used for stat card values.
- **Nav active-state**: a `layoutId`-shared element (`"nav-active-pill"` in Sidebar, `"profile-tab-underline"` in profile tabs) that Framer Motion automatically animates *between* positions when the active item changes — not a CSS transition.
- **Menu/Dropdown/Popover/Modal entrance**: `initial={{ opacity: 0, scale: 0.94, y: -4 }}` → `animate` → `exit`, wrapped in `AnimatePresence`, `springSnappy` for menus, `springSoft` for modals.
- **List stagger**: wrap the list in `variants={staggerContainer()}`, each row in `variants={listItem}`.

## Surfaces: the glass system

`.glass` utility class (in `index.css`):
```css
background: var(--color-surface);
backdrop-filter: blur(24px) saturate(160%);
```
Applied to: `Card`, `Menu`, `Dropdown` list, `Popover`, `Tooltip`. **Not** applied to: `Modal` body (uses `--color-surface-solid` — opaque, because it sits over a separately-blurred backdrop scrim already), table sticky headers/cells (opaque, for legibility during scroll).

Radii: `--radius-card: 22px` (cards, modals), `--radius-control: 12px` (buttons, inputs, table cells), `--radius-pill: 999px` (badges). Menus/popovers/tooltips use a one-off `16px`/`14px` (slightly tighter than cards) — not tokenized, just written inline as `rounded-[16px]` etc.

Borders are always hairline (`border-hairline` / `border-hairline-strong`), never a heavier stroke. Depth comes from blur + shadow, not from thick borders.

## Component inventory

All in `web/src/components/ui/` unless noted. **Check here before building a new one — most needs are already covered.**

| Component | Purpose | Notes |
|---|---|---|
| `Card`, `CardHeader` | Glass surface container | `hoverable` prop lifts on hover; `tilt` prop adds the cursor-tracking tilt + glow |
| `Button`, `IconButton` | Buttons | Variants: `primary` (ink bg), `secondary` (outline), `ghost`, `accent` (sage bg). Both `forwardRef` (needed for `Dropdown`/`Menu` trigger positioning) |
| `Badge` | Status pill | `status` prop: `good` (sage) / `attention` (mauve) / `critical` (ink) / `neutral` |
| `Modal` | Centered dialog | Backdrop blur scrim, spring entrance, portal-rendered |
| `ConfirmDialog` | Destructive-action confirm | Wraps `Modal`, use instead of `window.confirm()` |
| `Menu`, `useMenu()` | Right-click / dropdown action list | Portal-rendered, positioned at click point or trigger rect. `useMenu()` hook manages open state + position |
| `Dropdown` | Custom `<select>` replacement | Glass panel, sage checkmark on selected item. **Always use this instead of a native `<select>`** — see Project Log for why |
| `Popover` | Click-triggered info panel | Closes on outside-click/Escape. Used for e.g. "view raw punches" |
| `Tooltip` | Hover-triggered info panel | `pointer-events-none`, no outside-click listener (parent controls visibility directly), ~100ms show debounce recommended at the call site |
| `Field`, `Input`, `Textarea` | Form primitives | In `Input.jsx`. (Note: a `Select` used to live here — removed, use `Dropdown` instead) |
| `StatCard` | Big-number stat tile | Serif `CountUp` value, thin muted icon, optional `onClick` (adds tilt) |
| `CountUp` | Spring-animated number | Standalone, used inside `StatCard` |

Layout (`web/src/components/layout/`): `AppShell` (sidebar + content, `.ambient-bg` radial-gradient wash), `Sidebar` (nav with `layoutId` active pill), `Topbar` (page title, search, refresh, Quick Add menu — present on every page).

Charts (`web/src/components/charts/`): `AttendanceTrendChart` (line, sage/mauve/ink series), `DepartmentBarChart` (horizontal bar, single sage hue). Built on Recharts with fully custom tooltip/legend/styling — Recharts supplies layout math only, zero default Recharts visual styling is used.

## Patterns for new components

1. **New dropdown/menu-like UI** → look at `Dropdown.jsx` or `Menu.jsx` first. Both self-manage a portal + `mousedown` (not `click`) outside-listener + `Escape` handler. Position is computed from `getBoundingClientRect()` of a trigger ref, clamped to viewport.
2. **New status color** → map it to sage (good) / mauve (attention) / ink (critical/negative) / hairline (neutral). Do not introduce a 5th hue.
3. **New icon usage** → `lucide-react`, `strokeWidth={1.5}` or `1.75}`, sized 13–17px depending on context, always `text-ink-muted` unless it's conveying the sage/mauve semantic. Never put an icon inside a solid colored circle badge — that was the old (rejected) design language.
4. **New big number** → `font-serif`, wrap in `<CountUp>` if it should animate in.
5. **New list/table** → sticky header pattern from `AttendanceGrid.jsx` (table-based, `sticky top-0`/`sticky left-0`, opaque `bg-surface-solid` on sticky cells to prevent scroll-through bleed) if it needs to scroll internally; otherwise the simpler non-sticky table from `EmployeesTable.jsx`.
6. **React synthetic hover/enter-leave gotcha**: if you ever need to simulate or debug `onMouseEnter`/`onMouseLeave` via dispatched DOM events (e.g. in a test), React's synthetic system derives these from native `mouseover`/`mouseout` **with `relatedTarget` set** — a raw `mouseenter` dispatch without `relatedTarget` will silently not fire the handler. Not an app bug, just how React's event delegation works.
