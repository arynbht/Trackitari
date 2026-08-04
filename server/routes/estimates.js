const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const router = express.Router();
const { db } = require('../db/database');
const { logActivity } = require('../services/activityLog');

const estimateSchema = z.object({
  client_id: z.number().int().nullable().default(null),
  estimate_number: z.string().min(1),
  date: z.string().default(''),
  valid_until: z.string().default(''),
  subtotal: z.number().default(0),
  tax_rate: z.number().default(0),
  tax_amount: z.number().default(0),
  total: z.number().default(0),
  status: z.enum(['Draft', 'Sent', 'Approved', 'Declined']).default('Draft'),
  notes: z.string().default(''),
  items: z.array(z.object({
    description: z.string(),
    hours: z.number().default(0),
    rate: z.number().default(0),
    amount: z.number().default(0),
  })).default([]),
});

// GET /api/estimates/next-number
router.get('/next-number', async (req, res, next) => {
  try {
    const prefix = 'EST-';
    const { rows: [last] } = await db.execute({ sql: 'SELECT estimate_number FROM estimates WHERE account_id = ? ORDER BY id DESC LIMIT 1', args: [req.user.account_id] });
    let nextNum = 1;
    if (last) {
      const parsed = parseInt(last.estimate_number.replace(prefix, ''), 10);
      if (!isNaN(parsed)) nextNum = parsed + 1;
    }
    res.json({ number: `${prefix}${String(nextNum).padStart(4, '0')}` });
  } catch (err) { next(err); }
});

// GET /api/estimates
router.get('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { rows } = await db.execute({
      sql: `SELECT e.*, c.name as client_name FROM estimates e
            LEFT JOIN clients c ON e.client_id = c.id
            WHERE e.account_id = ? ORDER BY e.created_at DESC`,
      args: [req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// GET /api/estimates/:id
router.get('/:id', async (req, res, next) => {
  try {
    const { rows: [estimate] } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, c.address as client_address
            FROM estimates e LEFT JOIN clients c ON e.client_id = c.id
            WHERE e.id = ? AND e.account_id = ?`,
      args: [req.params.id, req.user.account_id],
    });
    if (!estimate) return res.status(404).json({ error: 'Not found' });
    const { rows: items } = await db.execute({ sql: 'SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC', args: [req.params.id] });
    res.json({ ...estimate, items });
  } catch (err) { next(err); }
});

// POST /api/estimates
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const parsed = estimateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const { client_id, estimate_number, date, valid_until, subtotal, tax_rate, tax_amount, total, status, notes, items } = parsed.data;

    const result = await db.execute({
      sql: `INSERT INTO estimates (account_id, client_id, estimate_number, date, valid_until, subtotal, tax_rate, tax_amount, total, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, client_id, estimate_number, date, valid_until,
        Math.round(subtotal * 100), tax_rate, Math.round(tax_amount * 100), Math.round(total * 100), status, notes],
    });
    const estimateId = Number(result.lastInsertRowid);

    if (items.length > 0) {
      await db.batch(items.map(item => ({
        sql: 'INSERT INTO estimate_items (account_id, estimate_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?)',
        args: [req.user.account_id, estimateId, item.description, item.hours, Math.round(item.rate * 100), Math.round(item.amount * 100)],
      })), 'write');
    }

    logActivity(req.user.account_id, req.user.user_id, 'estimate.created', 'estimate', estimateId, { estimate_number });
    const { rows: [estimate] } = await db.execute({ sql: 'SELECT * FROM estimates WHERE id = ?', args: [estimateId] });
    const { rows: savedItems } = await db.execute({ sql: 'SELECT * FROM estimate_items WHERE estimate_id = ?', args: [estimateId] });
    res.status(201).json({ ...estimate, items: savedItems });
  } catch (err) { next(err); }
});

