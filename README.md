# InvoiceOS

A professional, multi-tenant SaaS platform for independent contractors and freelancers. Log time, write daily work reports, manage clients, generate in-app invoices, and share read-only workspace access with stakeholders — all backed by a persistent cloud database and deployable to Vercel in minutes.

---

## Features

### Time Log
- Create, edit, and delete time entries with inline editing directly in the table
- Fields: date, client, project, task, start/end time, hours, hourly rate, status
- Built-in stopwatch timer — clock in and out to auto-fill start/end times
- Filter by client, date range, and billing status (Uninvoiced / Invoiced / Paid)
- Period selector (Week / Month / Year / All Time) filters both the chart and the entry table
- Bar chart visualization of hours or earnings across the selected period, with per-week/month/year breakdowns
- Bulk status update — select multiple entries and mark as Invoiced in one click
- Export to CSV or PDF (PDF scoped to selected entries or full log)
- Slash command menu (`/`) for quick actions

### Daily Reports
- One report per day with summary, blockers, total hours, and an optional client tag
- Nested task list with individual hour estimates per task
- File attachments per report (PDF, images, documents)
- Full-text search across summaries and blockers
- Detail view with all tasks and attachments

### Client Manager
- Client records with contract type (Hourly / Fixed / Retainer), default rate, status, address, and notes
- Per-client detail page showing all linked time entries and reports
- Active / Inactive status tracking

### Invoice System
- In-app invoice renderer — no PDF generation required to view; clean, print-ready layout
- Invoice generator: select a date range, pull all uninvoiced time entries for a client, and build line items from them
- Add or remove line items manually; hours and amounts update live
- Tax rate, subtotal, tax amount, and total calculated automatically
- Shareable public invoice links — generate a token-based URL that anyone can view without logging in
- Status lifecycle: Draft → Sent → Paid / Overdue (overdue auto-detected daily)
- Inline notes per invoice

### Viewer Access Links
- Generate scoped, read-only share links for bosses or clients to view your time logs and daily reports
- Restrict each link by client, by specific time entries, or by project keyword
- Optional per-link password protection — password-protected links show a password prompt before granting access
- Revoke any link instantly; existing open links are unaffected
- Multiple active links supported simultaneously
- Guests see a branded portal entry page, then a read-only dashboard with Time Log and Daily Reports

### Dashboard
- Personalized greeting (Good morning / afternoon / evening) with your name pulled from settings
- At-a-glance stats: hours this week, earnings this month, unpaid invoice count, active client count
- Today's time entries with client names
- Invoices due within the next 7 days
- Viewer-specific guest dashboard with navigation cards to accessible views

### Settings
- Business profile: name, business name, address, email, phone
- Invoice defaults: currency symbol, invoice number prefix, default hourly rate, tax rate
- Change password
- JSON backup export — full data snapshot (clients, time entries, reports, invoices, settings)
- JSON backup import — restore or migrate data; handles duplicate dates and cross-tenant ID remapping automatically
- Viewer access link generation and status (also managed from the dedicated Viewer Links page)

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS 3 |
| Animations | Framer Motion |
| Icons | Lucide React |
| Backend | Node.js, Express |
| Database | Turso (libSQL / remote SQLite) |
| Auth | JWT (jsonwebtoken), scrypt password hashing |
| Validation | Zod |
| Rate limiting | express-rate-limit |
| PDF generation | PDFKit |
| File storage | Vercel Blob |
| Deployment | Vercel |

---

## Architecture

