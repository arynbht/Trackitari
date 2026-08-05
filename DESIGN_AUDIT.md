# InvoiceOS — Design Audit (Phase 0)
_Generated 2026-08-04. Read-only. No files changed._

---

## Executive summary

The token foundation is stronger than it looks from the outside: the CSS variable table in `globals.css`, the `tailwind.config.js` theme, and the `data-table` / `btn` / `badge` component classes are all coherent and production-ready. The rehabilitation job is **propagation and consolidation**, not rebuilding from scratch. The core problems are:

1. A half-completed migration — about half the codebase uses the new canonical tokens (`text-ink`, `bg-surface`, `border-border`) and half still uses the legacy `notion.*` aliases — producing a visually split personality.
2. No React primitive layer — buttons, inputs, badges, and tables are CSS classes applied ad hoc, often with the base class omitted, producing 8+ visible button variants and a per-page duplicated `inputCls` string.
3. Anime.js is 100% dead code — bundled but never called. Framer Motion is the real animation system and is working well.
4. Four specific pages are heavily diverged: **Team**, **TimeLog** (matrix sub-view), **PublicEstimate**, and **Reports** (chart colors).

---

## 1. Token system — current state

**What exists and works:**

- `client/src/styles/globals.css` — 601 lines. CSS variables defined in `:root` and `.dark`. All 10 color tokens, typography scale, component classes.
- `client/tailwind.config.js` — custom `colors`, `fontFamily`, `borderRadius`, `boxShadow` all wired to the CSS variables.
- Canonical token names: `text-ink`, `text-ink2`, `text-muted`, `bg-canvas`, `bg-surface`, `bg-surface2`, `border-border`, `border-divider`, `text-accent`, `bg-accent`.
- Legacy aliases: `notion.text → ink`, `notion.bg → surface`, `notion.sidebar → surface`, `notion.secondary → muted`, `notion.border → border`, `notion.accent → accent`. These exist so old pages don't break.

**What doesn't work:**

- **`.notion-card` is defined twice** (lines 290 and 391 of globals.css). The second definition (which wins) references `var(--radius-md)` — a CSS variable that does not exist anywhere in the file. The `border-radius` on notion-card cards is therefore `0` or inherited. Every page using `notion-card` has broken corners.
- **`.card-lift` is used in ClientDetail.jsx and Landing.jsx but is not defined** in globals.css or anywhere else. It produces no visual effect.
- **`.shadow-lift` is used in Toast.jsx and SlashMenu.jsx but is not defined.** Same result — silent no-op.
- **`.warm-gradient-bg` and `.grain-overlay`** in Landing.jsx — also undefined.
- **`page-title` class** is defined (`font-size: 1.5rem, Fraunces, 600`) but not used on any page. Dashboard applies inline `style={{ fontFamily: 'Fraunces', fontSize: '1.375rem', fontWeight: 600 }}` (different size). Team uses `text-3xl font-serif font-bold`. Three different "page title" approaches exist.

**Migration status by page:**

| Page | Token system used |
|------|------------------|
| Dashboard | ✅ New canonical (`text-ink`, `bg-surface`, `border-border`) |
| Modal.jsx | ✅ New canonical |
| Header.jsx | ✅ New canonical |
| Sidebar.jsx | ✅ New canonical |
| TimeLog.jsx (list) | ⚠️ Mixed — chart panel uses new; SortTh, matrix sub-view use notion.* |
| InvoiceTracker | ⚠️ Mixed — stat bar new; tables/forms notion.* |
| ClientManager | ❌ notion.* dominant (25 occurrences) |
| ClientDetail | ❌ notion.* dominant (61 occurrences) |
| Estimates | ❌ notion.* dominant (46 occurrences) |
| Reports | ❌ notion.* dominant + hardcoded hex charts |
| Team | ❌ notion.* + raw orange-* + custom modal |
| Settings | ⚠️ Mixed |
| DailyReports | ❌ notion.* (30 occurrences) |
| ViewerLinks | ❌ notion.* (43 occurrences) |

