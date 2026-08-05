# InvoiceOS — Performance Audit (Phase 0)

**Date:** 2026-08-05  
**Method:** Static code analysis + Turso round-trip counting  
**Status:** Phase 0 complete — no fixes applied

---

## 0. Infrastructure check

### Timing middleware
✅ Already present — `server/index.js:31-37` logs `METHOD /path STATUS Xms` on every
response. No addition needed.

### Indexes that exist today

| Index name | Table | Columns |
|---|---|---|
| (PK) | most tables | `id` |
| `idx_daily_reports_account_user_date` | `daily_reports` | `(account_id, user_id, date)` — UNIQUE |
| `idx_invoices_account_number` | `invoices` | `(account_id, invoice_number)` — UNIQUE |
| `idx_invoices_share_token` | `invoices` | `share_token` — UNIQUE |
| (PK composite) | `settings` | `(account_id, key)` |
| (PK composite) | `integrations` | `(account_id, key)` |

**No index exists on `account_id` alone for:** `time_entries`, `clients`, `projects`,
`expenses`, `tasks`, `invoice_items`, `invoice_payments`, `estimates`,
`estimate_items`, `meetings`, `activity_log`, `import_batches`.

**No index exists on FK columns:** `time_entries.client_id`, `time_entries.user_id`,
`time_entries.project_id`, `invoices.client_id`, `expenses.client_id`, etc. SQLite does
not auto-index foreign keys.

---

## 1. Dashboard

### Frontend request pattern
`Dashboard.jsx:100-106` wraps two requests in `Promise.all`, so they fire in parallel:

```
→ GET /api/dashboard     (fires immediately)
→ GET /api/settings      (fires immediately, in parallel)
```

Both requests start at the same time. Page is blocked until the slower of the two
resolves — which is always `/api/dashboard`.

### Server-side round-trip count — admin role

`server/routes/dashboard.js` executes these calls **sequentially** in a single
request handler. Every line below is one Turso network round-trip:

| # | Query | Table touched |
|---|---|---|
| 1 | `UPDATE invoices SET status = 'Overdue' …` | invoices |
| 2 | `SELECT SUM(hours)` — week hours | time_entries |
| 3 | `SELECT SUM(amount)` — month earned | time_entries |
| 4 | `SELECT SUM(amount)` — unbilled time | time_entries |
| 5 | `SELECT SUM(amount), COUNT(*)` — unbilled expenses | expenses |
| 6 | `SELECT COUNT(*), SUM(balance)` — unpaid invoices | invoices |
| 7 | `SELECT COUNT(*)` — active clients | clients |
| 8 | `SELECT COUNT(*)` — active projects | projects |
| 9 | `SELECT te.*, c.name` — today's entries + JOIN | time_entries + clients |
| 10 | `SELECT i.*, c.name` — upcoming invoices + JOIN | invoices + clients |
| 11 | `SELECT p.*, SUM(te.hours)` — project budgets + JOINs | projects + clients + time_entries |
| 12–18 | **Loop `i = 6 → 0`: one `db.execute()` per day** | time_entries × 7 |

**Total: 18 sequential Turso round-trips** for every admin Dashboard load.

### N+1 pattern — weekly trends loop

`dashboard.js:198-215`:

```js
for (let i = 6; i >= 0; i--) {
  // ...
  const { rows: [dayStat] } = await db.execute({   // ← one network call per iteration
    sql: `SELECT COALESCE(SUM(hours), 0) as hours, COALESCE(SUM(amount), 0) as amount
          FROM time_entries WHERE account_id = ? AND date = ?`,
    args: [accountId, dateStr],
  });
  weeklyTrends.push(…);
}
```

This fires 7 independent queries when one would do:

```sql
SELECT date, SUM(hours) as hours, SUM(amount) as amount
FROM time_entries
WHERE account_id = ? AND date >= ?
GROUP BY date
```

**Severity: Critical.** This single loop accounts for 7 of the 18 round-trips.

### Missing indexes on hot query columns

Every one of the 18 queries above uses `WHERE account_id = ?` (or a JOIN through
`account_id`) against tables with no index on that column. Each is a full sequential
scan of the table — the database reads every row to check the account_id.

At current data sizes the scan time is small, but the **round-trip latency multiplies
with every serial call**. At 30ms Turso latency per trip: 18 × 30ms = **540ms floor**,
before any query execution or serialization overhead.

### Estimated wait — admin Dashboard

| Scenario | Round-trips | @30ms/trip | @60ms/trip |
|---|---|---|---|
| Admin (current) | 18 serial | ~540 ms | ~1,080 ms |
| Member (current) | 5 serial | ~150 ms | ~300 ms |
| **Admin (after fix)** | ~4 parallel | ~30–60 ms | ~60–120 ms |

Member dashboard is already fast — this is an admin-only problem.

### Root-cause hypothesis
**Primary: N+1 weekly-trend loop = 7 unnecessary round-trips.**  
**Secondary: 11 remaining serial round-trips that could be parallelised.**  
**Contributing: No index on `time_entries(account_id)` means every scan is full-table.**  
**Confidence: High** — round-trip count is deterministic from reading the code.