```
InvoiceOS/
├── server/
│   ├── db/
│   │   └── database.js          # Turso client, schema init, idempotent migrations
│   ├── middleware/
│   │   └── auth.js              # JWT verification, viewer read-only enforcement
│   ├── routes/
│   │   ├── auth.js              # Login, register, viewer-login (GET + POST), change-password
│   │   ├── account.js           # Legacy per-account viewer token
│   │   ├── clients.js
│   │   ├── timeEntries.js       # Includes CSV/PDF export, bulk status
│   │   ├── dailyReports.js
│   │   ├── invoices.js          # Includes share-link generation
│   │   ├── viewerLinks.js       # Scoped links, password management
│   │   ├── public.js            # Unauthenticated public invoice view
│   │   ├── dashboard.js
│   │   ├── settings.js          # Export + import with fresh-ID reassignment
│   │   └── files.js
│   ├── services/
│   │   └── pdfService.js
│   ├── config/
│   │   └── jwtSecret.js         # Fails fast in production if JWT_SECRET unset
│   └── index.js                 # Express app, CORS, body limit (10 MB), static serving
├── client/
│   └── src/
│       ├── components/
│       │   ├── layout/           # Layout, Sidebar (collapsible + mobile), Breadcrumb
│       │   ├── ui/               # Modal, Toast, InlineEdit, SlashMenu, ErrorBoundary
│       │   └── invoice/          # InvoiceView (shared renderer for in-app + public)
│       ├── context/
│       │   ├── AuthContext.jsx   # JWT storage, login/logout
│       │   └── ThemeContext.jsx  # Dark/light toggle, persisted to localStorage
│       ├── pages/                # One file per route
│       ├── utils/
│       │   ├── api.js            # Axios instance with auth interceptor
│       │   ├── formatters.js     # Currency, hours, date helpers
│       │   └── motion.js         # Shared Framer Motion variants and easing
│       └── styles/
│           └── globals.css       # CSS variable tokens, component classes, dark mode
├── vercel.json
└── package.json                  # Root dev script (concurrently)
```

---

## Multi-tenancy

Every business table (`clients`, `time_entries`, `daily_reports`, `invoices`, etc.) is scoped by `account_id`. A single Turso database serves all accounts; each user only ever reads and writes their own rows. The migration is idempotent — safe to run on every server boot.

- Account and user records are created at registration
- All queries include `WHERE account_id = ?` using the `account_id` from the verified JWT
- JSON import uses fresh autoincrement IDs with FK remapping, never reusing exported IDs that might collide with another tenant

---

## Auth model

| Role | How issued | Access |
|---|---|---|
| `admin` | Email + password login or registration | Full read/write access to their account |
| `viewer` | Viewer link token (`/viewer/:token`) | Read-only; optionally scoped to specific clients or time entries |

Viewer JWTs are signed with the workspace owner's `account_id` and an optional `viewer_link_id` for scoped access. The auth middleware blocks all non-GET requests from viewer-role tokens. Opening a viewer link while logged in as admin is blocked — it shows a prompt to use a private window instead.

---

## Design

InvoiceOS uses an editorial "Warm Café" design system:

- **Typography:** Fraunces (serif) for headings, Jost (sans-serif) for body, JetBrains Mono for numeric figures
- **Palette:** Warm browns and burnt-orange accent (`#a34305` light / `#ea8d3b` dark), dark background `#1a1208`
- **Tokens:** CSS variables under `:root` / `.dark`, consumed via Tailwind `notion.*` color utilities — a single source of truth for both themes
- **Motion:** Framer Motion with `fadeUp`, `fadeIn`, `staggerContainer`, and page transitions; `prefers-reduced-motion` respected
- **Dark mode:** Class-based (`.dark` on `<html>`), defaulting to dark on first visit

---

## Getting Started (local dev)

### Prerequisites

- Node.js 18+
- A [Turso](https://turso.tech) database (free tier works)

### Environment variables

Create `server/.env`:

```env
TURSO_DATABASE_URL=libsql://your-db.turso.io
TURSO_AUTH_TOKEN=your-token
JWT_SECRET=a-long-random-secret
NODE_ENV=development
```

### Install and run

```bash
# Install all dependencies
npm run install:all

# Start dev server (Express on :3001, Vite on :8000)
npm run dev
```

Open [http://localhost:8000](http://localhost:8000). On first run, the database schema is created and migrated automatically.

---

## Deployment (Vercel)

1. Push the repo to GitHub
2. Import into Vercel — set the root directory to `/` and the build command to `cd client && npm install && npm run build`
3. Add environment variables in the Vercel dashboard: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, `NODE_ENV=production`, `ALLOWED_ORIGINS=https://your-domain.vercel.app`
4. Deploy

The `vercel.json` routes all traffic through `server/index.js`, which serves the built React app from `client/dist` for non-API routes.

---

## Data notes

- Monetary amounts are stored internally in **cents** (integers) to avoid floating-point errors; displayed as dollars throughout the UI
- Passwords are hashed with Node's built-in `crypto.scryptSync` (no bcrypt dependency)
- The JSON export includes all account data; import performs a full replace with FK remapping and date deduplication
- Accepted file upload types: PDF, PNG, JPG, DOCX, XLSX, TXT, CSV, ZIP (max 25 MB per file)
