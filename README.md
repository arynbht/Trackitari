# InvoiceOS

A professional, multi-tenant SaaS platform for independent contractors, freelancers, and small business agency teams. Log time via stopwatch or weekly timesheet matrix, write daily work reports, manage clients & project budgets, generate in-app invoices with unbilled expense pulling, collect digital E-signatures on estimates, and manage multi-role team permissions — all backed by a persistent cloud database and deployable to Vercel in minutes.

---

## Features

### Time Log & Weekly Matrix
- **Dual View Modes**: Switch seamlessly between **List View** and **Weekly Timesheet Matrix**
- **Weekly Matrix Grid**: Harvest-style Monday–Sunday grid to view and input hours across all 7 days for multiple projects/tasks in a single screen
- **Inline Editing**: Quick inline table editing for date, client, project, task, start/end time, hours, rate, and status
- **Persistent Header Stopwatch**: Persistent top navigation bar stopwatch widget (`HH:MM:SS`) with live ticking timer, single-click pause/stop control, and task tagging
- **Period & Analytics Filtering**: Filter by client, date range, status, and period (Week / Month / Year / All Time) with interactive Recharts trend graphs
- **Bulk Actions & Exports**: Select multiple entries to mark as Invoiced or approved; export scoped logs to CSV or PDF

### 5-Role Access Control Matrix (RBAC)
- **`admin`**: Full workspace control across all modules, settings, team permissions, and data imports/exports
- **`manager`**: Full management of clients, projects, tasks, time entry approvals, daily reports, estimates, and team members
- **`accountant`**: Financial management of Invoices, Estimates, Expenses, Unbilled Reports, Profitability, and Payments (with read-only access to time entries)
- **`member`**: Standard team member access to log time entries, submit daily reports, track expenses, and view assigned projects
- **`viewer`**: Scoped read-only stakeholder/client portal access

### Team Management & Bulk Invites
- **Member Management**: Invite, edit roles, reset temporary passwords, and activate/deactivate team members
- **CSV Bulk Invites**: Bulk invite team members via CSV upload with auto-generated temporary passwords

### Invoices & Expense Integration
- **In-App & Public Invoices**: In-app rendered print-ready invoices and shareable token-based public links
- **Unbilled Expense Pulling**: Pull billable expenses (with receipt attachments or IRS mileage calculations) alongside time entries into invoices
- **Auto Lifecycle**: Draft → Sent → Paid / Overdue tracking with automatic tax, subtotal, and total calculation

### Digital E-Signature Estimates & Proposals
- **Quote Acceptance**: Share public proposal URLs with clients (`/public/estimates/:token`)
- **Digital E-Signature Modal**: Clients type their legal name & role title to generate a binding digital signature with audit timestamps (`signer_name` & `signed_at`)
- **Verified Signature Stamp**: Renders a verified E-Signature badge on accepted proposals

### Global Search Palette (`⌘K` / `Ctrl+K`)
- Multi-entity global search command palette searching across clients, projects, time entries, daily reports, invoices, estimates, and expenses with keyboard navigation (`↑`, `↓`, `Enter`, `Esc`)

### Interactive Onboarding Checklist
- Dismissible 5-step **Getting Started Onboarding Widget** at the top of the executive dashboard, tracking setup completion (Business Profile, First Client/Project, First Time Log, First Invoice/Estimate, Team setup)

### Daily Reports & File Manager
- Daily summaries, blockers, total hours, and client tags
- Task breakdown with estimated vs actual hours
- File attachments per report (PDF, PNG, JPG, DOCX, XLSX, CSV, ZIP) with central File Manager

### Scoped Viewer Access Links
- Generate scoped, read-only share links restricted by client, specific entries, or project keywords
- Optional password protection and instant token revocation

