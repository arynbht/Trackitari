# UI Rehabilitation Progress

---

## Phase 0 — Audit ✅ COMPLETE (2026-08-04)

### What changed
No files modified. Read-only audit.

### Key decisions made
- **Remove Anime.js** (`animejs@4.5.0`) — confirmed dead code (zero live usages). Remove `utils/useAnime.js` too.
- **Keep Framer Motion** — actively used in 24 files for page entrances, modals, toasts, dropdowns, progress bars.
- **Token foundation is solid** — CSS variables and tailwind.config are correct. The migration problem is propagation, not design.
- **Phase 1 new deps:** `class-variance-authority`, `tailwind-merge`, `clsx` only. Evaluate Radix/shadcn primitives for Dialog/Select/Tabs in Phase 1 — existing Modal.jsx may suffice.

### What was found (summary — see DESIGN_AUDIT.md for full detail)
- 721 legacy `notion.*` class uses across 29 files (legacy aliases resolve correctly but block future cleanup)
- `notion-card` has a broken CSS variable (`var(--radius-md)` undefined) — border-radius is 0 on all cards
- `card-lift`, `shadow-lift`, `warm-gradient-bg`, `grain-overlay` — four undefined CSS classes silently failing
- Base `.btn` class omitted in ~50 instances; `btn-ghost` without `btn` in ~20 instances
- 8+ visually distinct button styles vs. 4 intended
- 3 incompatible table patterns (data-table, notion-table, raw inline) with no React component
- `inputCls` string copy-pasted across 10+ files with slight variations
- Team.jsx is the most diverged page (custom modal, rounded-2xl/shadow-2xl, raw orange-* colors)
- Reports.jsx charts are entirely off-palette (indigo, raw green/red — none from the warm system)
- Dashboard is the north star — fully migrated, use as reference for all other pages
- Dark mode defaults to `true` on first visit (ThemeContext.jsx)
- `pageTransition` imported in Layout.jsx but never applied — route transitions do not animate

### Files changed
None.

---

## Phase 1 — Foundation ✅ COMPLETE (2026-08-04)

### What changed

**Dependencies:**
- Installed: `class-variance-authority@0.7.1`, `tailwind-merge`, `clsx`, `@fontsource/fraunces`, `@fontsource/jost`, `@fontsource/jetbrains-mono`
- Removed: `animejs` (dead code — confirmed zero live usages)