// PUT /api/estimates/:id
router.put('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM estimates WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const { client_id, estimate_number, date, valid_until, subtotal, tax_rate, tax_amount, total, status, notes, items } = req.body;

    await db.execute({
      sql: `UPDATE estimates SET client_id=?, estimate_number=?, date=?, valid_until=?, subtotal=?, tax_rate=?, tax_amount=?, total=?, status=?, notes=? WHERE id=?`,
      args: [
        client_id !== undefined ? (client_id || null) : existing.client_id,
        estimate_number ?? existing.estimate_number,
        date ?? existing.date, valid_until ?? existing.valid_until,
        subtotal !== undefined ? Math.round(subtotal * 100) : existing.subtotal,
        tax_rate ?? existing.tax_rate,
        tax_amount !== undefined ? Math.round(tax_amount * 100) : existing.tax_amount,
        total !== undefined ? Math.round(total * 100) : existing.total,
        status ?? existing.status, notes ?? existing.notes,
        req.params.id,
      ],
    });

    if (items !== undefined) {
      await db.execute({ sql: 'DELETE FROM estimate_items WHERE estimate_id = ?', args: [req.params.id] });
      if (items.length > 0) {
        await db.batch(items.map(item => ({
          sql: 'INSERT INTO estimate_items (account_id, estimate_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?)',
          args: [req.user.account_id, req.params.id, item.description, item.hours || 0, Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100)],
        })), 'write');
      }
    }

    const { rows: [estimate] } = await db.execute({ sql: 'SELECT e.*, c.name as client_name FROM estimates e LEFT JOIN clients c ON e.client_id = c.id WHERE e.id = ?', args: [req.params.id] });
    const { rows: savedItems } = await db.execute({ sql: 'SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC', args: [req.params.id] });
    res.json({ ...estimate, items: savedItems });
  } catch (err) { next(err); }
});

// POST /api/estimates/:id/share-link
router.post('/:id/share-link', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { rows: [est] } = await db.execute({ sql: 'SELECT id FROM estimates WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!est) return res.status(404).json({ error: 'Not found' });
    const token = crypto.randomBytes(24).toString('hex');
    await db.execute({ sql: 'UPDATE estimates SET share_token = ?, status = ? WHERE id = ?', args: [token, 'Sent', req.params.id] });
    logActivity(req.user.account_id, req.user.user_id, 'estimate.sent', 'estimate', Number(req.params.id), {});
    res.json({ token });
  } catch (err) { next(err); }
});

// POST /api/estimates/:id/convert — convert approved estimate to invoice
router.post('/:id/convert', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { rows: [est] } = await db.execute({
      sql: 'SELECT e.*, c.name as client_name FROM estimates e LEFT JOIN clients c ON e.client_id = c.id WHERE e.id = ? AND e.account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!est) return res.status(404).json({ error: 'Not found' });

    const { rows: [prefixRow] } = await db.execute({ sql: "SELECT value FROM settings WHERE key = 'invoice_prefix' AND account_id = ?", args: [req.user.account_id] });
    const prefix = prefixRow?.value || 'INV-';
    const { rows: [last] } = await db.execute({ sql: 'SELECT invoice_number FROM invoices WHERE account_id = ? ORDER BY id DESC LIMIT 1', args: [req.user.account_id] });
    let nextNum = 1;
    if (last) {
      const parsed = parseInt(last.invoice_number.replace(prefix, ''), 10);
      if (!isNaN(parsed)) nextNum = parsed + 1;
    }
    const invoiceNumber = `${prefix}${String(nextNum).padStart(4, '0')}`;
    const today = new Date().toISOString().split('T')[0];

    const invResult = await db.execute({
      sql: `INSERT INTO invoices (account_id, client_id, invoice_number, date_sent, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Draft', ?)`,
      args: [req.user.account_id, est.client_id, invoiceNumber, today, est.subtotal, est.tax_rate, est.tax_amount, est.total, est.total, est.notes],
    });
    const invoiceId = Number(invResult.lastInsertRowid);

    const { rows: items } = await db.execute({ sql: 'SELECT * FROM estimate_items WHERE estimate_id = ?', args: [est.id] });
    if (items.length > 0) {
      await db.batch(items.map(item => ({
        sql: 'INSERT INTO invoice_items (account_id, invoice_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?)',
        args: [req.user.account_id, invoiceId, item.description, item.hours, item.rate, item.amount],
      })), 'write');
    }

    await db.execute({ sql: 'UPDATE estimates SET converted_invoice_id = ? WHERE id = ?', args: [invoiceId, est.id] });
    logActivity(req.user.account_id, req.user.user_id, 'estimate.converted', 'estimate', Number(req.params.id), { invoice_id: invoiceId });
    res.json({ success: true, invoice_id: invoiceId, invoice_number: invoiceNumber });
  } catch (err) { next(err); }
});

// DELETE /api/estimates/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    await db.execute({ sql: 'DELETE FROM estimates WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
