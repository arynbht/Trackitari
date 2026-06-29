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

module.exports = router;
