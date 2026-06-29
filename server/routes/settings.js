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

router.get('/export', async (req, res, next) => {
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

router.post('/import', async (req, res, next) => {
  try {
    const accountId = req.user.account_id;
    const { clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, settings } = req.body;

    // Only this account's rows are wiped and replaced - other tenants' data is untouched.
    await db.batch([
      { sql: 'DELETE FROM invoice_items WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM report_tasks WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM attachments WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM invoices WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM time_entries WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM daily_reports WHERE account_id = ?', args: [accountId] },
      { sql: 'DELETE FROM clients WHERE account_id = ?', args: [accountId] },
    ], 'write');

    // Ids are never reused from the export - every row gets a fresh id on import, with foreign
    // keys remapped accordingly. Ids are a shared sequence across all accounts, so re-inserting
    // an exported row under its original id could collide with - and overwrite - a different
    // tenant's unrelated row that happens to share that id.
    const clientIdMap = new Map();
    for (const c of clients || []) {
      const result = await db.execute({
        sql: 'INSERT INTO clients (account_id, name, contract_type, rate, status, address, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, c.name, c.contract_type, c.rate, c.status, c.address, c.notes, c.created_at],
      });
      clientIdMap.set(c.id, Number(result.lastInsertRowid));
    }

    const reportIdMap = new Map();
    for (const r of daily_reports || []) {
      const result = await db.execute({
        sql: 'INSERT INTO daily_reports (account_id, date, client_id, summary, blockers, total_hours, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, r.date, clientIdMap.get(r.client_id) ?? null, r.summary, r.blockers, r.total_hours, r.created_at],
      });
      reportIdMap.set(r.id, Number(result.lastInsertRowid));
    }

    const reportTaskInserts = (report_tasks || []).filter(t => reportIdMap.has(t.report_id));
    if (reportTaskInserts.length > 0) {
      await db.batch(reportTaskInserts.map(t => ({
        sql: 'INSERT INTO report_tasks (account_id, report_id, description, hours) VALUES (?, ?, ?, ?)',
        args: [accountId, reportIdMap.get(t.report_id), t.description, t.hours],
      })), 'write');
    }

    const timeEntryIdMap = new Map();
    for (const t of time_entries || []) {
      const result = await db.execute({
        sql: 'INSERT INTO time_entries (account_id, client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, clientIdMap.get(t.client_id) ?? null, t.project, t.task, t.date, t.start_time, t.end_time, t.hours, t.rate, t.amount, t.status, t.notes, t.created_at],
      });
      timeEntryIdMap.set(t.id, Number(result.lastInsertRowid));
    }

    const invoiceIdMap = new Map();
    for (const i of invoices || []) {
      const result = await db.execute({
        sql: 'INSERT INTO invoices (account_id, client_id, invoice_number, date_sent, due_date, hours_billed, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, clientIdMap.get(i.client_id) ?? null, i.invoice_number, i.date_sent, i.due_date, i.hours_billed, i.subtotal, i.tax_rate, i.tax_amount, i.total, i.paid, i.balance, i.status, i.notes, i.created_at],
      });
      invoiceIdMap.set(i.id, Number(result.lastInsertRowid));
    }

    const invoiceItemInserts = (invoice_items || []).filter(item => invoiceIdMap.has(item.invoice_id));
    if (invoiceItemInserts.length > 0) {
      await db.batch(invoiceItemInserts.map(item => ({
        sql: 'INSERT INTO invoice_items (account_id, invoice_id, time_entry_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [accountId, invoiceIdMap.get(item.invoice_id), timeEntryIdMap.get(item.time_entry_id) ?? null, item.description, item.hours, item.rate, item.amount],
      })), 'write');
    }

    const settingsInserts = (settings || []).filter(s => !s.key.endsWith('_password'));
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
