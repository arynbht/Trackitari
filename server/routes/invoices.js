const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { put } = require('@vercel/blob');
const { db } = require('../db/database');
const { generateInvoicePDFBuffer } = require('../services/pdfService');

router.get('/next-number', async (req, res, next) => {
  try {
    const { rows: [prefixRow] } = await db.execute({ sql: "SELECT value FROM settings WHERE key = 'invoice_prefix' AND account_id = ?", args: [req.user.account_id] });
    const prefix = prefixRow?.value || 'INV-';
    const { rows: [last] } = await db.execute({ sql: 'SELECT invoice_number FROM invoices WHERE account_id = ? ORDER BY id DESC LIMIT 1', args: [req.user.account_id] });
    let nextNum = 1;
    if (last) {
      const parsed = parseInt(last.invoice_number.replace(prefix, ''), 10);
      if (!isNaN(parsed)) nextNum = parsed + 1;
    }
    res.json({ number: `${prefix}${String(nextNum).padStart(4, '0')}` });
  } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    await db.execute({
      sql: `UPDATE invoices SET status = 'Overdue' WHERE account_id = ? AND status = 'Sent' AND due_date < ? AND due_date != ''`,
      args: [req.user.account_id, todayStr],
    });
    const { rows: invoices } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.account_id = ? ORDER BY i.created_at DESC`,
      args: [req.user.account_id],
    });
    res.json(invoices);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows: [invoice] } = await db.execute({
      sql: `SELECT i.*, c.name as client_name, c.address as client_address FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.id = ? AND i.account_id = ?`,
      args: [req.params.id, req.user.account_id],
    });
    if (!invoice) return res.status(404).json({ error: 'Not found' });

    const { rows: items } = await db.execute({
      sql: `SELECT ii.*, te.date as entry_date, te.project as entry_project FROM invoice_items ii LEFT JOIN time_entries te ON ii.time_entry_id = te.id WHERE ii.invoice_id = ? ORDER BY te.date ASC, ii.id ASC`,
      args: [req.params.id],
    });
    const { rows: attachments } = await db.execute({ sql: 'SELECT * FROM attachments WHERE invoice_id = ?', args: [req.params.id] });
    res.json({ ...invoice, items, attachments });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const {
      client_id, invoice_number, date_sent = '', due_date = '',
      hours_billed = 0, subtotal = 0, tax_rate = 0, tax_amount = 0,
      total = 0, paid = 0, status = 'Draft', notes = '', items = [],
    } = req.body;

    const subtotalCents = Math.round(subtotal * 100);
    const taxCents = Math.round(tax_amount * 100);
    const totalCents = Math.round(total * 100);
    const paidCents = Math.round(paid * 100);
    const balance = totalCents - paidCents;

    const result = await db.execute({
      sql: `INSERT INTO invoices (account_id, client_id, invoice_number, date_sent, due_date, hours_billed, subtotal, tax_rate, tax_amount, total, paid, balance, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, client_id || null, invoice_number, date_sent, due_date, hours_billed, subtotalCents, tax_rate, taxCents, totalCents, paidCents, balance, status, notes],
    });
    const invoiceId = Number(result.lastInsertRowid);

    if (items.length > 0) {
      await db.batch(items.map(item => ({
        sql: 'INSERT INTO invoice_items (account_id, invoice_id, time_entry_id, expense_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [req.user.account_id, invoiceId, item.time_entry_id || null, item.expense_id || null, item.description, item.hours || 0, Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100)],
      })), 'write');

      const expenseIds = items.map(i => i.expense_id).filter(Boolean);
      if (expenseIds.length > 0) {
        const placeholders = expenseIds.map(() => '?').join(',');
        await db.execute({
          sql: `UPDATE expenses SET invoice_id = ? WHERE id IN (${placeholders}) AND account_id = ?`,
          args: [invoiceId, ...expenseIds, req.user.account_id],
        });
      }
    }

    const { rows: [invoice] } = await db.execute({ sql: 'SELECT * FROM invoices WHERE id = ?', args: [invoiceId] });
    const { rows: savedItems } = await db.execute({ sql: 'SELECT * FROM invoice_items WHERE invoice_id = ?', args: [invoiceId] });
    res.status(201).json({ ...invoice, items: savedItems });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM invoices WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const {
      client_id, invoice_number, date_sent, due_date, hours_billed,
      subtotal, tax_rate, tax_amount, total, paid, status, notes, items,
    } = req.body;

    const subtotalCents = subtotal !== undefined ? Math.round(subtotal * 100) : existing.subtotal;
    const taxCents = tax_amount !== undefined ? Math.round(tax_amount * 100) : existing.tax_amount;
    const totalCents = total !== undefined ? Math.round(total * 100) : existing.total;
    const paidCents = paid !== undefined ? Math.round(paid * 100) : existing.paid;
    const balance = totalCents - paidCents;

    await db.execute({
      sql: `UPDATE invoices SET client_id=?, invoice_number=?, date_sent=?, due_date=?, hours_billed=?, subtotal=?, tax_rate=?, tax_amount=?, total=?, paid=?, balance=?, status=?, notes=? WHERE id=?`,
      args: [
        client_id !== undefined ? (client_id || null) : existing.client_id,
        invoice_number ?? existing.invoice_number,
        date_sent ?? existing.date_sent,
        due_date ?? existing.due_date,
        hours_billed ?? existing.hours_billed,
        subtotalCents, tax_rate ?? existing.tax_rate, taxCents, totalCents, paidCents, balance,
        status ?? existing.status, notes ?? existing.notes,
        req.params.id,
      ],
    });

    if (items !== undefined) {
      await db.execute({ sql: 'DELETE FROM invoice_items WHERE invoice_id = ?', args: [req.params.id] });
      if (items.length > 0) {
        await db.batch(items.map(item => ({
          sql: 'INSERT INTO invoice_items (account_id, invoice_id, time_entry_id, expense_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          args: [req.user.account_id, req.params.id, item.time_entry_id || null, item.expense_id || null, item.description, item.hours || 0, Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100)],
        })), 'write');
      }
    }

    const { rows: [invoice] } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.id = ?`,
      args: [req.params.id],
    });
    const { rows: savedItems } = await db.execute({ sql: 'SELECT * FROM invoice_items WHERE invoice_id = ?', args: [req.params.id] });
    res.json({ ...invoice, items: savedItems });
  } catch (err) { next(err); }
});

router.post('/:id/generate-pdf', async (req, res, next) => {
  try {
    const { rows: [invoice] } = await db.execute({
      sql: `SELECT i.*, c.name as client_name, c.address as client_address FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.id = ? AND i.account_id = ?`,
      args: [req.params.id, req.user.account_id],
    });
    if (!invoice) return res.status(404).json({ error: 'Not found' });

    const { rows: items } = await db.execute({
      sql: `SELECT ii.*, te.date as entry_date, te.project as entry_project FROM invoice_items ii LEFT JOIN time_entries te ON ii.time_entry_id = te.id WHERE ii.invoice_id = ? ORDER BY te.date ASC, ii.id ASC`,
      args: [req.params.id],
    });
    const { rows: settingsRows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [req.user.account_id] });
    const settings = Object.fromEntries(settingsRows.map(r => [r.key, r.value]));

    const pdfBuffer = await generateInvoicePDFBuffer({ invoice, items, settings });
    const filename = `${invoice.invoice_number}.pdf`;

    const blob = await put(filename, pdfBuffer, {
      access: 'public',
      contentType: 'application/pdf',
    });

    await db.execute({
      sql: `INSERT OR REPLACE INTO attachments (account_id, invoice_id, filename, filepath, filetype, size) VALUES (?, ?, ?, ?, 'application/pdf', ?)`,
      args: [req.user.account_id, invoice.id, filename, blob.url, pdfBuffer.length],
    });

    res.json({ success: true, url: blob.url, filepath: blob.url, filename });
  } catch (err) { next(err); }
});

router.post('/:id/share-link', async (req, res, next) => {
  try {
    const { rows: [invoice] } = await db.execute({ sql: 'SELECT id FROM invoices WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!invoice) return res.status(404).json({ error: 'Not found' });

    const token = crypto.randomBytes(24).toString('hex');
    await db.execute({ sql: 'UPDATE invoices SET share_token = ? WHERE id = ?', args: [token, req.params.id] });
    res.json({ token });
  } catch (err) { next(err); }
});

router.delete('/:id/share-link', async (req, res, next) => {
  try {
    await db.execute({ sql: 'UPDATE invoices SET share_token = NULL WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({ sql: 'DELETE FROM invoices WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
