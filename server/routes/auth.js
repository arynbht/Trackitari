const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { db } = require('../db/database');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'invoiceos-dev-secret-change-me';

function verifyPassword(input, stored) {
  const [salt, hash] = stored.split(':');
  const derived = crypto.scryptSync(input, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), derived);
}

router.post('/login', async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Password required' });

  try {
    const { rows: [adminRow] } = await db.execute("SELECT value FROM settings WHERE key = 'admin_password'");
    const { rows: [viewerRow] } = await db.execute("SELECT value FROM settings WHERE key = 'viewer_password'");

    if (adminRow?.value && verifyPassword(password, adminRow.value)) {
      const token = jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({ token, role: 'admin' });
    }
    if (viewerRow?.value && verifyPassword(password, viewerRow.value)) {
      const token = jwt.sign({ role: 'viewer' }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({ token, role: 'viewer' });
    }
    res.status(401).json({ error: 'Invalid password' });
  } catch {
    res.status(401).json({ error: 'Invalid password' });
  }
});

router.post('/change-password', async (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
  if (payload.role !== 'admin') return res.status(403).json({ error: 'Admin only' });

  const { type, new_password } = req.body;
  if (!['admin', 'viewer'].includes(type)) return res.status(400).json({ error: 'type must be admin or viewer' });
  if (!new_password || new_password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(new_password, salt, 64).toString('hex');

  try {
    await db.execute({ sql: "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", args: [`${type}_password`, `${salt}:${hash}`] });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
