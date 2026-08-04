const express = require('express');
const { z } = require('zod');
const { db } = require('../db/database');

const router = express.Router();

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  client_id: z.number().int().nullable().optional(),
  billing_method: z.enum(['Hourly', 'Fixed', 'Non-billable']).default('Hourly'),
  rate: z.number().int().nullable().optional(),
  budget_type: z.enum(['hours', 'amount']).nullable().optional(),
  budget_amount: z.number().nullable().optional(),
  budget_threshold: z.number().min(0).max(100).default(80),
  archived: z.number().int().min(0).max(1).default(0),
  color: z.string().default(''),
  retainer_amount: z.number().int().nullable().optional(),
});

function budgetUsage(project) {
  if (!project.budget_type || !project.budget_amount) return null;
  const used = project.budget_type === 'hours' ? (project.used_hours || 0) : (project.used_amount || 0) / 100;
  const pct = project.budget_amount > 0 ? Math.round((used / project.budget_amount) * 100) : 0;
  return { used, pct, at_risk: pct >= (project.budget_threshold || 80), over: pct >= 100 };
}

router.get('/', async (req, res, next) => {
  try {
    const { client_id, archived = '0' } = req.query;
    let where = 'WHERE p.account_id = ?';
    const args = [req.user.account_id];

    if (client_id) { where += ' AND p.client_id = ?'; args.push(client_id); }
    where += archived === 'all' ? '' : ` AND p.archived = ${archived === '1' ? 1 : 0}`;

    // Members only see projects they are assigned to
    if (req.user.role === 'member') {
      where += ' AND EXISTS (SELECT 1 FROM project_assignments pa WHERE pa.project_id = p.id AND pa.user_id = ? AND pa.account_id = ?)';
      args.push(req.user.user_id, req.user.account_id);
    }

    const { rows } = await db.execute({
      sql: `SELECT p.*, c.name as client_name,
              COALESCE(SUM(te.hours), 0) as used_hours,
              COALESCE(SUM(te.amount), 0) as used_amount
            FROM projects p
            LEFT JOIN clients c ON p.client_id = c.id
            LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id
            ${where} GROUP BY p.id ORDER BY p.created_at DESC`,
      args,
    });

    // Compute retainer balance for retainer projects
    const projects = await Promise.all(rows.map(async p => {
      let retainer_balance = null;
      if (p.retainer_amount !== null && p.retainer_amount !== undefined) {
        const { rows: [spent] } = await db.execute({
          sql: 'SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE project_id = ? AND account_id = ?',
          args: [p.id, req.user.account_id],
        });
        retainer_balance = Number(p.retainer_amount) - Number(spent.total);
      }
      return { ...p, budget_usage: budgetUsage(p), retainer_balance };
    }));

    res.json(projects);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    // Members: only if assigned
    if (req.user.role === 'member') {
      const { rows: [assigned] } = await db.execute({
        sql: 'SELECT id FROM project_assignments WHERE project_id = ? AND user_id = ? AND account_id = ?',
        args: [req.params.id, req.user.user_id, req.user.account_id],
      });
      if (!assigned) return res.status(403).json({ error: 'Access denied' });
    }

    const { rows: [project] } = await db.execute({
      sql: `SELECT p.*, c.name as client_name,
              COALESCE(SUM(te.hours), 0) as used_hours,
              COALESCE(SUM(te.amount), 0) as used_amount
            FROM projects p
            LEFT JOIN clients c ON p.client_id = c.id
            LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id
            WHERE p.id = ? AND p.account_id = ? GROUP BY p.id`,
      args: [req.params.id, req.user.account_id],
    });
    if (!project) return res.status(404).json({ error: 'Not found' });

    const { rows: entries } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.project_id = ? AND te.account_id = ? ORDER BY te.date DESC`,
      args: [req.params.id, req.user.account_id],
    });

    let retainer_balance = null;
    if (project.retainer_amount !== null && project.retainer_amount !== undefined) {
      const { rows: [spent] } = await db.execute({
        sql: 'SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE project_id = ? AND account_id = ?',
        args: [req.params.id, req.user.account_id],
      });
      retainer_balance = Number(project.retainer_amount) - Number(spent.total);
    }

    res.json({ ...project, budget_usage: budgetUsage(project), retainer_balance, entries });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Admin access required' });
  const parsed = projectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const { name, client_id, billing_method, rate, budget_type, budget_amount, budget_threshold, archived, color, retainer_amount } = parsed.data;

  try {
    const result = await db.execute({
      sql: `INSERT INTO projects (account_id, client_id, name, billing_method, rate, budget_type, budget_amount, budget_threshold, archived, color, retainer_amount)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, client_id ?? null, name, billing_method, rate ?? null, budget_type ?? null, budget_amount ?? null, budget_threshold, archived, color, retainer_amount ?? null],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [project] } = await db.execute({
      sql: 'SELECT p.*, c.name as client_name FROM projects p LEFT JOIN clients c ON p.client_id = c.id WHERE p.id = ?',
      args: [id],
    });
    res.status(201).json({ ...project, used_hours: 0, used_amount: 0, budget_usage: null, retainer_balance: retainer_amount ?? null });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Admin access required' });
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM projects WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const parsed = projectSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
    const d = parsed.data;

    await db.execute({
      sql: `UPDATE projects SET name = ?, client_id = ?, billing_method = ?, rate = ?,
            budget_type = ?, budget_amount = ?, budget_threshold = ?, archived = ?, color = ?, retainer_amount = ? WHERE id = ?`,
      args: [
        d.name ?? existing.name,
        'client_id' in d ? (d.client_id ?? null) : existing.client_id,
        d.billing_method ?? existing.billing_method,
        'rate' in d ? (d.rate ?? null) : existing.rate,
        'budget_type' in d ? (d.budget_type ?? null) : existing.budget_type,
        'budget_amount' in d ? (d.budget_amount ?? null) : existing.budget_amount,
        d.budget_threshold ?? existing.budget_threshold,
        d.archived ?? existing.archived,
        d.color !== undefined ? d.color : existing.color,
        'retainer_amount' in d ? (d.retainer_amount ?? null) : existing.retainer_amount,
        req.params.id,
      ],
    });

    const { rows: [updated] } = await db.execute({
      sql: `SELECT p.*, c.name as client_name,
              COALESCE(SUM(te.hours), 0) as used_hours,
              COALESCE(SUM(te.amount), 0) as used_amount
            FROM projects p
            LEFT JOIN clients c ON p.client_id = c.id
            LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id
            WHERE p.id = ? GROUP BY p.id`,
      args: [req.params.id],
    });

    let retainer_balance = null;
    if (updated.retainer_amount !== null && updated.retainer_amount !== undefined) {
      retainer_balance = Number(updated.retainer_amount) - Number(updated.used_amount);
    }

    res.json({ ...updated, budget_usage: budgetUsage(updated), retainer_balance });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Admin access required' });
  try {
    await db.execute({ sql: 'DELETE FROM projects WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
