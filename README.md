# InvoiceOS

A local-first contractor productivity app. Log hours, write daily reports, manage clients, track invoices, and generate PDF invoices — all from your machine, no cloud required.

## Tech Stack

- **Frontend:** React + Vite + TailwindCSS
- **Backend:** Node.js + Express
- **Database:** SQLite (`better-sqlite3`) — single file, zero config
- **PDF generation:** PDFKit
- **File storage:** Local `/uploads` folder

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Install dependencies

```bash
# From project root — installs root + server + client deps
npm run install:all
```

Or manually:

```bash
npm install
cd server && npm install
cd ../client && npm install
```

### Run in development

```bash
# From project root — starts both server (port 3001) and client (port 3000)
npm run dev
```

Then open http://localhost:3000

---

## Project Structure

```
InvoiceOS/
├── server/
│   ├── db/database.js          # SQLite connection + auto-migration
│   ├── routes/                 # Express route handlers
│   ├── services/pdfService.js  # PDFKit invoice generator
│   ├── uploads/                # Created automatically on first run
│   └── index.js
├── client/
│   └── src/
│       ├── components/layout/  # Sidebar, Breadcrumb, Layout
│       ├── components/ui/      # InlineEdit, Modal, Toast, SlashMenu
│       ├── pages/              # One file per page
│       ├── utils/api.js
│       └── utils/formatters.js
└── package.json
```

---

## Features

| Page | Features |
|---|---|
| Dashboard | Weekly hours, monthly earnings, unpaid invoices, upcoming due dates |
| Time Log | Inline editing, filters, bulk status update, CSV export |
| Daily Reports | Per-day reports with tasks, blockers, attachments, full-text search |
| Clients | Contract types, rates, totals, detail page per client |
| Invoice Tracker | Status management, overdue auto-detection, PDF export |
| Invoice Generator | Pull uninvoiced time entries, live totals, save & export PDF |
| File Manager | Upload, view, delete all attachments |
| Settings | Business info, defaults, dark mode, JSON backup/restore |

---

## Notes

- All monetary amounts stored internally in cents; displayed as dollars in the UI
- The SQLite database (`server/invoiceos.db`) is created automatically on first run
- Upload directories (`server/uploads/`) are created automatically on first run
- Max upload size: 25 MB per file
- Accepted types: PDF, PNG, JPG, DOCX, XLSX, TXT, CSV, ZIP
