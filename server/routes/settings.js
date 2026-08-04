const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [req.user.account_id] });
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
        sql: 'INSERT OR REPLACE INTO settings (account_id, key, value) VALUES (?, ?, ?)',
        args: [req.user.account_id, key, String(value)],
      })), 'write');
    }
    const { rows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [req.user.account_id] });
    res.json(Object.fromEntries(rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])));
  } catch (err) { next(err); }
});

router.get('/export', (req, res, next) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
}, async (req, res, next) => {
  try {
    const accountId = req.user.account_id;
    const [clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, attachments, settings] = await Promise.all([
      db.execute({ sql: 'SELECT * FROM clients WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM time_entries WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM daily_reports WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM report_tasks WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM invoices WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM invoice_items WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM attachments WHERE account_id = ?', args: [accountId] }),
      db.execute({ sql: 'SELECT * FROM settings WHERE account_id = ?', args: [accountId] }),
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

router.post('/import', (req, res, next) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
}, async (req, res, next) => {
  try {
    const accountId = req.user.account_id;
    const {
      clients = [], time_entries = [], daily_reports = [],
      report_tasks = [], invoices = [], invoice_items = [], settings = [],
    } = req.body;

    // Wipe this account's rows in child-first order so FK constraints don't fire.
    await db.batch([
      { sql: 'DELETE FROM invoice_items WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM report_tasks WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM attachments WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM invoices WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM time_entries WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM daily_reports WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM clients WHERE account_id = ?', args: [accountId] },
    ], 'write');

    // Fresh IDs on every import — never reuse exported IDs which are part of a shared
    // autoincrement sequence and could collide with another tenant's rows.
    // Each table is inserted in a single db.batch() call (one network round-trip) using
    // RETURNING id so we can build the FK remap maps without sequential round-trips.

    const clientIdMap = new Map();
    if (clients.length > 0) {
      const results = await db.batch(clients.map(c => ({
        sql: 'INSERT INTO clients (account_id, name, contract_type, rate, status, address, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        args: [accountId, c.name, c.contract_type, c.rate, c.status, c.address, c.notes, c.created_at],
      })), 'write');
      clients.forEach((c, i) => clientIdMap.set(c.id, Number(results[i].rows[0].id)));
    }

    // Deduplicate daily_reports by date — old backups can have two entries for the same date
    // which would violate the UNIQUE(account_id, date) constraint. First occurrence wins;
    // duplicate IDs are remapped to the winner so their report_tasks still get imported.
    const seenDates = new Map(); // date -> original id of first occurrence
    const uniqueReports = [];
    for (const r of daily_reports) {
      if (!seenDates.has(r.date)) {
        seenDates.set(r.date, r.id);
        uniqueReports.push(r);
      }
    }

    const reportIdMap = new Map();
    if (uniqueReports.length > 0) {
      const results = await db.batch(uniqueReports.map(r => ({
        sql: 'INSERT INTO daily_reports (account_id, date, client_id, summary, blockers, total_hours, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
        args: [accountId, r.date, clientIdMap.get(r.client_id) ?? null, r.summary, r.blockers, r.total_hours, r.created_at],
      })), 'write');
      uniqueReports.forEach((r, i) => reportIdMap.set(r.id, Number(results[i].rows[0].id)));
    }
    // Remap duplicate report IDs to the same new ID as their date's winner
    for (const r of daily_reports) {
      if (!reportIdMap.has(r.id)) {
        reportIdMap.set(r.id, reportIdMap.get(seenDates.get(r.date)));
      }
    }

    const taskInserts = report_tasks.filter(t => reportIdMap.has(t.report_id));
    if (taskInserts.length > 0) {
      await db.batch(taskInserts.map(t => ({
        sql: 'INSERT INTO report_tasks (account_id, report_id, description, hours) VALUES (?, ?, ?, ?)',
        args: [accountId, reportIdMap.get(t.report_id), t.description, t.hours],
      })), 'write');
    }

    const timeEntryIdMap = new Map();
    if (time_entries.length > 0) {
      const results = await db.batch(time_entries.map(t => ({
        sql: 'INSERT INTO time_entries (account_id, client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        args: [accountId, clientIdMap.get(t.client_id) ?? null, t.project, t.task, t.date, t.start_time, t.end_time, t.hours, t.rate, t.amount, t.status, t.notes, t.created_at],
      })), 'write');
      time_entries.forEach((t, i) => timeEntryIdMap.set(t.id, Number(results[i].rows[0].id)));
    }

    const invoiceIdMap = new Map();
    if (invoices.length > 0) {
      const results = await db.batch(invoices.map(i => ({
        sql: 'INSERT INTO invoices (account_id, client_id, invoice_number, date_sent, due_date, hours_billed, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        args: [accountId, clientIdMap.get(i.client_id) ?? null, i.invoice_number, i.date_sent, i.due_date, i.hours_billed, i.subtotal, i.tax_rate, i.tax_amount, i.total, i.paid, i.balance, i.status, i.notes, i.created_at],
      })), 'write');
      invoices.forEach((inv, i) => invoiceIdMap.set(inv.id, Number(results[i].rows[0].id)));
    }

    const itemInserts = invoice_items.filter(item => invoiceIdMap.has(item.invoice_id));
    if (itemInserts.length > 0) {
      await db.batch(itemInserts.map(item => ({
        sql: 'INSERT INTO invoice_items (account_id, invoice_id, time_entry_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, invoiceIdMap.get(item.invoice_id), timeEntryIdMap.get(item.time_entry_id) ?? null, item.description, item.hours, item.rate, item.amount],
      })), 'write');
    }

    const settingsInserts = settings.filter(s => !s.key.endsWith('_password'));
    if (settingsInserts.length > 0) {
      await db.batch(settingsInserts.map(s => ({
        sql: 'INSERT OR REPLACE INTO settings (account_id, key, value) VALUES (?, ?, ?)',
        args: [accountId, s.key, s.value],
      })), 'write');
    }

    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
