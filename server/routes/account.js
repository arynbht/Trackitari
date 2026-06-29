const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { db } = require('../db/database');

router.get('/viewer-link', async (req, res, next) => {
  try {
    const { rows: [account] } = await db.execute({ sql: 'SELECT viewer_token FROM accounts WHERE id = ?', args: [req.user.account_id] });
    res.json({ token: account?.viewer_token || null });
  } catch (err) { next(err); }
});

router.post('/viewer-link', async (req, res, next) => {
  try {
    const token = crypto.randomBytes(24).toString('hex');
    await db.execute({ sql: 'UPDATE accounts SET viewer_token = ? WHERE id = ?', args: [token, req.user.account_id] });
    res.json({ token });
  } catch (err) { next(err); }
});

router.delete('/viewer-link', async (req, res, next) => {
  try {
    await db.execute({ sql: 'UPDATE accounts SET viewer_token = NULL WHERE id = ?', args: [req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
