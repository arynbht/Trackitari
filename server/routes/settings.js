const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

router.get('/', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(
    rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
  );
  res.json(settings);
});

router.put('/', (req, res) => {
  const db = getDb();
  const update = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  const updateAll = db.transaction((data) => {
    Object.entries(data)
      .filter(([key]) => !key.endsWith('_password'))
      .forEach(([key, value]) => update.run(key, String(value)));
  });
  updateAll(req.body);
  const rows = db.prepare('SELECT key, value FROM settings').all();
  res.json(Object.fromEntries(
    rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
  ));
});

router.get('/export', (req, res) => {
  const db = getDb();
  const data = {
    clients: db.prepare('SELECT * FROM clients').all(),
    time_entries: db.prepare('SELECT * FROM time_entries').all(),
    daily_reports: db.prepare('SELECT * FROM daily_reports').all(),
    report_tasks: db.prepare('SELECT * FROM report_tasks').all(),
    invoices: db.prepare('SELECT * FROM invoices').all(),
    invoice_items: db.prepare('SELECT * FROM invoice_items').all(),
    attachments: db.prepare('SELECT * FROM attachments').all(),
    settings: db.prepare('SELECT * FROM settings').all(),
    exported_at: new Date().toISOString(),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="invoiceos-backup-${new Date().toISOString().split('T')[0]}.json"`);
  res.json(data);
});

router.post('/import', (req, res) => {
  const db = getDb();
  const { clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, settings } = req.body;

  const importData = db.transaction(() => {
    // Clear in reverse dependency order
    db.prepare('DELETE FROM invoice_items').run();
    db.prepare('DELETE FROM report_tasks').run();
    db.prepare('DELETE FROM attachments').run();
    db.prepare('DELETE FROM invoices').run();
    db.prepare('DELETE FROM time_entries').run();
    db.prepare('DELETE FROM daily_reports').run();
    db.prepare('DELETE FROM clients').run();

    if (clients) {
      const ins = db.prepare('INSERT OR REPLACE INTO clients (id, name, contract_type, rate, status, address, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      clients.forEach(c => ins.run(c.id, c.name, c.contract_type, c.rate, c.status, c.address, c.notes, c.created_at));
    }
    if (time_entries) {
      const ins = db.prepare('INSERT OR REPLACE INTO time_entries (id, client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      time_entries.forEach(t => ins.run(t.id, t.client_id, t.project, t.task, t.date, t.start_time, t.end_time, t.hours, t.rate, t.amount, t.status, t.notes, t.created_at));
    }
    if (daily_reports) {
      const ins = db.prepare('INSERT OR REPLACE INTO daily_reports (id, date, client_id, summary, blockers, total_hours, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      daily_reports.forEach(r => ins.run(r.id, r.date, r.client_id, r.summary, r.blockers, r.total_hours, r.created_at));
    }
    if (report_tasks) {
      const ins = db.prepare('INSERT OR REPLACE INTO report_tasks (id, report_id, description, hours) VALUES (?, ?, ?, ?)');
      report_tasks.forEach(t => ins.run(t.id, t.report_id, t.description, t.hours));
    }
    if (invoices) {
      const ins = db.prepare('INSERT OR REPLACE INTO invoices (id, client_id, invoice_number, date_sent, due_date, hours_billed, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      invoices.forEach(i => ins.run(i.id, i.client_id, i.invoice_number, i.date_sent, i.due_date, i.hours_billed, i.subtotal, i.tax_rate, i.tax_amount, i.total, i.paid, i.balance, i.status, i.notes, i.created_at));
    }
    if (invoice_items) {
      const ins = db.prepare('INSERT OR REPLACE INTO invoice_items (id, invoice_id, time_entry_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?)');
      invoice_items.forEach(i => ins.run(i.id, i.invoice_id, i.time_entry_id, i.description, i.hours, i.rate, i.amount));
    }
    if (settings) {
      const ins = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      settings.filter(s => !s.key.endsWith('_password')).forEach(s => ins.run(s.key, s.value));
    }
  });

  try {
    importData();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
