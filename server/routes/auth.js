const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { db, hashPassword } = require('../db/database');

const router = express.Router();
const JWT_SECRET = require('../config/jwtSecret');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again later.' },
});

function verifyPassword(input, stored) {
  const [salt, hash] = stored.split(':');
  const derived = crypto.scryptSync(input, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), derived);
}

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  accountName: z.string().trim().max(200).optional(),
});

router.post('/login', authLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  try {
    const { rows: [user] } = await db.execute({ sql: 'SELECT * FROM users WHERE email = ?', args: [email] });
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const token = jwt.sign({ user_id: user.id, account_id: user.account_id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, role: user.role });
  } catch (err) {
    console.error(err);
    res.status(401).json({ error: 'Invalid email or password' });
  }
});

router.post('/register', authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
  const { email, password, accountName } = parsed.data;

  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT id FROM users WHERE email = ?', args: [email] });
    if (existing) return res.status(409).json({ error: 'An account with this email already exists' });

    const accountResult = await db.execute({ sql: 'INSERT INTO accounts (name) VALUES (?)', args: [accountName || email] });
    const accountId = Number(accountResult.lastInsertRowid);

    const userResult = await db.execute({
      sql: "INSERT INTO users (account_id, email, password_hash, role) VALUES (?, ?, ?, 'admin')",
      args: [accountId, email, hashPassword(password)],
    });
    const userId = Number(userResult.lastInsertRowid);

    const token = jwt.sign({ user_id: userId, account_id: accountId, role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ token, role: 'admin' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

async function resolveViewerLink(token) {
  const { rows: [link] } = await db.execute({
    sql: 'SELECT * FROM viewer_links WHERE token = ?',
    args: [token]
  });
  if (!link) return null;

  const { rows: [account] } = await db.execute({
    sql: `SELECT a.id,
               (SELECT value FROM settings WHERE account_id = a.id AND key = 'business_name') as business_name,
               (SELECT value FROM settings WHERE account_id = a.id AND key = 'your_name') as your_name
          FROM accounts a WHERE a.id = ?`,
    args: [link.account_id]
  });
  return account ? { link, account } : null;
}

function buildViewerJWT(link, account) {
  return jwt.sign({
    account_id: account.id,
    role: 'viewer',
    viewer_link_id: link.id,
    viewer_link_client_id: link.client_id,
    viewer_link_project: link.project || null
  }, JWT_SECRET, { expiresIn: '7d' });
}

function workspaceNames(account, link) {
  const raw = (v) => (v && v.toLowerCase() !== 'n/a' && v.trim() !== '') ? v : null;
  return {
    businessName: raw(account.business_name) || '',
    ownerName: raw(account.your_name) || '',
    linkName: link.name || '',
  };
}

// GET — returns JWT immediately for open links; returns { requiresPassword: true } for protected ones.
router.get('/viewer-login/:token', authLimiter, async (req, res) => {
  try {
    const resolved = await resolveViewerLink(req.params.token);
    if (resolved) {
      const { link, account } = resolved;
      const names = workspaceNames(account, link);

      if (link.password_hash) {
        return res.json({ requiresPassword: true, ...names });
      }

      return res.json({ token: buildViewerJWT(link, account), role: 'viewer', ...names });
    }

    // Legacy per-account viewer_token fallback
    const { rows: [account] } = await db.execute({
      sql: `SELECT a.id,
                   (SELECT value FROM settings WHERE account_id = a.id AND key = 'business_name') as business_name,
                   (SELECT value FROM settings WHERE account_id = a.id AND key = 'your_name') as your_name
            FROM accounts a WHERE a.viewer_token = ?`,
      args: [req.params.token]
    });
    if (!account) return res.status(404).json({ error: 'This link is invalid or has been revoked' });

    const token = jwt.sign({ account_id: account.id, role: 'viewer' }, JWT_SECRET, { expiresIn: '7d' });
    const raw = (v) => (v && v.toLowerCase() !== 'n/a' && v.trim() !== '') ? v : null;
    res.json({ token, role: 'viewer', businessName: raw(account.business_name) || '', ownerName: raw(account.your_name) || '', linkName: '' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to redeem link' });
  }
});

// POST — password-protected links: client submits { password } to receive the JWT.
router.post('/viewer-login/:token', authLimiter, async (req, res) => {
  try {
    const resolved = await resolveViewerLink(req.params.token);
    if (!resolved) return res.status(404).json({ error: 'This link is invalid or has been revoked' });

    const { link, account } = resolved;
    const names = workspaceNames(account, link);

    if (!link.password_hash) {
      return res.json({ token: buildViewerJWT(link, account), role: 'viewer', ...names });
    }

    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Password required' });

    if (!verifyPassword(password, link.password_hash)) {
      return res.status(401).json({ error: 'Incorrect password' });
    }

    res.json({ token: buildViewerJWT(link, account), role: 'viewer', ...names });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to redeem link' });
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

  const { new_password } = req.body;
  if (!new_password || new_password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

  try {
    await db.execute({ sql: 'UPDATE users SET password_hash = ? WHERE id = ?', args: [hashPassword(new_password), payload.user_id] });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

module.exports = router;
