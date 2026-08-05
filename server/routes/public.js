const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/invoices/:token', async (req, res, next) => {
  try {
    const { rows: [invoice] } = await db.execute({
      sql: `SELECT i.*, c.name as client_name, c.address as client_address FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.share_token = ?`,
      args: [req.params.token],
    });
    if (!invoice) return res.status(404).json({ error: 'This invoice link is invalid or has been revoked' });

    const { rows: items } = await db.execute({
      sql: `SELECT ii.*, te.date as entry_date, te.project as entry_project FROM invoice_items ii LEFT JOIN time_entries te ON ii.time_entry_id = te.id WHERE ii.invoice_id = ? ORDER BY te.date ASC, ii.id ASC`,
      args: [invoice.id],
    });
    const { rows: settingsRows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [invoice.account_id] });
    const settings = Object.fromEntries(
      settingsRows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
    );

    // account_id/share_token are internal - strip before returning to an unauthenticated caller.
    const { account_id, share_token, ...publicInvoice } = invoice;
    res.json({ invoice: publicInvoice, items, settings });
  } catch (err) { next(err); }
});

// GET /api/public/estimates/:token — unauthenticated estimate viewer
router.get('/estimates/:token', async (req, res, next) => {
  try {
    const { rows: [est] } = await db.execute({
      sql: `SELECT e.*, c.name as client_name, c.address as client_address
            FROM estimates e LEFT JOIN clients c ON e.client_id = c.id
            WHERE e.share_token = ?`,
      args: [req.params.token],
    });
    if (!est) return res.status(404).json({ error: 'This estimate link is invalid or has been revoked' });
    const { rows: items } = await db.execute({ sql: 'SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC', args: [est.id] });
    const { rows: settingsRows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [est.account_id] });
    const settings = Object.fromEntries(
      settingsRows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
    );
    const { account_id, share_token, ...publicEst } = est;
    res.json({ estimate: publicEst, items, settings });
  } catch (err) { next(err); }
});

// POST /api/public/estimates/:token/approve
router.post('/estimates/:token/approve', async (req, res, next) => {
  try {
    const { rows: [est] } = await db.execute({ sql: 'SELECT id, status FROM estimates WHERE share_token = ?', args: [req.params.token] });
    if (!est) return res.status(404).json({ error: 'Not found' });
    if (est.status === 'Approved' || est.status === 'Declined') return res.status(400).json({ error: `Estimate already ${est.status.toLowerCase()}` });
    const signerName = (req.body.signer_name || '').trim();
    const signedAt = new Date().toISOString();
    await db.execute({
      sql: "UPDATE estimates SET status = 'Approved', signer_name = ?, signed_at = ? WHERE id = ?",
      args: [signerName, signedAt, est.id],
    });
    res.json({ success: true, status: 'Approved', signer_name: signerName, signed_at: signedAt });
  } catch (err) { next(err); }
});

// POST /api/public/estimates/:token/decline
router.post('/estimates/:token/decline', async (req, res, next) => {
  try {
    const { rows: [est] } = await db.execute({ sql: 'SELECT id, status FROM estimates WHERE share_token = ?', args: [req.params.token] });
    if (!est) return res.status(404).json({ error: 'Not found' });
    if (est.status === 'Approved' || est.status === 'Declined') return res.status(400).json({ error: `Estimate already ${est.status.toLowerCase()}` });
    await db.execute({ sql: "UPDATE estimates SET status = 'Declined' WHERE id = ?", args: [est.id] });
    res.json({ success: true, status: 'Declined' });
  } catch (err) { next(err); }
});

module.exports = router;
