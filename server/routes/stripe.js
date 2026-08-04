const express = require('express');
const router = express.Router();
const { db } = require('../db/database');
const { syncInvoicePaid } = require('./payments');
const { dispatchSlack } = require('../services/webhookDispatcher');

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return require('stripe')(process.env.STRIPE_SECRET_KEY);
}

// POST /api/stripe/checkout/:invoiceId
// Creates a Stripe Checkout Session for an invoice and returns the URL.
router.post('/checkout/:invoiceId', async (req, res, next) => {
  try {
    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

    const { rows: [invoice] } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i
            LEFT JOIN clients c ON i.client_id = c.id
            WHERE i.id = ? AND i.account_id = ?`,
      args: [req.params.invoiceId, req.user.account_id],
    });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const { rows: [prefixRow] } = await db.execute({
      sql: "SELECT value FROM settings WHERE key = 'business_name' AND account_id = ?",
      args: [req.user.account_id],
    });
    const businessName = prefixRow?.value || 'InvoiceOS';

    const balanceCents = Number(invoice.balance);
    if (balanceCents <= 0) return res.status(400).json({ error: 'Invoice already paid' });

    const appUrl = process.env.APP_URL || 'http://localhost:8000';
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: `Invoice ${invoice.invoice_number}`,
            description: `Payment to ${businessName}${invoice.client_name ? ` for ${invoice.client_name}` : ''}`,
          },
          unit_amount: balanceCents,
        },
        quantity: 1,
      }],
      metadata: {
        invoice_id: String(invoice.id),
        account_id: String(req.user.account_id),
        invoice_number: invoice.invoice_number,
      },
      success_url: `${appUrl}/invoices/${invoice.id}/view?payment=success`,
      cancel_url: `${appUrl}/invoices/${invoice.id}/view?payment=cancelled`,
    });

    await db.execute({
      sql: 'UPDATE invoices SET stripe_checkout_id = ?, stripe_payment_url = ? WHERE id = ?',
      args: [session.id, session.url, invoice.id],
    });

    res.json({ url: session.url, session_id: session.id });
  } catch (err) { next(err); }
});

// POST /api/stripe/webhook — raw body, no auth middleware
// Exported separately and registered in index.js before express.json()
async function webhookHandler(req, res) {
  const stripe = getStripe();
  if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

  const sig = req.headers['stripe-signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: 'Webhook secret not configured' });

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, secret);
  } catch (err) {
    console.error('[stripe] webhook signature verification failed:', err.message);
    return res.status(400).json({ error: `Webhook Error: ${err.message}` });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const { invoice_id, account_id, invoice_number } = session.metadata || {};
    if (!invoice_id || !account_id) return res.json({ received: true });

    try {
      const paid = session.amount_total;
      const paidDate = new Date().toISOString().split('T')[0];

      await db.execute({
        sql: `INSERT INTO invoice_payments (account_id, invoice_id, amount, payment_date, method, stripe_payment_intent_id)
              VALUES (?, ?, ?, ?, 'Stripe', ?)`,
        args: [Number(account_id), Number(invoice_id), paid, paidDate, session.payment_intent || ''],
      });

      await syncInvoicePaid(Number(invoice_id));
      dispatchSlack(Number(account_id), `Invoice ${invoice_number} paid via Stripe.`).catch(() => {});
    } catch (err) {
      console.error('[stripe] webhook processing failed:', err.message);
    }
  }

  res.json({ received: true });
}

router.webhookHandler = webhookHandler;
module.exports = router;
