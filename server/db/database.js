const { createClient } = require('@libsql/client');
const crypto = require('crypto');

const db = createClient({
  url: process.env.TURSO_DATABASE_URL || 'file:local.db',
  authToken: process.env.TURSO_AUTH_TOKEN || '',
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

async function initDb() {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contract_type TEXT DEFAULT 'Hourly',
      rate INTEGER DEFAULT 0,
      status TEXT DEFAULT 'Active',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      project TEXT DEFAULT '',
      task TEXT DEFAULT '',
      date TEXT NOT NULL,
      start_time TEXT DEFAULT '',
      end_time TEXT DEFAULT '',
      hours REAL DEFAULT 0,
      rate INTEGER DEFAULT 0,
      amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'Uninvoiced',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      summary TEXT DEFAULT '',
      blockers TEXT DEFAULT '',
      total_hours REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
      description TEXT DEFAULT '',
      hours REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      invoice_number TEXT NOT NULL,
      date_sent TEXT DEFAULT '',
      due_date TEXT DEFAULT '',
      hours_billed REAL DEFAULT 0,
      subtotal INTEGER DEFAULT 0,
      tax_rate REAL DEFAULT 0,
      tax_amount INTEGER DEFAULT 0,
      total INTEGER DEFAULT 0,
      paid INTEGER DEFAULT 0,
      balance INTEGER DEFAULT 0,
      status TEXT DEFAULT 'Draft',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER REFERENCES daily_reports(id) ON DELETE CASCADE,
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      filepath TEXT NOT NULL,
      filetype TEXT DEFAULT '',
      size INTEGER DEFAULT 0,
      uploaded_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      time_entry_id INTEGER REFERENCES time_entries(id) ON DELETE SET NULL,
      description TEXT DEFAULT '',
      hours REAL DEFAULT 0,
      rate INTEGER DEFAULT 0,
      amount INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );
  `);

  await db.batch([
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('your_name', '')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('business_name', '')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('address', '')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('email', '')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('phone', '')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('default_rate', '0')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('tax_rate', '0')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('invoice_prefix', 'INV-')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('currency_symbol', '$')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('date_format', 'MM/DD/YYYY')" },
    { sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('dark_mode', 'false')" },
  ], 'write');

  const { rows: adminRows } = await db.execute("SELECT value FROM settings WHERE key = 'admin_password'");
  if (adminRows.length === 0) {
    await db.execute({ sql: "INSERT INTO settings (key, value) VALUES ('admin_password', ?)", args: [hashPassword('admin')] });
  }
  const { rows: viewerRows } = await db.execute("SELECT value FROM settings WHERE key = 'viewer_password'");
  if (viewerRows.length === 0) {
    await db.execute({ sql: "INSERT INTO settings (key, value) VALUES ('viewer_password', ?)", args: [hashPassword('viewer')] });
  }
}

module.exports = { db, initDb };
