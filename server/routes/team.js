const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { parse } = require('csv-parse/sync');
const { db, hashPassword } = require('../db/database');

const router = express.Router();

function requireAdmin(req, res, next) {
  if (!['admin', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Admin or Manager access required' });
  }
  next();
}

const inviteSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  role: z.enum(['admin', 'manager', 'accountant', 'member']).default('member'),
  employee_type: z.enum(['employee', 'contractor']).default('employee'),
  weekly_capacity_hours: z.number().min(0).max(168).default(40),
  timezone: z.string().default('UTC'),
});

function generateTempPassword() {
  return crypto.randomBytes(9).toString('base64url').slice(0, 12);
}

router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await db.execute({
      sql: `SELECT id, name, email, role, is_active, invited_by, employee_type, weekly_capacity_hours, timezone, created_at
            FROM users WHERE account_id = ? ORDER BY created_at ASC`,
      args: [req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/invite', requireAdmin, async (req, res, next) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
  const { name, email, role, employee_type, weekly_capacity_hours, timezone } = parsed.data;

  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT id FROM users WHERE email = ?', args: [email] });
    if (existing) return res.status(409).json({ error: 'A user with this email already exists' });

    const tempPassword = generateTempPassword();
    const result = await db.execute({
      sql: `INSERT INTO users (account_id, email, password_hash, role, name, is_active, invited_by, employee_type, weekly_capacity_hours, timezone)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      args: [req.user.account_id, email, hashPassword(tempPassword), role, name, req.user.user_id, employee_type, weekly_capacity_hours, timezone],
    });

    res.status(201).json({
      id: Number(result.lastInsertRowid),
      name, email, role, is_active: 1,
      employee_type, weekly_capacity_hours, timezone,
      tempPassword,
    });
  } catch (err) { next(err); }
});

// POST /api/team/invite/bulk — CSV bulk invite
router.post('/invite/bulk', requireAdmin, async (req, res, next) => {
  try {
    const { csv } = req.body;
    if (!csv || typeof csv !== 'string') return res.status(400).json({ error: 'csv string required in body' });

    let records;
    try {
      records = parse(csv, { columns: true, skip_empty_lines: true, trim: true });
    } catch {
      return res.status(400).json({ error: 'Invalid CSV format' });
    }

    if (!records.length) return res.status(400).json({ error: 'CSV has no data rows' });

    const results = [];
    for (const row of records) {
      const name = row.name?.trim();
      const email = row.email?.trim()?.toLowerCase();
      if (!name || !email) { results.push({ email: email || '(missing)', status: 'skipped', reason: 'Missing name or email' }); continue; }

      const { rows: [existing] } = await db.execute({ sql: 'SELECT id FROM users WHERE email = ?', args: [email] });
      if (existing) { results.push({ email, status: 'skipped', reason: 'Already exists' }); continue; }

      const role = ['admin', 'manager', 'accountant', 'member'].includes(row.role) ? row.role : 'member';
      const employee_type = ['employee', 'contractor'].includes(row.employee_type) ? row.employee_type : 'employee';
      const weekly_capacity_hours = row.weekly_capacity_hours ? parseFloat(row.weekly_capacity_hours) || 40 : 40;
      const timezone = row.timezone?.trim() || 'UTC';
      const tempPassword = generateTempPassword();

      await db.execute({
        sql: `INSERT INTO users (account_id, email, password_hash, role, name, is_active, invited_by, employee_type, weekly_capacity_hours, timezone)
              VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        args: [req.user.account_id, email, hashPassword(tempPassword), role, name, req.user.user_id, employee_type, weekly_capacity_hours, timezone],
      });
      results.push({ email, name, role, status: 'invited', tempPassword });
    }

    res.status(201).json({ results });
  } catch (err) { next(err); }
});

router.patch('/:id/deactivate', requireAdmin, async (req, res, next) => {
  try {
    const { rows: [target] } = await db.execute({
      sql: 'SELECT id, role FROM users WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role === 'admin' && Number(req.params.id) === Number(req.user.user_id)) {
      return res.status(400).json({ error: 'Cannot deactivate yourself' });
    }

    await db.execute({ sql: 'UPDATE users SET is_active = 0 WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true, is_active: 0 });
  } catch (err) { next(err); }
});

router.patch('/:id/reactivate', requireAdmin, async (req, res, next) => {
  try {
    const { rows: [target] } = await db.execute({ sql: 'SELECT id FROM users WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!target) return res.status(404).json({ error: 'User not found' });
    await db.execute({ sql: 'UPDATE users SET is_active = 1 WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true, is_active: 1 });
  } catch (err) { next(err); }
});

router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { rows: [target] } = await db.execute({
      sql: 'SELECT id, role FROM users WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!target) return res.status(404).json({ error: 'User not found' });

    const { name, role, resetPassword, employee_type, weekly_capacity_hours, timezone } = req.body;
    const updates = [];
    const args = [];

    if (name !== undefined) { updates.push('name = ?'); args.push(String(name).trim()); }
    if (role !== undefined && ['admin', 'manager', 'accountant', 'member'].includes(role)) {
      updates.push('role = ?');
      args.push(role);
    }
    if (employee_type !== undefined) { updates.push('employee_type = ?'); args.push(employee_type); }
    if (weekly_capacity_hours !== undefined) { updates.push('weekly_capacity_hours = ?'); args.push(Number(weekly_capacity_hours)); }
    if (timezone !== undefined) { updates.push('timezone = ?'); args.push(String(timezone)); }

    let tempPassword = null;
    if (resetPassword) {
      tempPassword = generateTempPassword();
      updates.push('password_hash = ?');
      args.push(hashPassword(tempPassword));
    }

    if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });

    args.push(req.params.id, req.user.account_id);
    await db.execute({ sql: `UPDATE users SET ${updates.join(', ')} WHERE id = ? AND account_id = ?`, args });

    res.json({ success: true, ...(tempPassword ? { tempPassword } : {}) });
  } catch (err) { next(err); }
});

module.exports = router;