---

## 2. Daily Reports

### Frontend request pattern
`DailyReports.jsx:159-165` runs two requests in `Promise.all`:

```
→ GET /api/daily-reports    (fires immediately)
→ GET /api/clients          (fires immediately, in parallel)
```

### Server-side round-trip count

**`GET /api/daily-reports`** (admin/member path): **1 round-trip**  
```sql
SELECT dr.*, c.name, u.name FROM daily_reports dr
LEFT JOIN clients c ON dr.client_id = c.id
LEFT JOIN users u ON dr.user_id = u.id
WHERE dr.account_id = ? ORDER BY dr.date DESC
```
`daily_reports.account_id` is covered by the existing composite unique index
`(account_id, user_id, date)` — SQLite can use this index's leftmost prefix for
`WHERE account_id = ?` scans. ✅ This query is fine.

**`GET /api/clients`**: **1 round-trip**, but a heavy one:

```sql
SELECT c.*,
  COALESCE(SUM(te.hours), 0) as total_hours,
  COALESCE(SUM(CASE WHEN i.status != 'Draft' THEN i.total ELSE 0 END), 0) as total_invoiced,
  COALESCE(SUM(i.paid), 0) as total_paid,
  COALESCE(SUM(i.balance), 0) as outstanding
FROM clients c
LEFT JOIN time_entries te ON te.client_id = c.id
LEFT JOIN invoices   i  ON i.client_id  = c.id
WHERE c.account_id = ?
GROUP BY c.id
```

This query crosses three tables with **no index on the JOIN columns**:
- `clients.account_id` — no index → full scan of clients table
- `time_entries.client_id` — no index → nested-loop scan per client row
- `invoices.client_id` — no index → nested-loop scan per client row

At small data volumes (< 200 entries) the execution time is still small and query
latency is dominated by the single Turso round-trip. At scale (1,000+ entries per
client), the unindexed cross joins become the bottleneck.

### Why Daily Reports may feel slower than, e.g., Files or Estimates

The `/api/clients` endpoint is called by **multiple pages** (Daily Reports, Time
Entries, Invoices, Expenses) as a secondary parallel request. It always includes the
aggregation JOIN. When these pages load, the browser races two requests — the list
request (fast) and the clients request (moderate). Perceived load time ≈ clients
request time.

### Root-cause hypothesis
**Not a round-trip problem today** (2 parallel trips). **The bottleneck is the
unindexed JOIN in `GET /api/clients`**, which will degrade as data grows.  
**Confidence: Medium** — at current data size the query is fast; adding indexes is
low-risk and addresses the growth trajectory.

---

## 3. Settings

### Frontend request pattern

`Settings.jsx:87-95`:

```js
useEffect(() => {
  settingsApi.get().then(…);          // fires regardless
  if (isAdmin) {
    integrationsApi.get().then(…);    // fires only for admin
  }
}, [isAdmin]);   // ← dependency on isAdmin
```

`isAdmin = auth?.role === 'admin'`. The `auth` object comes from a React context that
hydrates from a JWT after mount. On first render `auth` is null → `isAdmin = false`.
After auth hydrates, `isAdmin = true` and the effect **fires a second time**.

**Result:** For admin users, `GET /api/settings` is called **twice** on every Settings
page load. The second call fires ~10–50ms after the first (time for auth context to
settle), causing a visible state flicker and doubling network work.

### Server-side round-trip count (per request)

| Endpoint | Query | Round-trips |
|---|---|---|
| `GET /api/settings` | `SELECT key, value FROM settings WHERE account_id = ?` | 1 |
| `GET /api/integrations` | `SELECT key, value FROM integrations WHERE account_id = ?` | 1 |

Both tables have composite PKs `(account_id, key)` — SQLite uses this as a covering
index for `WHERE account_id = ?`. The queries are fast. ✅

**Total per load (admin): 2 × settings + 1 × integrations = 3 trips** due to double-fire.

### Root-cause hypothesis
**Frontend bug: `useEffect([isAdmin])` fires twice per load for admin users.**  
Not a server or DB problem. Fix is purely in the component.  
**Confidence: High** — the double-fire is deterministic from reading the effect deps.

---

## 4. Index inventory — what's missing that matters

Listed by impact, highest first:

