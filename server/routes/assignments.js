const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

// GET /api/assignments?project_id=X
router.get('/', async (req, res, next) => {
  try {
    const { project_id } = req.query;
    if (!project_id) return res.status(400).json({ error: 'project_id required' });

    const { rows } = await db.execute({
      sql: `SELECT pa.*, u.name as user_name, u.email as user_email
            FROM project_assignments pa
            JOIN users u ON pa.user_id = u.id
            WHERE pa.project_id = ? AND pa.account_id = ?`,
      args: [project_id, req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/assignments — assign user to project
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { project_id, user_id } = req.body;
    if (!project_id || !user_id) return res.status(400).json({ error: 'project_id and user_id required' });

    const { rows: [proj] } = await db.execute({ sql: 'SELECT id FROM projects WHERE id = ? AND account_id = ?', args: [project_id, req.user.account_id] });
    if (!proj) return res.status(404).json({ error: 'Project not found' });

    const { rows: [user] } = await db.execute({ sql: 'SELECT id FROM users WHERE id = ? AND account_id = ?', args: [user_id, req.user.account_id] });
    if (!user) return res.status(404).json({ error: 'User not found' });

    await db.execute({
      sql: 'INSERT OR IGNORE INTO project_assignments (account_id, project_id, user_id) VALUES (?, ?, ?)',
      args: [req.user.account_id, project_id, user_id],
    });

    const { rows: [row] } = await db.execute({
      sql: `SELECT pa.*, u.name as user_name, u.email as user_email
            FROM project_assignments pa JOIN users u ON pa.user_id = u.id
            WHERE pa.project_id = ? AND pa.user_id = ? AND pa.account_id = ?`,
      args: [project_id, user_id, req.user.account_id],
    });
    res.status(201).json(row);
  } catch (err) { next(err); }
});

// DELETE /api/assignments/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    await db.execute({
      sql: 'DELETE FROM project_assignments WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
