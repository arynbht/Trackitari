const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

const ALLOWED_KEYS = ['slack_webhook_url', 'outbound_webhook_url', 'quickbooks_company_id'];

// GET /api/integrations
router.get('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { rows } = await db.execute({
      sql: 'SELECT key, value FROM integrations WHERE account_id = ?',
      args: [req.user.account_id],
    });
    const result = Object.fromEntries(rows.map(r => [r.key, r.value]));
    res.json(result);
  } catch (err) { next(err); }
});

// PUT /api/integrations — upsert all provided keys
router.put('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const updates = Object.entries(req.body).filter(([k]) => ALLOWED_KEYS.includes(k));
    if (updates.length === 0) return res.json({ success: true });

    await db.batch(updates.map(([key, value]) => ({
      sql: `INSERT INTO integrations (account_id, key, value) VALUES (?, ?, ?)
            ON CONFLICT(account_id, key) DO UPDATE SET value = excluded.value`,
      args: [req.user.account_id, key, String(value)],
    })), 'write');

    res.json({ success: true });
  } catch (err) { next(err); }
});

// POST /api/integrations/test-slack
router.post('/test-slack', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { rows: [row] } = await db.execute({
      sql: "SELECT value FROM integrations WHERE account_id = ? AND key = 'slack_webhook_url'",
      args: [req.user.account_id],
    });
    if (!row?.value) return res.status(400).json({ error: 'No Slack webhook URL configured' });

    await fetch(row.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'InvoiceOS Slack integration is working!' }),
    });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// GET /api/integrations/export/csv?type=quickbooks|xero|generic
router.get('/export/csv', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const type = req.query.type || 'generic';

    const { rows: entries } = await db.execute({
      sql: `SELECT te.date, te.hours, te.amount, te.notes, te.project, te.status,
              c.name as client_name, u.name as user_name
            FROM time_entries te
            LEFT JOIN clients c ON te.client_id = c.id
            LEFT JOIN users u ON te.user_id = u.id
            WHERE te.account_id = ?
            ORDER BY te.date DESC`,
      args: [req.user.account_id],
    });

    let header, rows;
    if (type === 'quickbooks') {
      header = 'Date,Customer,Service Date,Description,Qty,Unit Price,Amount';
      rows = entries.map(e =>
        [e.date, `"${e.client_name || ''}"`, e.date, `"${e.notes || e.project || ''}"`, e.hours, ((Number(e.amount) / e.hours) / 100).toFixed(2), (Number(e.amount) / 100).toFixed(2)].join(',')
      );
    } else if (type === 'xero') {
      header = 'ContactName,InvoiceDate,DueDate,Description,Quantity,UnitAmount,AccountCode,TaxType';
      rows = entries.map(e =>
        [`"${e.client_name || ''}"`, e.date, e.date, `"${e.notes || ''}"`, e.hours, (Number(e.amount) / 100 / (e.hours || 1)).toFixed(2), '200', 'NONE'].join(',')
      );
    } else {
      header = 'Date,User,Client,Project,Hours,Amount,Status,Notes';
      rows = entries.map(e =>
        [e.date, `"${e.user_name || ''}"`, `"${e.client_name || ''}"`, `"${e.project || ''}"`, e.hours, (Number(e.amount) / 100).toFixed(2), e.status, `"${e.notes || ''}"`].join(',')
      );
    }

    const csv = [header, ...rows].join('\n');
    res.set('Content-Type', 'text/csv');
    res.set('Content-Disposition', `attachment; filename="invoiceos-export-${type}.csv"`);
    res.send(csv);
  } catch (err) { next(err); }
});

module.exports = router;
