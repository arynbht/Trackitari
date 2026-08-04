const express = require('express');
const { z } = require('zod');
const router = express.Router();
const { db } = require('../db/database');

const recurringSchema = z.object({
  client_id: z.number().int().nullable().default(null),
  frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']).default('monthly'),
  next_run_date: z.string().min(1),
  template_items: z.array(z.object({
    description: z.string(),
    hours: z.number().default(0),
    rate: z.number().default(0),
    amount: z.number().default(0),
  })).default([]),
  notes: z.string().default(''),
  tax_rate: z.number().min(0).default(0),
  status: z.enum(['active', 'paused']).default('active'),
});

// GET /api/recurring
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.execute({
      sql: `SELECT r.*, c.name as client_name FROM recurring_invoices r
            LEFT JOIN clients c ON r.client_id = c.id
            WHERE r.account_id = ? ORDER BY r.created_at DESC`,
      args: [req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/recurring
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const parsed = recurringSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const { client_id, frequency, next_run_date, template_items, notes, tax_rate, status } = parsed.data;

    const result = await db.execute({
      sql: `INSERT INTO recurring_invoices (account_id, client_id, frequency, next_run_date, template_items, notes, tax_rate, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, client_id, frequency, next_run_date, JSON.stringify(template_items), notes, tax_rate, status],
    });
    const { rows: [row] } = await db.execute({
      sql: 'SELECT r.*, c.name as client_name FROM recurring_invoices r LEFT JOIN clients c ON r.client_id = c.id WHERE r.id = ?',
      args: [Number(result.lastInsertRowid)],
    });
    res.status(201).json(row);
  } catch (err) { next(err); }
});

// PUT /api/recurring/:id
router.put('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM recurring_invoices WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const parsed = recurringSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const d = parsed.data;

    await db.execute({
      sql: `UPDATE recurring_invoices SET client_id=?, frequency=?, next_run_date=?, template_items=?, notes=?, tax_rate=?, status=? WHERE id=?`,
      args: [
        d.client_id !== undefined ? d.client_id : existing.client_id,
        d.frequency ?? existing.frequency,
        d.next_run_date ?? existing.next_run_date,
        d.template_items ? JSON.stringify(d.template_items) : existing.template_items,
        d.notes ?? existing.notes,
        d.tax_rate ?? existing.tax_rate,
        d.status ?? existing.status,
        req.params.id,
      ],
    });
    const { rows: [row] } = await db.execute({
      sql: 'SELECT r.*, c.name as client_name FROM recurring_invoices r LEFT JOIN clients c ON r.client_id = c.id WHERE r.id = ?',
      args: [req.params.id],
    });
    res.json(row);
  } catch (err) { next(err); }
});

// DELETE /api/recurring/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    await db.execute({
      sql: 'DELETE FROM recurring_invoices WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