| Priority | Table | Column(s) to index | Why |
|---|---|---|---|
| **Critical** | `time_entries` | `(account_id, date)` | Dashboard runs 7 scans by date + 4 scans by account; covering both with one index eliminates full scans |
| **Critical** | `time_entries` | `(account_id, status)` | `WHERE account_id = ? AND status = 'Uninvoiced'` — full scan today |
| **High** | `time_entries` | `client_id` | JOIN in clients list, JOIN in today's-entries query |
| **High** | `clients` | `account_id` | Every clients list query; also used as outer table in JOIN |
| **High** | `projects` | `account_id` | Dashboard active-projects count + budget query |
| **High** | `expenses` | `account_id` | Dashboard unbilled-expenses query |
| **High** | `invoices` | `(account_id, status)` | Dashboard unpaid stats; the existing `(account_id, invoice_number)` unique index does not help status queries |
| **High** | `invoices` | `client_id` | JOIN in clients list and upcoming-invoices query |
| **Medium** | `time_entries` | `user_id` | Team member filtering; approval queries |
| **Medium** | `time_entries` | `project_id` | Project budget aggregation in dashboard |
| **Medium** | `report_tasks` | `report_id` | Report detail page loads tasks by report_id with no index |
| **Medium** | `attachments` | `report_id` | Same as above |
| **Medium** | `expenses` | `client_id` | Filtered views by client |
| **Low** | `estimates` | `account_id` | Estimates list page |
| **Low** | `meetings` | `account_id` | Meetings/calendar page |
| **Low** | `activity_log` | `(account_id, created_at)` | Activity feed queries |

---

## 5. Summary table

| Page | Root cause | Severity | Phase 1 action |
|---|---|---|---|
| Dashboard | N+1 weekly-trend loop (7 serial round-trips) | **Critical** | Collapse 7-loop into single GROUP BY query |
| Dashboard | 11 remaining serial queries that could be parallelised | High | `Promise.all` all independent reads |
| Dashboard | No index on `time_entries(account_id, date)` etc. | High | Add indexes |
| Daily Reports | Unindexed 3-table JOIN in `GET /api/clients` | Medium | Add indexes on FK columns |
| Settings | `useEffect([isAdmin])` fires twice → double `GET /api/settings` | Medium | Fix effect dependency |
| All pages | No compression on HTTP responses | Low | Add `compression` middleware (pre-deploy, not a local perf fix) |

---

## Phase 0 sign-off

All findings above are from static analysis of the route handlers and frontend
components. Round-trip counts are exact.

---

## Phase 1 — Applied fixes

### Fix 1 + 2: Dashboard — N+1 collapse + full parallelisation
**File:** `server/routes/dashboard.js`

**Before:** 18 sequential Turso round-trips per admin Dashboard load.
- 7 of those were a `for` loop firing one `db.execute()` per day of the weekly trend.
- The remaining 11 independent reads all ran sequentially after the loop.

**After:** 2 effective latency units.
1. `UPDATE` (must stay first — subsequent reads depend on fresh overdue status)
2. `Promise.all([...11 queries...])` — all fire concurrently, total wait = slowest query

The 7-call trend loop is replaced by a single `GROUP BY date` query; the result is
mapped to the 7-day array in JavaScript with no additional DB calls.

**Round-trip reduction:** 18 serial → 2 serial latency windows
**Expected improvement:** ~540–1,080 ms → ~60–120 ms (at 30–60 ms Turso RTT)

### Fix 3: Missing indexes
**File:** `server/db/database.js` (appended to `migrateMultiTenancy()`)

Added 21 `CREATE INDEX IF NOT EXISTS` statements covering every hot query column
identified in Phase 0. Runs on every boot; skips silently if already present.

Key additions:
- `time_entries(account_id, date)` — covers 5 of the 11 parallel dashboard queries
- `time_entries(account_id, status)` — unbilled time query
- `time_entries(client_id)` — JOIN in clients list and today's-entries query
- `clients(account_id)`, `projects(account_id)`, `expenses(account_id)` — all dashboard scans
- `invoices(account_id, status)`, `invoices(account_id, due_date)` — unpaid + upcoming
- `invoices(client_id)` — clients aggregation JOIN
- `report_tasks(report_id)`, `attachments(report_id)` — report detail loads

### Fix 4: Settings double-fetch
**File:** `client/src/pages/Settings.jsx`

**Before:** Single `useEffect([isAdmin])` — because `auth` starts null and resolves
asynchronously, `isAdmin` flips false → true on mount, causing the effect to run
twice. `GET /api/settings` fired on both runs.

**After:** Two separate effects.
- `useEffect([], [])` — settings loads once on mount, regardless of role
- `useEffect(() => { if (!isAdmin) return; ... }, [isAdmin])` — integrations loads
  once when isAdmin first becomes true

**Round-trip reduction:** 3 → 2 for admin users; eliminates the visible state flicker.

### Fix 5: Compression middleware
**File:** `server/index.js`; package `compression` added to `server/package.json`

`app.use(compression())` added before all routes. Compresses JSON API responses and
static assets with gzip/Brotli.

**Note (per audit):** This will not measurably change local dev load times — loopback
has no real bandwidth constraint. This is the correct pre-deployment addition, not a
fix for the profiled bottleneck. Included now so it's not forgotten before launch.

---

## Summary

| Fix | Files changed | Round-trips before | Round-trips after |
|---|---|---|---|
| Dashboard parallelise + N+1 | `routes/dashboard.js` | 18 serial | 2 (1 UPDATE + 1 parallel window) |
| Indexes | `db/database.js` | 0 indexes on hot columns | 21 indexes added |
| Settings double-fetch | `pages/Settings.jsx` | 3 (1 double-fired) | 2 |
| Compression | `index.js`, `package.json` | no compression | gzip/br on all responses |
