const express = require('express');
const { z } = require('zod');
const router = express.Router();
const { db } = require('../db/database');
const { dispatchSlack } = require('../services/webhookDispatcher');

const paymentSchema = z.object({
  invoice_id: z.number().int().positive(),
  amount: z.number().positive(),
  payment_date: z.string().min(1),
  method: z.string().default('Manual'),
  notes: z.string().default(''),
});

async function syncInvoicePaid(invoiceId) {
  const { rows: [inv] } = await db.execute({ sql: 'SELECT * FROM invoices WHERE id = ?', args: [invoiceId] });
  if (!inv) return;
  const { rows: pmts } = await db.execute({ sql: 'SELECT SUM(amount) as total FROM invoice_payments WHERE invoice_id = ?', args: [invoiceId] });
  const paid = Number(pmts[0]?.total || 0);
  const total = Number(inv.total);
  const balance = Math.max(0, total - paid);
  const status = paid >= total ? 'Paid' : (inv.status === 'Paid' ? 'Sent' : inv.status);
  await db.execute({
    sql: 'UPDATE invoices SET paid = ?, balance = ?, status = ? WHERE id = ?',
    args: [paid, balance, status, invoiceId],
  });
  return { paid, balance, status };
}

// GET /api/payments?invoice_id=X
router.get('/', async (req, res, next) => {
  try {
    const { invoice_id } = req.query;
    if (!invoice_id) return res.status(400).json({ error: 'invoice_id required' });

    const { rows: [inv] } = await db.execute({
      sql: 'SELECT id FROM invoices WHERE id = ? AND account_id = ?',
      args: [invoice_id, req.user.account_id],
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const { rows: payments } = await db.execute({
      sql: 'SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY payment_date DESC',
      args: [invoice_id],
    });
    res.json(payments);
  } catch (err) { next(err); }
});

// POST /api/payments
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const parsed = paymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const { invoice_id, amount, payment_date, method, notes } = parsed.data;

    const { rows: [inv] } = await db.execute({
      sql: 'SELECT * FROM invoices WHERE id = ? AND account_id = ?',
      args: [invoice_id, req.user.account_id],
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const amountCents = Math.round(amount * 100);
    const result = await db.execute({
      sql: 'INSERT INTO invoice_payments (account_id, invoice_id, amount, payment_date, method, notes) VALUES (?, ?, ?, ?, ?, ?)',
      args: [req.user.account_id, invoice_id, amountCents, payment_date, method, notes],
    });

    const updated = await syncInvoicePaid(invoice_id);
    if (updated?.status === 'Paid') {
      dispatchSlack(req.user.account_id, `Invoice ${inv.invoice_number} has been marked paid.`).catch(() => {});
    }

    const { rows: [payment] } = await db.execute({ sql: 'SELECT * FROM invoice_payments WHERE id = ?', args: [Number(result.lastInsertRowid)] });
    res.status(201).json({ payment, invoice: updated });
  } catch (err) { next(err); }
});

// DELETE /api/payments/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { rows: [pmt] } = await db.execute({
      sql: 'SELECT * FROM invoice_payments WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!pmt) return res.status(404).json({ error: 'Not found' });
    await db.execute({ sql: 'DELETE FROM invoice_payments WHERE id = ?', args: [req.params.id] });
    const updated = await syncInvoicePaid(pmt.invoice_id);
    res.json({ success: true, invoice: updated });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.syncInvoicePaid = syncInvoicePaid;
