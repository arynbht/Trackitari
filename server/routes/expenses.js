const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { db } = require('../db/database');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const CATEGORIES = ['Travel', 'Meals', 'Software', 'Hardware', 'Office', 'Marketing', 'Utilities', 'Mileage', 'Other'];

const expenseSchema = z.object({
  client_id: z.coerce.number().int().nullable().optional(),
  project_id: z.coerce.number().int().nullable().optional(),
  category: z.enum(CATEGORIES).default('Other'),
  amount: z.coerce.number().int().min(0).optional(),
  date: z.string().min(1, 'Date is required'),
  billable: z.coerce.number().int().min(0).max(1).default(0),
  notes: z.string().default(''),
  mileage_distance: z.coerce.number().nullable().optional(),
  mileage_rate: z.coerce.number().nullable().optional(),
});

async function saveReceipt(file) {
  if (!file) return { receipt_url: '', receipt_filename: '' };
  try {
    const { put } = await import('@vercel/blob');
    const blob = await put(`receipts/${Date.now()}-${file.originalname}`, file.buffer, {
      access: 'public',
      contentType: file.mimetype,
    });
    return { receipt_url: blob.url, receipt_filename: file.originalname };
  } catch {
    return { receipt_url: '', receipt_filename: file.originalname };
  }
}

function computeAmount(parsed) {
  if (parsed.category === 'Mileage' && parsed.mileage_distance != null && parsed.mileage_rate != null) {
    return Math.round(parsed.mileage_distance * parsed.mileage_rate);
  }
  return parsed.amount ?? 0;
}

router.get('/', async (req, res, next) => {
  try {
    const { client_id, project_id, billable, date_from, date_to } = req.query;
    let where = 'WHERE e.account_id = ?';
    const args = [req.user.account_id];

    if (req.user.role === 'member') { where += ' AND e.user_id = ?'; args.push(req.user.user_id); }
    if (client_id) { where += ' AND e.client_id = ?'; args.push(client_id); }
    if (project_id) { where += ' AND e.project_id = ?'; args.push(project_id); }
    if (billable !== undefined) { where += ' AND e.billable = ?'; args.push(Number(billable)); }
    if (date_from) { where += ' AND e.date >= ?'; args.push(date_from); }
    if (date_to) { where += ' AND e.date <= ?'; args.push(date_to); }

    const { rows } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, p.name as project_name, u.name as user_name
            FROM expenses e
            LEFT JOIN clients c ON e.client_id = c.id
            LEFT JOIN projects p ON e.project_id = p.id
            LEFT JOIN users u ON e.user_id = u.id
            ${where} ORDER BY e.date DESC, e.created_at DESC`,
      args,
    });
    const { rows: [totals] } = await db.execute({
      sql: `SELECT COALESCE(SUM(amount), 0) as total_amount FROM expenses e ${where}`,
      args,
    });
    res.json({ expenses: rows, totals });
  } catch (err) { next(err); }
});

router.get('/uninvoiced', async (req, res, next) => {
  try {
    const { client_id, date_from, date_to } = req.query;
    let where = 'WHERE e.account_id = ? AND e.billable = 1 AND e.invoice_id IS NULL';
    const args = [req.user.account_id];

    if (client_id) { where += ' AND e.client_id = ?'; args.push(client_id); }
    if (date_from) { where += ' AND e.date >= ?'; args.push(date_from); }
    if (date_to) { where += ' AND e.date <= ?'; args.push(date_to); }

    const { rows } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, p.name as project_name
            FROM expenses e
            LEFT JOIN clients c ON e.client_id = c.id
            LEFT JOIN projects p ON e.project_id = p.id
            ${where} ORDER BY e.date DESC`,
      args,
    });
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', upload.single('receipt'), async (req, res, next) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const { client_id, project_id, category, date, billable, notes, mileage_distance, mileage_rate } = parsed.data;
  const amount = computeAmount(parsed.data);

  try {
    const { receipt_url, receipt_filename } = await saveReceipt(req.file);
    const result = await db.execute({
      sql: `INSERT INTO expenses (account_id, user_id, client_id, project_id, category, amount, date, billable, notes, receipt_url, receipt_filename, mileage_distance, mileage_rate)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, req.user.user_id, client_id ?? null, project_id ?? null, category, amount, date, billable, notes, receipt_url, receipt_filename, mileage_distance ?? null, mileage_rate ?? null],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [expense] } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, p.name as project_name FROM expenses e
            LEFT JOIN clients c ON e.client_id = c.id LEFT JOIN projects p ON e.project_id = p.id WHERE e.id = ?`,
      args: [id],
    });
    res.status(201).json(expense);
  } catch (err) { next(err); }
});

router.put('/:id', upload.single('receipt'), async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM expenses WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const parsed = expenseSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
    const d = parsed.data;

    let receipt_url = existing.receipt_url;
    let receipt_filename = existing.receipt_filename;
    if (req.file) {
      const saved = await saveReceipt(req.file);
      receipt_url = saved.receipt_url;
      receipt_filename = saved.receipt_filename;
    }

    const effectiveCategory = d.category ?? existing.category;
    const effectiveMileageDistance = 'mileage_distance' in d ? d.mileage_distance : existing.mileage_distance;
    const effectiveMileageRate = 'mileage_rate' in d ? d.mileage_rate : existing.mileage_rate;
    let effectiveAmount;
    if (effectiveCategory === 'Mileage' && effectiveMileageDistance != null && effectiveMileageRate != null) {
      effectiveAmount = Math.round(effectiveMileageDistance * effectiveMileageRate);
    } else {
      effectiveAmount = 'amount' in d ? (d.amount ?? existing.amount) : existing.amount;
    }

    await db.execute({
      sql: `UPDATE expenses SET client_id = ?, project_id = ?, category = ?, amount = ?, date = ?,
            billable = ?, notes = ?, receipt_url = ?, receipt_filename = ?, mileage_distance = ?, mileage_rate = ? WHERE id = ?`,
      args: [
        'client_id' in d ? (d.client_id ?? null) : existing.client_id,
        'project_id' in d ? (d.project_id ?? null) : existing.project_id,
        effectiveCategory, effectiveAmount,
        d.date ?? existing.date,
        d.billable ?? existing.billable,
        d.notes ?? existing.notes,
        receipt_url, receipt_filename,
        effectiveMileageDistance ?? null,
        effectiveMileageRate ?? null,
        req.params.id,
      ],
    });

    const { rows: [expense] } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, p.name as project_name FROM expenses e
            LEFT JOIN clients c ON e.client_id = c.id LEFT JOIN projects p ON e.project_id = p.id WHERE e.id = ?`,
      args: [req.params.id],
    });
    res.json(expense);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT user_id FROM expenses WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    await db.execute({ sql: 'DELETE FROM expenses WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
