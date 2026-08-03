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

  await migrateMultiTenancy();
}

// Adds `column` to `table` if it isn't already there. Safe to call on every boot.
async function ensureColumn(table, column, type) {
  const { rows } = await db.execute(`PRAGMA table_info(${table})`);
  if (!rows.some(r => r.name === column)) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

// Runs a CREATE-new/copy-data/DROP-old/RENAME table rebuild safely. Uses db.migrate(), the
// @libsql/client method built for exactly this: it runs on a single logical connection, wraps
// the statements in a real transaction, and brackets the whole thing with PRAGMA foreign_keys
// off/on automatically. That matters because with FK enforcement on, SQLite's DROP TABLE
// implicitly cascades a DELETE through any ON DELETE CASCADE children (e.g. report_tasks),
// destroying data even though this is a structural rebuild, not a real delete - and toggling
// the pragma via separate db.execute() calls doesn't reliably work against a remote/pooled
// connection (each call may land on a different underlying connection), unlike db.migrate().
async function rebuildTable(statements) {
  await db.migrate(statements);
}

// One-time, idempotent migration that introduces accounts/users and tenant-scopes every
// business table. DEFAULT 1 on the new account_id columns means existing (not-yet-updated)
// INSERT statements keep writing to "account 1" unchanged, so this is behavior-neutral until
// the routes are updated to pass a real account_id explicitly.
async function migrateMultiTenancy() {
  const tenantTables = ['clients', 'time_entries', 'daily_reports', 'report_tasks', 'invoices', 'invoice_items', 'attachments', 'settings'];
  for (const table of tenantTables) {
    await ensureColumn(table, 'account_id', 'INTEGER NOT NULL DEFAULT 1');
  }

  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Nullable, shared per-account viewer access link. Visiting /viewer/:token redeems it for a
  // read-only viewer session - no separate viewer user account or password needed.
  await ensureColumn('accounts', 'viewer_token', 'TEXT');

  // Nullable per-invoice public share link. Visiting /invoice/:token renders the invoice
  // in-app, scoped only by token (no login needed) - regenerating invalidates the old link.
  await ensureColumn('invoices', 'share_token', 'TEXT');

  const { rows: [{ c: accountCount }] } = await db.execute('SELECT COUNT(*) as c FROM accounts');
  if (accountCount === 0) {
    await db.execute("INSERT INTO accounts (id, name) VALUES (1, 'My Workspace')");
    const { rows: [adminRow] } = await db.execute("SELECT value FROM settings WHERE key = 'admin_password'");
    if (adminRow?.value) {
      await db.execute({
        sql: "INSERT INTO users (account_id, email, password_hash, role) VALUES (1, ?, ?, 'admin')",
        args: ['owner@example.com', adminRow.value],
      });
    }
  }

  // daily_reports.date originally had a bare UNIQUE constraint, which would wrongly block
  // two different accounts from both having a report on the same date. Rebuild without it.
  const { rows: [dailyReportsSchema] } = await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='daily_reports'");
  if (dailyReportsSchema && /UNIQUE/i.test(dailyReportsSchema.sql)) {
    await rebuildTable([
      `CREATE TABLE daily_reports_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL DEFAULT 1,
        date TEXT NOT NULL,
        client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
        summary TEXT DEFAULT '',
        blockers TEXT DEFAULT '',
        total_hours REAL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      )`,
      `INSERT INTO daily_reports_new (id, account_id, date, client_id, summary, blockers, total_hours, created_at)
        SELECT id, account_id, date, client_id, summary, blockers, total_hours, created_at FROM daily_reports`,
      'DROP TABLE daily_reports',
      'ALTER TABLE daily_reports_new RENAME TO daily_reports',
    ]);
  }
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_reports_account_date ON daily_reports(account_id, date)');

  // invoice_number was only "effectively unique" by convention (via the next-number lookup),
  // never DB-enforced. Add the real constraint now that it's scoped per account.
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_account_number ON invoices(account_id, invoice_number)');
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_share_token ON invoices(share_token)');

  // settings was a global (key) -> value store. Rebuild with a composite (account_id, key)
  // primary key so each account gets its own business profile / invoicing defaults / branding.
  const { rows: [settingsSchema] } = await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='settings'");
  if (settingsSchema && /key TEXT PRIMARY KEY/i.test(settingsSchema.sql)) {
    await rebuildTable([
      `CREATE TABLE settings_new (
        account_id INTEGER NOT NULL DEFAULT 1,
        key TEXT NOT NULL,
        value TEXT DEFAULT '',
        PRIMARY KEY (account_id, key)
      )`,
      'INSERT INTO settings_new (account_id, key, value) SELECT account_id, key, value FROM settings',
      'DROP TABLE settings',
      'ALTER TABLE settings_new RENAME TO settings',
    ]);
  }

  await ensureColumn('viewer_links', 'password_hash', 'TEXT');

  // Create table for customizable scoped viewer links
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS viewer_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      project TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS viewer_link_clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      viewer_link_id INTEGER NOT NULL REFERENCES viewer_links(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS viewer_link_time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      viewer_link_id INTEGER NOT NULL REFERENCES viewer_links(id) ON DELETE CASCADE,
      time_entry_id INTEGER NOT NULL REFERENCES time_entries(id) ON DELETE CASCADE
    );
  `);
}

module.exports = { db, initDb, hashPassword };
