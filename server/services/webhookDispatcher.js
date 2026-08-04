const { db } = require('../db/database');

async function dispatch(accountId, event, payload) {
  try {
    const { rows: [row] } = await db.execute({
      sql: "SELECT value FROM integrations WHERE account_id = ? AND key = 'outbound_webhook_url'",
      args: [accountId],
    });
    if (!row?.value) return;

    await fetch(row.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, payload, timestamp: new Date().toISOString() }),
    });
  } catch (err) {
    console.error('[webhook] dispatch failed for event', event, err.message);
  }
}

async function dispatchSlack(accountId, text) {
  try {
    const { rows: [row] } = await db.execute({
      sql: "SELECT value FROM integrations WHERE account_id = ? AND key = 'slack_webhook_url'",
      args: [accountId],
    });
    if (!row?.value) return;

    await fetch(row.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    console.error('[slack] dispatch failed:', err.message);
  }
}

module.exports = { dispatch, dispatchSlack };
