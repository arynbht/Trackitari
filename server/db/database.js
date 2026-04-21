const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

const DB_PATH = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'invoiceos.db')
  : path.join(__dirname, '..', 'invoiceos.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    migrate(db);
    initPasswords(db);
  }
  return db;
}

function migrate(db) {
  db.exec(`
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

    INSERT OR IGNORE INTO settings (key, value) VALUES
      ('your_name', ''),
      ('business_name', ''),
      ('address', ''),
      ('email', ''),
      ('phone', ''),
      ('default_rate', '0'),
      ('tax_rate', '0'),
      ('invoice_prefix', 'INV-'),
      ('currency_symbol', '$'),
      ('date_format', 'MM/DD/YYYY'),
      ('dark_mode', 'false');
  `);
}

function initPasswords(db) {
  const adminRow = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
  if (!adminRow) {
    db.prepare("INSERT INTO settings (key, value) VALUES ('admin_password', ?)").run(hashPassword('admin'));
  }
  const viewerRow = db.prepare("SELECT value FROM settings WHERE key = 'viewer_password'").get();
  if (!viewerRow) {
    db.prepare("INSERT INTO settings (key, value) VALUES ('viewer_password', ?)").run(hashPassword('viewer'));
  }
}

module.exports = { getDb };
