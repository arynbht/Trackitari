const { db } = require('../db/database');

async function logActivity(accountId, userId, action, entityType = '', entityId = null, meta = {}) {
  try {
    await db.execute({
      sql: `INSERT INTO activity_log (account_id, user_id, action, entity_type, entity_id, meta)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [accountId, userId || null, action, entityType, entityId || null, JSON.stringify(meta)],
    });
  } catch (err) {
    // Activity log failures must never break the main request
    console.error('[activity_log] failed to write:', err.message);
  }
}

module.exports = { logActivity };
