const express = require('express');
const { z } = require('zod');
const router = express.Router();
const { db } = require('../db/database');
const { logActivity } = require('../services/activityLog');

const taskSchema = z.object({
  project_id: z.number().int().positive(),
  name: z.string().trim().min(1),
  rate: z.number().nullable().default(null),
  billable: z.number().int().min(0).max(1).default(1),
});

// GET /api/tasks?project_id=X
router.get('/', async (req, res, next) => {
  try {
    const { project_id } = req.query;
    if (!project_id) return res.status(400).json({ error: 'project_id required' });

    const { rows } = await db.execute({
      sql: 'SELECT * FROM tasks WHERE project_id = ? AND account_id = ? AND archived = 0 ORDER BY name ASC',
      args: [project_id, req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/tasks
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const parsed = taskSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const { project_id, name, rate, billable } = parsed.data;

    const { rows: [proj] } = await db.execute({
      sql: 'SELECT id FROM projects WHERE id = ? AND account_id = ?',
      args: [project_id, req.user.account_id],
    });
    if (!proj) return res.status(404).json({ error: 'Project not found' });

    const rateCents = rate !== null ? Math.round(rate * 100) : null;
    const result = await db.execute({
      sql: 'INSERT INTO tasks (account_id, project_id, name, rate, billable) VALUES (?, ?, ?, ?, ?)',
      args: [req.user.account_id, project_id, name, rateCents, billable],
    });
    const { rows: [task] } = await db.execute({ sql: 'SELECT * FROM tasks WHERE id = ?', args: [Number(result.lastInsertRowid)] });
    logActivity(req.user.account_id, req.user.user_id, 'task.created', 'task', task.id, { name });
    res.status(201).json(task);
  } catch (err) { next(err); }
});

// PUT /api/tasks/:id
router.put('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM tasks WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const { name, rate, billable, archived } = req.body;
    const rateCents = rate !== undefined ? (rate !== null ? Math.round(rate * 100) : null) : existing.rate;
    await db.execute({
      sql: 'UPDATE tasks SET name = ?, rate = ?, billable = ?, archived = ? WHERE id = ?',
      args: [
        name ?? existing.name,
        rateCents,
        billable !== undefined ? billable : existing.billable,
        archived !== undefined ? archived : existing.archived,
        req.params.id,
      ],
    });
    const { rows: [task] } = await db.execute({ sql: 'SELECT * FROM tasks WHERE id = ?', args: [req.params.id] });
    res.json(task);
  } catch (err) { next(err); }
});

// DELETE /api/tasks/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    await db.execute({
      sql: 'DELETE FROM tasks WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
