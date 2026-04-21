const express = require('express');
const router = express.Router();
const path = require('path');
const { getDb } = require('../db/database');
const { generateInvoicePDF } = require('../services/pdfService');

router.get('/next-number', (req, res) => {
  const db = getDb();
  const prefix = (db.prepare("SELECT value FROM settings WHERE key = 'invoice_prefix'").get() || {}).value || 'INV-';
  const last = db.prepare("SELECT invoice_number FROM invoices ORDER BY id DESC LIMIT 1").get();
  let nextNum = 1;
  if (last) {
    const match = last.invoice_number.replace(prefix, '');
    const parsed = parseInt(match, 10);
    if (!isNaN(parsed)) nextNum = parsed + 1;
  }
  res.json({ number: `${prefix}${String(nextNum).padStart(4, '0')}` });
});

router.get('/', (req, res) => {
  const db = getDb();
  const todayStr = new Date().toISOString().split('T')[0];
  db.prepare(`UPDATE invoices SET status = 'Overdue' WHERE status = 'Sent' AND due_date < ? AND due_date != ''`).run(todayStr);

  const invoices = db.prepare(`
    SELECT i.*, c.name as client_name
    FROM invoices i LEFT JOIN clients c ON i.client_id = c.id
    ORDER BY i.created_at DESC
  `).all();
  res.json(invoices);
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const invoice = db.prepare(`
    SELECT i.*, c.name as client_name, c.address as client_address
    FROM invoices i LEFT JOIN clients c ON i.client_id = c.id
    WHERE i.id = ?
  `).get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Not found' });

  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(req.params.id);
  const attachments = db.prepare('SELECT * FROM attachments WHERE invoice_id = ?').all(req.params.id);
  res.json({ ...invoice, items, attachments });
});

router.post('/', (req, res) => {
  const db = getDb();
  const {
    client_id, invoice_number, date_sent = '', due_date = '',
    hours_billed = 0, subtotal = 0, tax_rate = 0, tax_amount = 0,
    total = 0, paid = 0, status = 'Draft', notes = '', items = []
  } = req.body;

  const subtotalCents = Math.round(subtotal * 100);
  const taxCents = Math.round(tax_amount * 100);
  const totalCents = Math.round(total * 100);
  const paidCents = Math.round(paid * 100);
  const balance = totalCents - paidCents;

  const result = db.prepare(`
    INSERT INTO invoices (client_id, invoice_number, date_sent, due_date, hours_billed,
      subtotal, tax_rate, tax_amount, total, paid, balance, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(client_id || null, invoice_number, date_sent, due_date, hours_billed,
    subtotalCents, tax_rate, taxCents, totalCents, paidCents, balance, status, notes);

  const invoiceId = result.lastInsertRowid;

  const insertItem = db.prepare(`
    INSERT INTO invoice_items (invoice_id, time_entry_id, description, hours, rate, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertItems = db.transaction((items) => items.forEach(item =>
    insertItem.run(invoiceId, item.time_entry_id || null, item.description, item.hours || 0,
      Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100))
  ));
  insertItems(items);

  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  const savedItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(invoiceId);
  res.status(201).json({ ...invoice, items: savedItems });
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const {
    client_id, invoice_number, date_sent, due_date, hours_billed,
    subtotal, tax_rate, tax_amount, total, paid, status, notes, items
  } = req.body;

  const subtotalCents = subtotal !== undefined ? Math.round(subtotal * 100) : existing.subtotal;
  const taxCents = tax_amount !== undefined ? Math.round(tax_amount * 100) : existing.tax_amount;
  const totalCents = total !== undefined ? Math.round(total * 100) : existing.total;
  const paidCents = paid !== undefined ? Math.round(paid * 100) : existing.paid;
  const balance = totalCents - paidCents;

  db.prepare(`
    UPDATE invoices SET client_id=?, invoice_number=?, date_sent=?, due_date=?,
      hours_billed=?, subtotal=?, tax_rate=?, tax_amount=?, total=?, paid=?, balance=?, status=?, notes=?
    WHERE id=?
  `).run(
    client_id !== undefined ? (client_id || null) : existing.client_id,
    invoice_number ?? existing.invoice_number,
    date_sent ?? existing.date_sent, due_date ?? existing.due_date,
    hours_billed ?? existing.hours_billed,
    subtotalCents, tax_rate ?? existing.tax_rate, taxCents, totalCents, paidCents, balance,
    status ?? existing.status, notes ?? existing.notes,
    req.params.id
  );

  if (items !== undefined) {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(req.params.id);
    const insertItem = db.prepare(`
      INSERT INTO invoice_items (invoice_id, time_entry_id, description, hours, rate, amount)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertItems = db.transaction((items) => items.forEach(item =>
      insertItem.run(req.params.id, item.time_entry_id || null, item.description, item.hours || 0,
        Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100))
    ));
    insertItems(items);
  }

  const invoice = db.prepare(`
    SELECT i.*, c.name as client_name FROM invoices i
    LEFT JOIN clients c ON i.client_id = c.id WHERE i.id = ?
  `).get(req.params.id);
  const savedItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(req.params.id);
  res.json({ ...invoice, items: savedItems });
});

router.post('/:id/generate-pdf', async (req, res) => {
  const db = getDb();
  const invoice = db.prepare(`
    SELECT i.*, c.name as client_name, c.address as client_address
    FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.id = ?
  `).get(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Not found' });

  const items = db.prepare(`
    SELECT ii.*, te.date as entry_date, te.project as entry_project
    FROM invoice_items ii
    LEFT JOIN time_entries te ON ii.time_entry_id = te.id
    WHERE ii.invoice_id = ?
    ORDER BY te.date ASC, ii.id ASC
  `).all(req.params.id);
  const settingsRows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(settingsRows.map(r => [r.key, r.value]));

  try {
    const filename = `${invoice.invoice_number}.pdf`;
    const filepath = path.join('uploads', 'invoices', filename);
    const fullPath = path.join(__dirname, '..', filepath);

    await generateInvoicePDF({ invoice, items, settings }, fullPath);

    // Store attachment record
    const fs = require('fs');
    const stat = fs.statSync(fullPath);
    db.prepare(`
      INSERT OR REPLACE INTO attachments (invoice_id, filename, filepath, filetype, size)
      VALUES (?, ?, ?, 'application/pdf', ?)
    `).run(invoice.id, filename, filepath, stat.size);

    res.json({ success: true, filepath, filename });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'PDF generation failed: ' + err.message });
  }
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM invoices WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
