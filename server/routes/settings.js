const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.execute('SELECT key, value FROM settings');
    const settings = Object.fromEntries(
      rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
    );
    res.json(settings);
  } catch (err) { next(err); }
});

router.put('/', async (req, res, next) => {
  try {
    const entries = Object.entries(req.body).filter(([key]) => !key.endsWith('_password'));
    if (entries.length > 0) {
      await db.batch(entries.map(([key, value]) => ({
        sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
        args: [key, String(value)],
      })), 'write');
    }
    const { rows } = await db.execute('SELECT key, value FROM settings');
    res.json(Object.fromEntries(rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])));
  } catch (err) { next(err); }
});

router.get('/export', async (req, res, next) => {
  try {
    const [clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, attachments, settings] = await Promise.all([
      db.execute('SELECT * FROM clients'),
      db.execute('SELECT * FROM time_entries'),
      db.execute('SELECT * FROM daily_reports'),
      db.execute('SELECT * FROM report_tasks'),
      db.execute('SELECT * FROM invoices'),
      db.execute('SELECT * FROM invoice_items'),
      db.execute('SELECT * FROM attachments'),
      db.execute('SELECT * FROM settings'),
    ]);

    const data = {
      clients: clients.rows,
      time_entries: time_entries.rows,
      daily_reports: daily_reports.rows,
      report_tasks: report_tasks.rows,
      invoices: invoices.rows,
      invoice_items: invoice_items.rows,
      attachments: attachments.rows,
      settings: settings.rows,
      exported_at: new Date().toISOString(),
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="invoiceos-backup-${new Date().toISOString().split('T')[0]}.json"`);
    res.json(data);
  } catch (err) { next(err); }
});

router.post('/import', async (req, res, next) => {
  try {
    const { clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, settings } = req.body;

    const statements = [
      { sql: 'DELETE FROM invoice_items' },
      { sql: 'DELETE FROM report_tasks' },
      { sql: 'DELETE FROM attachments' },
      { sql: 'DELETE FROM invoices' },
      { sql: 'DELETE FROM time_entries' },
      { sql: 'DELETE FROM daily_reports' },
      { sql: 'DELETE FROM clients' },
    ];

    if (clients) clients.forEach(c => statements.push({
      sql: 'INSERT OR REPLACE INTO clients (id, name, contract_type, rate, status, address, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      args: [c.id, c.name, c.contract_type, c.rate, c.status, c.address, c.notes, c.created_at],
    }));

    if (time_entries) time_entries.forEach(t => statements.push({
      sql: 'INSERT OR REPLACE INTO time_entries (id, client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [t.id, t.client_id, t.project, t.task, t.date, t.start_time, t.end_time, t.hours, t.rate, t.amount, t.status, t.notes, t.created_at],
    }));

    if (daily_reports) daily_reports.forEach(r => statements.push({
      sql: 'INSERT OR REPLACE INTO daily_reports (id, date, client_id, summary, blockers, total_hours, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [r.id, r.date, r.client_id, r.summary, r.blockers, r.total_hours, r.created_at],
    }));

    if (report_tasks) report_tasks.forEach(t => statements.push({
      sql: 'INSERT OR REPLACE INTO report_tasks (id, report_id, description, hours) VALUES (?, ?, ?, ?)',
      args: [t.id, t.report_id, t.description, t.hours],
    }));

    if (invoices) invoices.forEach(i => statements.push({
      sql: 'INSERT OR REPLACE INTO invoices (id, client_id, invoice_number, date_sent, due_date, hours_billed, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [i.id, i.client_id, i.invoice_number, i.date_sent, i.due_date, i.hours_billed, i.subtotal, i.tax_rate, i.tax_amount, i.total, i.paid, i.balance, i.status, i.notes, i.created_at],
    }));

    if (invoice_items) invoice_items.forEach(i => statements.push({
      sql: 'INSERT OR REPLACE INTO invoice_items (id, invoice_id, time_entry_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [i.id, i.invoice_id, i.time_entry_id, i.description, i.hours, i.rate, i.amount],
    }));

    if (settings) settings.filter(s => !s.key.endsWith('_password')).forEach(s => statements.push({
      sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      args: [s.key, s.value],
    }));

    await db.batch(statements, 'write');
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
