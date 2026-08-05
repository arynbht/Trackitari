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
  // Phase 1 — team accounts: add per-user columns and replace the old per-account
  // daily-report date constraint with a per-user one so two team members can each
  // have their own report on the same day.
  await ensureColumn('users', 'name', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('users', 'is_active', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('users', 'invited_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await ensureColumn('time_entries', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await ensureColumn('time_entries', 'approval_status', "TEXT NOT NULL DEFAULT 'approved'");
  await ensureColumn('daily_reports', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await ensureColumn('estimates', 'signer_name', "TEXT DEFAULT ''");
  await ensureColumn('estimates', 'signed_at', "TEXT DEFAULT ''");

  // Backfill: attribute all pre-team rows to the account's admin user.
  await db.execute(`
    UPDATE time_entries SET user_id = (
      SELECT id FROM users WHERE account_id = time_entries.account_id AND role = 'admin' LIMIT 1
    ) WHERE user_id IS NULL
  `);
  await db.execute(`
    UPDATE daily_reports SET user_id = (
      SELECT id FROM users WHERE account_id = daily_reports.account_id AND role = 'admin' LIMIT 1
    ) WHERE user_id IS NULL
  `);

  // Swap in the per-user uniqueness index (drop-old + create-new is idempotent via IF EXISTS).
  await db.execute('DROP INDEX IF EXISTS idx_daily_reports_account_date');
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_reports_account_user_date ON daily_reports(account_id, user_id, date)');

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

  // Phase 2 — Projects & budgets
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      billing_method TEXT NOT NULL DEFAULT 'Hourly',
      rate INTEGER DEFAULT NULL,
      budget_type TEXT DEFAULT NULL,
      budget_amount REAL DEFAULT NULL,
      budget_threshold REAL NOT NULL DEFAULT 80,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  await ensureColumn('time_entries', 'project_id', 'INTEGER REFERENCES projects(id) ON DELETE SET NULL');

  // Migrate existing free-text project names into project rows (idempotent: WHERE project_id IS NULL).
  await db.execute(`
    INSERT INTO projects (account_id, client_id, name)
    SELECT DISTINCT te.account_id, te.client_id, te.project
    FROM time_entries te
    WHERE te.project != '' AND te.project_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM projects p
      WHERE p.account_id = te.account_id
        AND p.client_id IS te.client_id
        AND p.name = te.project
    )
  `);
  await db.execute(`
    UPDATE time_entries SET project_id = (
      SELECT p.id FROM projects p
      WHERE p.account_id = time_entries.account_id
        AND p.client_id IS time_entries.client_id
        AND p.name = time_entries.project
      LIMIT 1
    ) WHERE project != '' AND project_id IS NULL
  `);

  // Phase 3 — Expenses
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      category TEXT NOT NULL DEFAULT 'Other',
      amount INTEGER NOT NULL DEFAULT 0,
      date TEXT NOT NULL,
      billable INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      receipt_url TEXT NOT NULL DEFAULT '',
      receipt_filename TEXT NOT NULL DEFAULT '',
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  await ensureColumn('invoice_items', 'expense_id', 'INTEGER REFERENCES expenses(id) ON DELETE SET NULL');

  // Phase 4 — Per-client time-entry rules
  await ensureColumn('clients', 'require_time_notes', 'INTEGER NOT NULL DEFAULT 0');

  // Phase 5 — Calendar & Google integration
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      title TEXT NOT NULL DEFAULT '',
      start_datetime TEXT NOT NULL,
      end_datetime TEXT NOT NULL,
      attendees TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      video_link TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      google_event_id TEXT NOT NULL DEFAULT '',
      google_calendar_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS google_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      access_token TEXT NOT NULL DEFAULT '',
      refresh_token TEXT NOT NULL DEFAULT '',
      expiry_date INTEGER DEFAULT 0,
      google_email TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(account_id, user_id)
    );
  `);

  // Phase 1 amendments — extra user profile fields
  await ensureColumn('users', 'employee_type', "TEXT NOT NULL DEFAULT 'employee'");
  await ensureColumn('users', 'weekly_capacity_hours', 'REAL NOT NULL DEFAULT 40');
  await ensureColumn('users', 'timezone', "TEXT NOT NULL DEFAULT 'UTC'");

  // Phase 1 amendments — activity log
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id INTEGER DEFAULT NULL,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Phase 2 amendments — tasks + project assignments
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      rate INTEGER DEFAULT NULL,
      billable INTEGER NOT NULL DEFAULT 1,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(project_id, user_id)
    );
  `);
  await ensureColumn('time_entries', 'task_id', 'INTEGER REFERENCES tasks(id) ON DELETE SET NULL');
  await ensureColumn('time_entries', 'rejection_reason', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('projects', 'retainer_amount', 'INTEGER DEFAULT NULL');
  await ensureColumn('clients', 'color', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('projects', 'color', "TEXT NOT NULL DEFAULT ''");

  // Phase 3 amendments — mileage on expenses
  await ensureColumn('expenses', 'mileage_distance', 'REAL DEFAULT NULL');
  await ensureColumn('expenses', 'mileage_rate', 'INTEGER DEFAULT NULL');

  // Phase 6 amendments — estimates
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS estimates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      estimate_number TEXT NOT NULL,
      date TEXT NOT NULL DEFAULT '',
      valid_until TEXT NOT NULL DEFAULT '',
      subtotal INTEGER NOT NULL DEFAULT 0,
      tax_rate REAL NOT NULL DEFAULT 0,
      tax_amount INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Draft',
      notes TEXT NOT NULL DEFAULT '',
      share_token TEXT,
      converted_invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS estimate_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      estimate_id INTEGER NOT NULL REFERENCES estimates(id) ON DELETE CASCADE,
      description TEXT NOT NULL DEFAULT '',
      hours REAL NOT NULL DEFAULT 0,
      rate INTEGER NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Phase 6 — Invoicing upgrades: partial payments + recurring invoices
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS invoice_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'Manual',
      notes TEXT NOT NULL DEFAULT '',
      stripe_payment_intent_id TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recurring_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      frequency TEXT NOT NULL DEFAULT 'monthly',
      next_run_date TEXT NOT NULL,
      last_run_date TEXT DEFAULT NULL,
      template_items TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      tax_rate REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
  await ensureColumn('invoices', 'stripe_checkout_id', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('invoices', 'stripe_payment_url', "TEXT NOT NULL DEFAULT ''");

  // Phase 8 — Integrations
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS integrations (
      account_id INTEGER NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (account_id, key)
    );
  `);

  // Phase 9 — CSV import
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      type TEXT NOT NULL DEFAULT 'csv',
      filename TEXT NOT NULL DEFAULT '',
      row_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS import_batch_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL
    );
  `);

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

  // Performance indexes — additive and idempotent (IF NOT EXISTS).
  // SQLite does not auto-index foreign keys, so every FK join column needs one explicitly.
  // Justified by PERF_AUDIT.md Phase 0 findings (2026-08-05).
  await db.executeMultiple(`
    CREATE INDEX IF NOT EXISTS idx_time_entries_account_date   ON time_entries(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_time_entries_account_status ON time_entries(account_id, status);
    CREATE INDEX IF NOT EXISTS idx_time_entries_client_id      ON time_entries(client_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_user_id        ON time_entries(user_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_project_id     ON time_entries(project_id);
    CREATE INDEX IF NOT EXISTS idx_clients_account_id          ON clients(account_id);
    CREATE INDEX IF NOT EXISTS idx_projects_account_id         ON projects(account_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_account_id         ON expenses(account_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_client_id          ON expenses(client_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_account_status     ON invoices(account_id, status);
    CREATE INDEX IF NOT EXISTS idx_invoices_account_due_date   ON invoices(account_id, due_date);
    CREATE INDEX IF NOT EXISTS idx_invoices_client_id          ON invoices(client_id);
    CREATE INDEX IF NOT EXISTS idx_report_tasks_report_id      ON report_tasks(report_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_report_id       ON attachments(report_id);
    CREATE INDEX IF NOT EXISTS idx_estimates_account_id        ON estimates(account_id);
    CREATE INDEX IF NOT EXISTS idx_meetings_account_id         ON meetings(account_id);
    CREATE INDEX IF NOT EXISTS idx_activity_log_account_date   ON activity_log(account_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_project_id            ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_project_assignments_user    ON project_assignments(user_id);
    CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice_id ON invoice_payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_estimate_items_estimate_id  ON estimate_items(estimate_id);
  `);
}

module.exports = { db, initDb, hashPassword };