Total `notion.*` class occurrences: **721 across 29 files.** These are legitimate aliases — they will display correctly — but they must be replaced during Phase 3 to allow the legacy alias layer to eventually be removed.

---

## 2. Radius — competing values

Scale defined in tailwind.config: `sm: 3px`, `md: 5px`, `lg: 8px`, `xl: 10px`, `2xl: 12px`.

| Banned class | Hits | Location summary |
|---|---|---|
| `rounded-2xl` | 10 | Team modal, CommandPalette, Estimates table, PublicEstimate cards, ViewerRedeem, WeeklyMatrix |
| `rounded-xl` | 14 | ClientDetail project cards, ViewerRedeem CTA buttons, Team inner panels, WeeklyMatrix inputs |
| `rounded-full` | 22 | Toggle switches ✓, pulse dots ✓, progress bars ✓, **Team badges ✗, TimeLog approval badges ✗, InvoiceTracker status ✗** |

**Structural conflict:** `Modal.jsx` (the shared component) uses `rounded-lg` (8px). Team.jsx's custom inline modal uses `rounded-2xl` (12px). From a user's perspective: all dialogs should look the same; they don't.

**Action in Phase 1:** Standardize card/dialog/panel to `rounded-md` (5px) or `rounded-lg` (8px) — commit to one. Restrict `rounded-full` to avatars, status dots, and progress fills only.

---

## 3. Shadow — competing values

Custom tokens defined: `shadow-card` (subtle 1px), `shadow-menu` (4px/1px layered), `shadow-modal` (8px/2px layered).

| Used class | Hits | Should be |
|---|---|---|
| `shadow-xl` | 4 | `shadow-modal` |
| `shadow-2xl` | 4 | `shadow-modal` |
| `shadow-card` | 0 | (defined but unused outside globals.css) |
| `shadow-menu` | 1 (Dashboard tooltip only) | correct |
| `shadow-modal` | 1 (Modal.jsx only) | correct |

**Finding:** The semantic shadow tokens exist in tailwind.config.js and are correct. They simply aren't being used in the pages that predate them. Zero instances of `shadow-lg` or `shadow-md`.

---

## 4. Hardcoded hex colors

18 hardcoded hex values in JSX/JS files:

- **Charts — partially necessary:** Recharts `fill` attributes inside SVG can't consume CSS variables. But the *values* are wrong: `#6366f1` (indigo), `#e5e7eb` (gray), `#22c55e` (green), `#ef4444` (red) — all Tailwind defaults, none from the warm earthy palette.
- **Dashboard chart gradient:** `#A34305` — matches the accent token value, acceptable workaround until a CSS variable trick is applied.
- **Calendar event colors:** `#10b981`, `#2563eb` — Tailwind emerald/blue, off-palette.
- **ClientDetail color picker placeholder:** `#6366f1` — indigo default for project color, off-palette.
- **Reports COLORS array:** 7 colors, only 1 matches the design system (#A34305). The other 6 are all Tailwind raw values.

**Fix for charts:** Define a JS constant in a shared file (`client/src/utils/chartColors.js`) that maps to the same values as the CSS variables. This gives Recharts access to the palette without CSS variables in SVG attributes.

---

## 5. Component architecture — what exists vs. what's missing

### What exists in `components/`

```
components/
  invoice/InvoiceView.jsx        — invoice print/view renderer
  layout/Breadcrumb.jsx
  layout/Header.jsx              — search trigger, live timer, Create dropdown
  layout/Layout.jsx              — shell
  layout/Sidebar.jsx             — role-based nav
  ui/CommandPalette.jsx          — Cmd+K search
  ui/ErrorBoundary.jsx
  ui/InlineEdit.jsx              — click-to-edit field
  ui/Modal.jsx                   — shared dialog (used by most pages)
  ui/SlashMenu.jsx               — slash command dropdown
  ui/Toast.jsx                   — notification system
```

### What doesn't exist (must be built in Phase 1)

| Component | Current state |
|---|---|
| `Button` | CSS class `.btn` + `.btn-primary/secondary/ghost/danger` — no React component. Base class frequently omitted. 8+ visual variants in practice. |
| `Input` | CSS class `.input` — no React component. A local `inputCls` string constant is copy-pasted across **10+ files**, slightly differently in each. |
| `Badge/StatusBadge` | CSS classes `.badge`, `.badge-paid`, etc. — no React component. Some pages use it; Team uses `rounded-full` pills; TimeLog uses inline `rounded-full bg-amber-*`. |
| `Select` | No shared component. Inline `<select className="...input...">`  or ad hoc. |
| `Table` | No React component. Three distinct CSS patterns across the codebase (see §10 below). |
| `Tabs` | No shared component. Ad hoc `border-b border-border` + active tab class per page. |
| `EmptyState` | CSS class `.empty-state` defined in globals.css — no React component. |
| `PageHeader` | CSS class `.page-header` / `.page-title` / `.page-subtitle` — no React component. Three different page-header markup patterns in three pages. |
| `Toggle/Switch` | Ad hoc `rounded-full` toggle in ClientManager and Settings — not a shared component. |

---

## 6. Button variants — actual count

**Defined system (4 variants):** `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`.

**Observed in practice (8+ patterns):**

1. `className="btn btn-primary"` — correct compound
2. `className="btn-primary"` — omits base `btn` class (most common, ~30 instances) — missing `display: inline-flex`, `height: 32px`
3. `className="btn-ghost"` — omits base `btn` (~20 instances)
4. `className="btn btn-primary btn-sm"` — correct 3-class compound
5. `className="btn-primary text-xs py-2 px-4"` — overrides font and padding, non-standard height
6. `className="w-full btn-primary py-3 px-4 rounded-xl ..."` — ViewerRedeem: fully diverged, overrides height/radius/adds hover-scale transform
7. `className="px-2 py-1 text-xs bg-notion-accent text-white rounded hover:opacity-90"` — ClientDetail: bypasses `.btn` system entirely
8. Link as button: `<Link className="btn btn-primary">` — acceptable but inconsistent with button element usage

**Root cause:** Without a `<Button>` React component, there's no type system or linting preventing the compound class from being written as a single class. Phase 1 priority: `<Button variant="primary|secondary|ghost|destructive" size="sm|md|lg">` using `class-variance-authority`.

---

## 7. Table implementation — three patterns

| Pattern | CSS class | Pages using it |
|---|---|---|
| A. `data-table` | Defined with full thead/tbody/td/tfoot rules in globals.css | Dashboard (today), TimeLog (list view) |
| B. `notion-table` | Defined with only `width:100%; border-collapse: collapse` — all cell styling done inline per page | ClientManager, ClientDetail, InvoiceTracker, Reports |
| C. Raw `<table>` with inline Tailwind | None | WeeklyMatrix, Team, Estimates, InvoiceGenerator |

**TimeLog.jsx specific:** declares `data-table` on `<table>` but then the `SortTh` component overrides all `<th>` styles with inline Tailwind, and each `<td>` uses `py-2 px-3 border-b border-notion-border` inline. The `data-table` class provides the `row-actions` hover behavior but not the visual structure.

**No @tanstack/react-table.** Zero uses anywhere. Sorting is all ad hoc per-page useState + sort function.

---

## 8. Animation libraries

### Anime.js — dead code
- Installed: `animejs@4.5.0`
- Used in: `utils/useAnime.js` (internal utility — exports `useAnimeFadeIn`, `useAnimeStagger`, `animatePress`, `animateModalIn`, `animateCounter`)
- Imported in pages/components: **zero** — none of these utilities are used anywhere
- **Verdict: remove completely.** Save ~15KB bundle, eliminate dead code.

### Framer Motion — active, working, appropriate
- Installed: `framer-motion@12.42.0`
- Used in: 18 page files + 6 component files (24 total)
- What it does:
  - Page-level staggered entrance (`staggerContainer` + `fadeUp` variants on mount) — ClientDetail, Estimates, Team, Reports, Dashboard
  - Modal/overlay scale+fade via `AnimatePresence` — `Modal.jsx`, `CommandPalette.jsx`, Team's inline modal
  - Toast slide-in/out — `Toast.jsx`
  - Dropdown y-fade — Header, SlashMenu
  - Animated progress bar width — Dashboard `BudgetRow`
  - Tab content fade-up — Reports

- **Known dead import:** `Layout.jsx` imports `pageTransition` from `motion.js` but does not apply it anywhere. Route transitions are not animated.

**Verdict: keep Framer Motion, remove Anime.js.**

---

## 9. Navigation structure (Sidebar)

- Four role-based nav configs: admin (4 groups, 12 items), member (1 group, 4 items), viewer (1 group, 3 items)
- Admin groups: **Track** (Dashboard, Time Log, Daily Reports, Calendar), **Manage** (Clients & Projects, Expenses, Files), **Bill & Quote** (Invoices, Estimates), **Analyze & Team** (Reports, Team, Viewer Links)
- Active state: `background-color: surface2; font-weight: 600` — background tint + bold text. **No left-border stripe, no color change on icon, no colored dot.**
- Hover state: identical background to active state (surface2) — hover and active are visually the same except font-weight. This is confusing: you can't tell if you're hovering an item or if it's the active page.
- Section labels: 10px uppercase, letter-spacing 0.08em, muted — clean, correct hierarchy.
- Collapse behavior: icon-only at `md:w-11` — works.
- Mobile: translate-x drawer with backdrop — works.

**Issues:**
- Hover and active state are too similar — need differentiation (e.g. active gets accent-colored text or left border, hover stays at surface2 tint)
- Section labels disappear on collapse but `title` attribute gives tooltip for individual items — fine.

---

## 10. Dashboard (north star page)

Dashboard is the most polished, most fully migrated page. Serves as the visual target for all other pages.

**What it does right:**
- Primary KPIs as a single bordered rectangle subdivided by inner borders — not 3 individual cards. Correct "merged" treatment.
- Secondary KPIs with no surface — bare grid with typography doing the hierarchy work.
- `data-table` for the "Today" entries table.
- `metric-value`, `metric-label`, `metric-sub` semantic classes — correct.
- Chart uses `var(--color-accent)` for stroke (only `#A34305` appears in SVG gradient — acceptable workaround).
- Framer Motion on budget progress bars only — restrained.
- Zero `notion.*` class occurrences.

**What needs fixing (even here):**
- Budget bar colors are raw `bg-emerald-600`, `bg-amber-500`, `bg-red-600` — not design-system tokens. Should be semantic names.
- Chart gradient uses `#A34305` hardcoded — acceptable but should be abstracted.
- "Due Soon" section has no empty state if no upcoming invoices.

---

## 11. Orange / accent usage analysis

- **Semantic accent usage (correct):** 99 occurrences of `text-accent`, `bg-accent`, `border-accent`, `notion-accent` — primary actions, active states, key highlights. Appropriate.
- **Raw `orange-*` Tailwind (should be tokens):** 10 occurrences in 6 files — CommandPalette selected state, Expenses category badge, PublicEstimate signature, WeeklyMatrix weekend headers, ViewerRedeem decorative circles, Team avatar/role badge.
- **Raw `amber-*` Tailwind (semantic — mostly correct):** 18 occurrences — budget bar near-threshold, overdue invoice rows, pending approval badges, warning states. These are correct uses of a "caution" color but not connected to a named design token. Need a `warning` token in the system.

**Rough screen real-estate estimate:** Given that amber/orange warning states appear only on rows with specific status, and the accent color appears on primary buttons, active nav items, and important text — the actual orange/burnt presence on a typical screen is well within the 5% target. The issue is not frequency but the mix of token vs. raw-Tailwind usage.

---

## 12. Specific diverged pages (priority order for Phase 3)

| Page | Problem severity | Main issues |
|---|---|---|
| Team.jsx | 🔴 High | Custom modal (not Modal.jsx), rounded-2xl/shadow-2xl, raw orange-* avatar/badges, rounded-full pills, 42× notion.* |
| TimeLog.jsx (WeeklyMatrix) | 🔴 High | Entire sub-view in notion.* system, rounded-2xl/xl, raw orange-* weekend headers |
| Reports.jsx | 🔴 High | All charts off-palette (indigo, gray, raw green/red), 4× notion-table, notion.* dominant |
| ClientDetail.jsx | 🟡 Medium | notion-card with broken CSS var, card-lift undefined, 61× notion.* |
| Estimates.jsx | 🟡 Medium | 46× notion.*, rounded-2xl wrapper |
| PublicEstimate.jsx | 🟡 Medium | shadow-xl/2xl, orange-* signature colors, not connected to design system |
| ViewerLinks.jsx | 🟡 Medium | 43× notion.* |
| DailyReports.jsx | 🟢 Low | 30× notion.* — otherwise well-structured |

---

## 13. Specific bugs to fix (not design choices — actual bugs)

1. **`.notion-card` defined twice in globals.css** — second definition references `var(--radius-md)` which doesn't exist. `border-radius` on all notion-cards is broken.
2. **`.card-lift` undefined** — ClientDetail.jsx and Landing.jsx — silent no-op
3. **`.shadow-lift` undefined** — Toast.jsx and SlashMenu.jsx — silent no-op
4. **Base `.btn` class frequently omitted** — e.g. `className="btn-primary"` misses `display: inline-flex; height: 32px` — buttons are different heights depending on how the class is applied
5. **`.btn-ghost` used without `.btn`** in ~20 places — missing base styles
6. **`pageTransition` imported in Layout.jsx** but never applied — dead import
7. **Dark mode defaults to `true`** in ThemeContext — users who've never visited get dark mode without choosing

---

## 14. Dependencies — animation audit conclusion

**Remove:** `animejs@4.5.0` — zero live usages, ~15KB bundle savings. Also remove `utils/useAnime.js`.

**Keep:** `framer-motion@12.42.0` — actively used across 24 files, providing well-functioning animations.

**Add (Phase 1):** `class-variance-authority`, `tailwind-merge`, `clsx` for the Button/Badge/Input primitive layer. These are the only new dependencies needed before Phase 1 primitives can be built. The shadcn/ui Radix primitives (Dialog, Select, Tabs, etc.) should be evaluated in Phase 1 to replace the ad hoc modal/select implementations — but the existing `Modal.jsx` works well and may not need replacement.

---

## 15. What's already good (don't touch)

- CSS variable design tokens in `globals.css` — correct palette, correct dark mode
- `tailwind.config.js` — radius scale, shadow scale, color aliases all correct
- `data-table` CSS class — complete table styling system, just not propagated
- `.btn` system in globals.css — 4 variants, correct heights, correct
- `.badge` system — complete state coverage (paid/sent/draft/overdue/etc.)
- `Modal.jsx` — AnimatePresence, Escape key, focus management, semantic shadow token
- `Sidebar.jsx` — nav groups, collapse, mobile drawer — all correct
- `Header.jsx` — live timer, search trigger, Create dropdown — all correct
- `Toast.jsx` — animation, variants, useToast hook — correct
- Dashboard page — fully migrated north star

---

## Files changed this phase

None. This was a read-only audit.

---

_Next: Phase 1 — Foundation. Token consolidation + React primitive layer (`Button`, `Input`, `Badge`, `Table`, `Tabs`, `EmptyState`, `PageHeader`) using CVA. No page files. Remove Anime.js._