### Dashboard & Executive Metrics
- 6 KPI Stat Cards Grid (Weekly Hours, Monthly Revenue, Unbilled Forecast, Unpaid Invoices, Active Clients/Projects, Unbilled Expenses)
- Recharts 7-day activity & earnings trend area chart
- Project Budget Health progress bars with warning threshold colors (Emerald, Amber, Red)

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS 3 |
| Animations | Anime.js v4, Framer Motion |
| Icons | Lucide React |
| Charts | Recharts |
| Calendar | React Big Calendar |
| Backend | Node.js, Express |
| Database | Turso (libSQL / remote SQLite) |
| Auth | JWT (jsonwebtoken), scrypt password hashing, RBAC middleware |
| Validation | Zod |
| PDF Generation | PDFKit |
| File Storage | Vercel Blob |
| Deployment | Vercel |

---

## Architecture & Navigation Structure

```
InvoiceOS/
├── ⏱ TRACK
│   ├── Dashboard (Executive metrics, trends, budget health & onboarding checklist)
│   ├── Time Log (List view & Weekly Timesheet Matrix)
│   ├── Daily Reports (Summaries, tasks & file attachments)
│   └── Calendar (Meetings, Google Calendar sync & time entries)
│
├── 📁 MANAGE
│   ├── Clients & Projects (Retainers, contract rates & budget thresholds)
│   ├── Expenses (Receipts, categories & IRS mileage tracking)
│   └── Files (Central file attachment repository)
│
├── 💳 BILL & QUOTE
│   ├── Invoices (Generator, line items, expense pulling & public links)
│   └── Estimates (Quotes, proposals & Digital E-Signature acceptance)
│
└── 📊 ANALYZE & TEAM
    ├── Reports (Profitability, utilization, uninvoiced & contractor reports)
    ├── Team & Permissions (5 RBAC roles, CSV bulk invite & temp passwords)
    └── Viewer Links (Scoped read-only client access links)
```

---

## Multi-tenancy & Security Model

Every business table (`clients`, `time_entries`, `daily_reports`, `invoices`, `estimates`, `expenses`, etc.) is multi-tenant scoped by `account_id`.

- **Isolated Queries**: All database operations execute with `WHERE account_id = ?` derived from JWT tokens
- **Role Enforcement**: `server/middleware/auth.js` enforces role-based path permissions across `admin`, `manager`, `accountant`, `member`, and `viewer`
- **Data Integrity**: JSON backup import performs fresh autoincrement ID remapping to prevent tenant key collision

---

## Design System

InvoiceOS uses an editorial **"Warm Café"** design system:

- **Typography:** Fraunces (serif) for headings, Jost (sans-serif) for body text, JetBrains Mono for numeric figures
- **Palette:** Warm café au lait background (`#f5ede0`), dark roast espresso background (`#1a1208`), crisp white/mocha cards, and warm burnt orange/caramel accents (`#a34305` / `#ea8d3b`)
- **Motion:** Anime.js v4 for organic reveals, counters, and spring scaling; Framer Motion for modal transitions
- **Dark Mode:** Class-based (`.dark` on `<html>`), persisting to `localStorage`

---

## Getting Started (Local Development)

### Prerequisites

- Node.js 18+
- A [Turso](https://turso.tech) database (free tier supported)

### Environment Variables

Create `server/.env`:

```env
TURSO_DATABASE_URL=libsql://your-db.turso.io
TURSO_AUTH_TOKEN=your-token
JWT_SECRET=a-long-random-secret
NODE_ENV=development
```

### Install and Run

```bash
# Install root, server, and client dependencies
npm run install:all

# Start local dev server (Express on :3001, Vite on :8000)
npm run dev
```

Open [http://localhost:8000](http://localhost:8000). The database schema and idempotent migrations initialize automatically on boot.

---

## Deployment (Vercel)

1. Push the repository to GitHub.
2. Import into Vercel — set the root directory to `/` and the build command to `cd client && npm install && npm run build`.
3. Add environment variables in Vercel: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, `NODE_ENV=production`, `ALLOWED_ORIGINS=https://your-domain.vercel.app`.
4. Deploy. `vercel.json` routes non-API traffic to the built client app in `client/dist`.