**`globals.css`:**
- Removed duplicate `.notion-card` definition (broken `var(--radius-md)` reference — CSS var didn't exist)
- Added `.card-lift` (hover lift: shadow + translateY(-1px)) and `.shadow-lift` (static elevation, same values as `shadow-menu`)
- Added `box-shadow: inset 2px 0 0 var(--color-accent)` to `.nav-item.active` and `.sidebar-item.active` — now visually distinct from hover

**Font system:**
- Removed Google Fonts `<link>` from `index.html`
- Added `@fontsource` imports to `main.jsx` (Fraunces 400/600/700, Jost 300/400/500/600, JetBrains Mono 400/600) — no external request, included in build

**Fixes to existing files:**
- `ThemeContext.jsx` — default now respects `prefers-color-scheme` on first visit instead of forcing dark
- `Layout.jsx` — removed dead `motion` + `pageTransition` imports (not used in any JSX)
- `CommandPalette.jsx` — fixed `rounded-2xl → rounded-lg`, `shadow-2xl → shadow-modal`, `rounded-xl → rounded-md`, `rounded-lg → rounded-sm` (icon badge), `bg-orange-500/10 → bg-accent/10`, `bg-orange-500 → bg-accent`; migrated all `notion.*` classes to canonical tokens

**New utilities:**
- `utils/cn.js` — `clsx` + `twMerge` helper
- `utils/chartColors.js` — JS color constants mirroring CSS variables, for Recharts SVG fill attributes

**New primitives (`components/ui/`):**
- `Button.jsx` — CVA with 4 variants: `primary/secondary/ghost/destructive`. Exports `buttonVariants` for use on `<Link>`.
- `Input.jsx` — `Input`, `Textarea`, `Label` components
- `Select.jsx` — native select with `.input` styling
- `Badge.jsx` — CVA with 9 variants: `paid/sent/draft/overdue/pending/active/inactive/warning/accent`
- `Table.jsx` — `Table`, `Thead`, `Tbody`, `Tfoot`, `Tr`, `Th`, `Td`, `RowActions`
- `Tabs.jsx` — `TabBar`, `Tab` with accessible `role="tablist"` / `role="tab"` + `aria-selected`
- `EmptyState.jsx` — wrapper around `.empty-state` CSS class
- `PageHeader.jsx` — wrapper around `.page-header`/`.page-title`/`.page-subtitle`

**Deleted:**
- `utils/useAnime.js`

### Self-verify results
- Banned radius (`rounded-full/2xl/3xl/xl`) in `components/ui/`: **PASS**
- Banned shadows (`shadow-lg/xl/2xl/md`) in `components/ui/`: **PASS**
- Hardcoded hex in `components/ui/`: **PASS**
- Animejs references in `src/`: **PASS**
- Build: **✓ 4.02s — zero errors**

### Files changed (Phase 1)
`globals.css`, `index.html`, `main.jsx`, `ThemeContext.jsx`, `Layout.jsx`, `CommandPalette.jsx` (existing)
New: `utils/cn.js`, `utils/chartColors.js`, `components/ui/Button.jsx`, `Input.jsx`, `Select.jsx`, `Badge.jsx`, `Table.jsx`, `Tabs.jsx`, `EmptyState.jsx`, `PageHeader.jsx`
Deleted: `utils/useAnime.js`

---

## Phase 2 — Dashboard ✅ COMPLETE (2026-08-04)

### What changed

**Token additions (`globals.css` + `tailwind.config.js`):**
- Added semantic state tokens: `--color-success` (#15803d light / #22c55e dark), `--color-warning` (#a16207 / #f59e0b), `--color-danger` (#b91c1c / #ef4444)
- Added to Tailwind as `bg-success`, `bg-warning`, `bg-danger`, `text-success`, `text-warning`, `text-danger`

**Dashboard.jsx:**
- BudgetRow: replaced `bg-red-600/bg-amber-500/bg-emerald-600` → `bg-danger/bg-warning/bg-success`; text colors → `text-danger/warning/success`. Now responds to dark mode via CSS variables.
- Progress bar track: `rounded-full` → `rounded-sm` (status dots in timer are exempt — spec allows them)
- Chart gradient: `#A34305` hardcode → `CHART_ACCENT` constant imported from `utils/chartColors.js`
- Page heading: inline `style={{ fontFamily, fontSize, fontWeight }}` → `className="font-serif font-semibold text-ink leading-tight tracking-tight text-2xl"`
- Secondary KPI values: inline `style={{ fontSize: '1.1rem' }}` → `className="... text-lg"`
- Today's entries table: raw `<table className="data-table">` → `Table/Thead/Tbody/Tr/Th/Td` primitives
- Empty states: raw `.empty-state` divs → `EmptyState` component
- Right column order swapped: **Due Soon first** (urgent), Budget Health second (long-term health)
- `AlertTriangle` color: `text-red-500` → `text-danger`
- Loading skeleton: `rounded` → `rounded-sm` on skeleton blocks

### Self-verify results
- Banned radius in Dashboard.jsx: **PASS** (two `rounded-full` hits are timer status dots — exempt per spec)
- Banned shadows: **PASS**
- Hardcoded hex: **PASS**
- Raw `orange-*/amber-*/red-*/emerald-*` in JSX: **PASS**
- Build: **✓ 3.87s — zero errors**

### Files changed (Phase 2)
`globals.css`, `tailwind.config.js`, `pages/Dashboard.jsx`

---

## Phase 3 — Propagation ✅ COMPLETE (2026-08-05)

Page group order:
1. ✅ Time Log + Weekly Matrix — complete (2026-08-04)
2. ✅ Daily Reports + Calendar — complete (2026-08-04)
3. ✅ Clients & Projects + Expenses + Files — complete (2026-08-04)
4. ✅ Invoices (InvoiceTracker, InvoiceGenerator, InvoiceDetail) + Estimates — complete (2026-08-05)
5. ✅ Reports + Team & Permissions + Viewer Links + ViewerRedeem — complete (2026-08-05)
6. ✅ Settings — complete (2026-08-05)

---

### Phase 3 Group 1 — Time Log + Weekly Matrix ✅ COMPLETE (2026-08-04)

**What changed:**

`pages/TimeLog.jsx` — full rewrite (styling only, all business logic preserved):

- **EntryForm**: replaced `inputCls` local string with `Input`, `Label`, `Textarea`, `Select` primitives from `components/ui/`; `btn-primary`/`btn-ghost` without base `btn` → `btn btn-primary` / `btn btn-ghost`
- **BarChart**: `bg-emerald-500 dark:bg-emerald-600 group-hover:bg-emerald-400` → `bg-accent group-hover:bg-caramel` (warm palette, consistent with Dashboard charts)
- **WeeklyMatrixView**:
  - Nav bar: `bg-notion-sidebar border border-notion-border rounded-2xl` → `bg-surface border border-border rounded-lg`
  - All `notion.*` → canonical tokens (`bg-notion-bg → bg-canvas`, `border-notion-border → border-border`, `text-notion-text → text-ink`, `text-notion-secondary → text-muted`)
  - `rounded-2xl` → `rounded-lg`; `rounded-xl` inputs → `rounded-sm`
  - Weekend day header `text-orange-600 dark:text-orange-400 bg-orange-500/5` → `text-muted` (no color distinction — ledger aesthetic)
  - Cell input `focus:border-orange-500` → `focus:border-accent`
  - Bottom add-row bar `bg-notion-bg/40` → `bg-canvas/40`; `Select` primitives for client/project dropdowns
- **SortTh**: removed all inline `bg-notion-sidebar border-notion-border text-notion-secondary` — now a minimal `<th>` with only cursor/hover, letting `data-table thead th` rules from globals.css take over
- **Timer UI**: ad hoc `bg-red-50 dark:bg-red-900/20 text-red-600 border-red-200` → `bg-danger/5 text-danger border-danger/30 rounded-md`; timer status dot keeps `rounded-full` (exempt per spec)
- **Approve button**: `text-emerald-600 dark:text-emerald-400` → `text-success`
- **Chart panel**: `bg-notion-sidebar rounded-lg border-notion-border` toggle → `bg-surface2 rounded-sm border-border`; month `Select` → primitive; all `notion.*` → canonical
- **Table cells**: removed all inline `border-notion-border` from `<td>` elements — `data-table` CSS handles cell borders; `bg-notion-sidebar` tfoot → `bg-surface2`
- **Row actions**: `text-notion-secondary hover:text-notion-accent` → `text-muted hover:text-accent`; delete hover `hover:text-red-500` → `hover:text-danger`
- **Approval badges**: `rounded-full bg-amber-50 text-amber-600` / `rounded-full bg-red-50 text-red-600` → `<Badge variant="pending">` / `<Badge variant="overdue">`
- **Filters**: `Select` primitive with inline `w-auto` for auto-width filter dropdowns
- Removed unused imports (`motion`, `fadeUp`)

**Self-verify results:**
- `rounded-full` except status dot: **PASS** (one hit — timer status dot, exempt)
- `notion.*` classes: **PASS** (zero hits)
- Raw `orange-*/amber-*/emerald-*/red-*` color classes: **PASS** (zero hits)
- Hardcoded hex: **PASS** (zero hits)
- Banned shadows: **PASS** (zero hits)
- Bare `btn-primary/ghost` without base `btn`: **PASS** (zero hits)
- Build: **✓ 3.95s — zero errors**

---

### Phase 3 Group 4 — Invoices + Estimates ✅ COMPLETE (2026-08-05)

**Files changed:** `InvoiceTracker.jsx`, `InvoiceGenerator.jsx`, `InvoiceDetail.jsx`, `Estimates.jsx`

**What changed (all files):**
- Removed all `inputCls` local string helpers; replaced bare `<input>`/`<select>`/`<textarea>` with `Input`, `Select`, `Textarea`, `Label` primitives
- All `notion.*` token classes → canonical: `text-notion-secondary → text-muted`, `text-notion-text → text-ink`, `text-notion-accent → text-accent`, `border-notion-border → border-border`, `bg-notion-hover → bg-surface2`, `bg-notion-bg → bg-canvas`, `bg-notion-sidebar → bg-surface`
- `notion-table → data-table`; all inline `<td>` border/padding stripped
- `btn-primary`/`btn-ghost` without base `btn` → `btn btn-primary` / `btn btn-ghost`
- Status colors: `text-green-600 → text-success`, `text-amber-600 → text-warning`, `hover:text-red-500 → hover:text-danger`
- Estimates: deleted local `statusColor()` function; status `<span className="badge ...">` → `<Badge variant={...}>` with mapping Approved→paid, Sent→sent, Declined→overdue, Draft→draft
- Estimates: `rounded-2xl` on table wrapper → `rounded-lg` (banned radius fix)

**Build:** ✓ 4.05s — zero errors

---

### Phase 3 Group 5 — Reports + Team + ViewerLinks + ViewerRedeem ✅ COMPLETE (2026-08-05)

**Files changed:** `Reports.jsx`, `Team.jsx`, `ViewerLinks.jsx`, `ViewerRedeem.jsx`

**Reports.jsx:**
- Imported `CHART_ACCENT`, `CHART_MUTED`, `CHART_SUCCESS`, `CHART_DANGER` from `chartColors.js`
- Recharts bars: `#6366f1 → CHART_ACCENT`, `#e5e7eb → CHART_MUTED`, `#22c55e → CHART_SUCCESS`, `#ef4444 → CHART_DANGER`
- CartesianGrid stroke: `var(--notion-border) → var(--color-border)`
- Progress bar track/fill: `rounded-full bg-notion-border/bg-notion-accent → rounded-sm bg-border/bg-accent`
- All `notion-table → data-table`; `<td>` inline stripped; `col-muted` for secondary columns
- `text-emerald-600 → text-success`, `text-red-500 → text-danger`, `text-amber-600 → text-warning`
- Tab bar: `border-notion-border → border-border`

**Team.jsx:**
- `StatusBadge` replaced with `<Badge variant="active/inactive">`
- `RoleBadge`: admin `orange-* → accent/*`, accountant `emerald-* → success/*`
- `CopyButton`: `notion-* → surface2/muted/ink/success`
- Removed `inputCls`; form inputs → `<Input>`, selects → `<Select>`
- Error banner: `rounded-xl bg-red-50 → rounded-lg bg-danger/5 border-danger/30 text-danger`
- Bulk results: `rounded-2xl bg-notion-sidebar → rounded-lg bg-surface`
- Invite/reset modals: `rounded-2xl shadow-2xl → rounded-lg shadow-modal`; icon wrap `rounded-xl → rounded-md`; temp pw panel `bg-amber-500/10 rounded-xl → bg-warning/10 rounded-lg`; pw display `bg-notion-bg border-amber-500/30 rounded-lg → bg-canvas border-warning/30 rounded-md`
- Avatar: `rounded-xl bg-orange-500/10 text-orange-600 → rounded-lg bg-accent/10 text-accent` (banned `rounded-xl` fix)
- Team table: `rounded-2xl shadow-sm bg-notion-sidebar → rounded-lg shadow-card bg-surface`
- Row action buttons: `rounded-lg → rounded-md`; toggle `text-red-500/emerald-500 → text-danger/text-success`

**ViewerLinks.jsx:**
- `PasswordCell`: all `notion-*` and `amber-*` → canonical (`rounded-lg → rounded-sm`, `bg-notion-accent → bg-accent`, `border-amber-400/40 → border-warning/40`, etc.)
- Name/Project inputs → `<Input>`
- Search input: `rounded-lg border-notion-border → rounded-sm border-border`
- Table wrapper: `rounded-xl → rounded-lg` (banned radius fix)
- Restriction badges: `bg-emerald-500/10 text-emerald-600 → bg-success/10 text-success`; `bg-notion-hover → bg-surface2`; `bg-notion-accent/10 text-notion-accent → bg-accent/10 text-accent`
- Readonly link input, copy button, delete button: all → canonical tokens

**ViewerRedeem.jsx:**
- Removed `inputCls`; password `<input>` → `<Input>`
- Card: `rounded-2xl shadow-xl → rounded-lg shadow-modal` (both banned)
- Icon container: `rounded-2xl → rounded-lg`; submit button `rounded-xl → rounded-md`
- Info panel: `rounded-xl → rounded-md`; `bg-emerald-500 → bg-success` (status dots keep `rounded-full`)
- `bg-notion-bg → bg-canvas`; `text-notion-text → text-ink`; `text-notion-secondary → text-muted`; `text-notion-accent → text-accent`; `text-red-500 → text-danger`; decorative blob `bg-orange-500/10 → bg-accent/10`, `bg-emerald-500/10 → bg-success/10`

**Build:** ✓ 5.14s — zero errors

---

### Phase 3 Group 6 — Settings ✅ COMPLETE (2026-08-05)

**Files changed:** `Settings.jsx`

**What changed:**
- Removed `inputCls`; imported and applied `Input`, `Label`, `Textarea`, `Select` primitives throughout
- `SectionHeader`: `bg-notion-accent/10 text-notion-accent → bg-accent/10 text-accent`; `text-notion-text → text-ink`; `text-notion-secondary → text-muted`
- `PasswordField`: label `text-notion-secondary → text-muted`; input → `<Input>`; `btn-primary → btn btn-primary`
- All form labels `block text-xs text-notion-secondary mb-1` → `<Label htmlFor="...">`
- All `<input className={inputCls}>` → `<Input>`; `<textarea className={inputCls + ' resize-none'}>` → `<Textarea className="resize-none">`; `<select className={inputCls}>` → `<Select>`
- Appearance toggle: `bg-notion-accent → bg-accent`; `bg-notion-border → bg-border`; `text-notion-text → text-ink`; `text-notion-secondary → text-muted`
- Export/import buttons: `btn-ghost → btn btn-ghost`
- Integrations: labels `text-notion-secondary → text-muted`; test/export/save buttons `btn-ghost/btn-primary → btn btn-ghost/btn btn-primary`
- Import Link: `btn-ghost → btn btn-ghost`
- Loading: `text-notion-secondary → text-muted`; subtitle: `text-notion-secondary → text-muted`

**Build:** ✓ 3.95s — zero errors

---

## Phase 4 — QA 🔲 NOT STARTED

---

## Definition of done checklist

- [ ] `grep rounded-full` outside avatars/status badges/dots: zero
- [ ] `grep shadow-lg|shadow-xl|shadow-2xl` outside dialog/popover/dropdown/command-palette: zero
- [ ] `grep '#[0-9a-fA-F]'` outside token file and chartColors.js: zero (or justified exception list)
- [ ] Button variants in codebase: exactly 4 via CVA definition
- [ ] Every table uses shared Table primitive
- [ ] `git diff` touches only styling/markup/component files — zero changes in routes/services/schema
- [ ] Build passes
- [ ] Dashboard, Time Log, Clients reviewed in-browser light+dark desktop+mobile
