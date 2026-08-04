const express = require('express');
const router = express.Router();
const { db } = require('../db/database');
const { sendOverdueReminder, sendRecurringGenerated } = require('../services/emailService');
const { dispatchSlack } = require('../services/webhookDispatcher');

function nextRunDate(current, frequency) {
  const d = new Date(current);
  switch (frequency) {
    case 'weekly': d.setDate(d.getDate() + 7); break;
    case 'monthly': d.setMonth(d.getMonth() + 1); break;
    case 'quarterly': d.setMonth(d.getMonth() + 3); break;
    case 'yearly': d.setFullYear(d.getFullYear() + 1); break;
  }
  return d.toISOString().split('T')[0];
}

function verifyCronSecret(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // allow in dev
  return req.headers['authorization'] === `Bearer ${secret}`;
}

// POST /api/cron/generate-recurring
// Called daily by Vercel Cron. Generates invoices for recurring templates due today or earlier.
router.post('/generate-recurring', async (req, res, next) => {
  if (!verifyCronSecret(req, res)) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const today = new Date().toISOString().split('T')[0];
    const { rows: due } = await db.execute({
      sql: `SELECT r.*, c.name as client_name, a.id as acct_id FROM recurring_invoices r
            LEFT JOIN clients c ON r.client_id = c.id
            JOIN accounts a ON r.account_id = a.id
            WHERE r.status = 'active' AND r.next_run_date <= ?`,
      args: [today],
    });

    let generated = 0;
    for (const rec of due) {
      try {
        const accountId = Number(rec.account_id);

        // Get next invoice number for this account
        const { rows: [prefixRow] } = await db.execute({ sql: "SELECT value FROM settings WHERE key = 'invoice_prefix' AND account_id = ?", args: [accountId] });
        const prefix = prefixRow?.value || 'INV-';
        const { rows: [last] } = await db.execute({ sql: 'SELECT invoice_number FROM invoices WHERE account_id = ? ORDER BY id DESC LIMIT 1', args: [accountId] });
        let nextNum = 1;
        if (last) {
          const parsed = parseInt(last.invoice_number.replace(prefix, ''), 10);
          if (!isNaN(parsed)) nextNum = parsed + 1;
        }
        const invoiceNumber = `${prefix}${String(nextNum).padStart(4, '0')}`;

        const items = JSON.parse(rec.template_items || '[]');
        const subtotalCents = items.reduce((s, i) => s + Math.round((i.amount || 0) * 100), 0);
        const taxCents = Math.round(subtotalCents * (rec.tax_rate / 100));
        const totalCents = subtotalCents + taxCents;

        const result = await db.execute({
          sql: `INSERT INTO invoices (account_id, client_id, invoice_number, date_sent, status, subtotal, tax_rate, tax_amount, total, paid, balance, notes)
                VALUES (?, ?, ?, ?, 'Draft', ?, ?, ?, ?, 0, ?, ?)`,
          args: [accountId, rec.client_id, invoiceNumber, today, subtotalCents, rec.tax_rate, taxCents, totalCents, totalCents, rec.notes],
        });
        const invoiceId = Number(result.lastInsertRowid);

        if (items.length > 0) {
          await db.batch(items.map(item => ({
            sql: 'INSERT INTO invoice_items (account_id, invoice_id, description, hours, rate, amount) VALUES (?, ?, ?, ?, ?, ?)',
            args: [accountId, invoiceId, item.description, item.hours || 0, Math.round((item.rate || 0) * 100), Math.round((item.amount || 0) * 100)],
          })), 'write');
        }

        const newNextRun = nextRunDate(rec.next_run_date, rec.frequency);
        await db.execute({
          sql: 'UPDATE recurring_invoices SET last_run_date = ?, next_run_date = ? WHERE id = ?',
          args: [today, newNextRun, rec.id],
        });

        // Notify account owner
        const { rows: [owner] } = await db.execute({
          sql: "SELECT email FROM users WHERE account_id = ? AND role = 'admin' LIMIT 1",
          args: [accountId],
        });
        if (owner?.email) {
          sendRecurringGenerated({ to: owner.email, invoiceNumber, clientName: rec.client_name || 'Unknown', total: `$${(totalCents / 100).toFixed(2)}` }).catch(() => {});
        }

        dispatchSlack(accountId, `Recurring invoice ${invoiceNumber} generated for ${rec.client_name || 'client'}.`).catch(() => {});
        generated++;
      } catch (err) {
        console.error('[cron] Failed to generate recurring invoice for id', rec.id, err.message);
      }
    }

    res.json({ success: true, generated });
  } catch (err) { next(err); }
});

// POST /api/cron/overdue-reminders
// Called weekly by Vercel Cron. Sends overdue reminders to account owners.
router.post('/overdue-reminders', async (req, res, next) => {
  if (!verifyCronSecret(req, res)) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const today = new Date().toISOString().split('T')[0];
    const { rows: overdue } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i
            LEFT JOIN clients c ON i.client_id = c.id
            WHERE i.status = 'Overdue' AND i.balance > 0`,
      args: [],
    });

    let sent = 0;
    const byAccount = {};
    for (const inv of overdue) {
      const aid = Number(inv.account_id);
      if (!byAccount[aid]) byAccount[aid] = [];
      byAccount[aid].push(inv);
    }

    for (const [accountId, invoices] of Object.entries(byAccount)) {
      const { rows: [owner] } = await db.execute({
        sql: "SELECT email FROM users WHERE account_id = ? AND role = 'admin' LIMIT 1",
        args: [Number(accountId)],
      });
      if (!owner?.email) continue;

      const appUrl = process.env.APP_URL || 'http://localhost:8000';
      for (const inv of invoices) {
        try {
          await sendOverdueReminder({
            to: owner.email,
            invoiceNumber: inv.invoice_number,
            clientName: inv.client_name || 'Unknown',
            amount: `$${(Number(inv.balance) / 100).toFixed(2)}`,
            dueDate: inv.due_date,
            invoiceUrl: `${appUrl}/invoices/${inv.id}/view`,
          });
          sent++;
        } catch (err) {
          console.error('[cron] Failed to send reminder for invoice', inv.id, err.message);
        }
      }
    }

    res.json({ success: true, sent, checked: overdue.length });
  } catch (err) { next(err); }
});

module.exports = router;
