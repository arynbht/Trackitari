const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const { q } = req.query;
    let reports;
    if (q) {
      ({ rows: reports } = await db.execute({
        sql: `SELECT dr.*, c.name as client_name FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id WHERE dr.summary LIKE ? OR dr.blockers LIKE ? ORDER BY dr.date DESC`,
        args: [`%${q}%`, `%${q}%`],
      }));
    } else {
      ({ rows: reports } = await db.execute(
        `SELECT dr.*, c.name as client_name FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id ORDER BY dr.date DESC`
      ));
    }
    res.json(reports);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows: [report] } = await db.execute({
      sql: `SELECT dr.*, c.name as client_name FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id WHERE dr.id = ?`,
      args: [req.params.id],
    });
    if (!report) return res.status(404).json({ error: 'Not found' });

    const { rows: tasks } = await db.execute({ sql: 'SELECT * FROM report_tasks WHERE report_id = ?', args: [req.params.id] });
    const { rows: attachments } = await db.execute({ sql: 'SELECT * FROM attachments WHERE report_id = ?', args: [req.params.id] });

    res.json({ ...report, tasks, attachments });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { date, client_id, summary = '', blockers = '', total_hours = 0, tasks = [] } = req.body;
    if (!date) return res.status(400).json({ error: 'Date is required' });

    const { rows: [existing] } = await db.execute({ sql: 'SELECT id FROM daily_reports WHERE date = ?', args: [date] });
    if (existing) return res.status(409).json({ error: 'A report for this date already exists', id: existing.id });

    const result = await db.execute({
      sql: 'INSERT INTO daily_reports (date, client_id, summary, blockers, total_hours) VALUES (?, ?, ?, ?, ?)',
      args: [date, client_id || null, summary, blockers, total_hours],
    });
    const reportId = Number(result.lastInsertRowid);

    if (tasks.length > 0) {
      await db.batch(tasks.map(t => ({
        sql: 'INSERT INTO report_tasks (report_id, description, hours) VALUES (?, ?, ?)',
        args: [reportId, t.description, t.hours || 0],
      })), 'write');
    }

    const { rows: [report] } = await db.execute({ sql: 'SELECT * FROM daily_reports WHERE id = ?', args: [reportId] });
    const { rows: savedTasks } = await db.execute({ sql: 'SELECT * FROM report_tasks WHERE report_id = ?', args: [reportId] });
    res.status(201).json({ ...report, tasks: savedTasks, attachments: [] });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM daily_reports WHERE id = ?', args: [req.params.id] });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const { client_id, summary, blockers, total_hours, tasks } = req.body;
    await db.execute({
      sql: 'UPDATE daily_reports SET client_id = ?, summary = ?, blockers = ?, total_hours = ? WHERE id = ?',
      args: [
        client_id !== undefined ? (client_id || null) : existing.client_id,
        summary ?? existing.summary,
        blockers ?? existing.blockers,
        total_hours ?? existing.total_hours,
        req.params.id,
      ],
    });

    if (tasks !== undefined) {
      await db.execute({ sql: 'DELETE FROM report_tasks WHERE report_id = ?', args: [req.params.id] });
      if (tasks.length > 0) {
        await db.batch(tasks.map(t => ({
          sql: 'INSERT INTO report_tasks (report_id, description, hours) VALUES (?, ?, ?)',
          args: [req.params.id, t.description, t.hours || 0],
        })), 'write');
      }
    }

    const { rows: [report] } = await db.execute({
      sql: `SELECT dr.*, c.name as client_name FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id WHERE dr.id = ?`,
      args: [req.params.id],
    });
    const { rows: savedTasks } = await db.execute({ sql: 'SELECT * FROM report_tasks WHERE report_id = ?', args: [req.params.id] });
    const { rows: attachments } = await db.execute({ sql: 'SELECT * FROM attachments WHERE report_id = ?', args: [req.params.id] });
    res.json({ ...report, tasks: savedTasks, attachments });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({ sql: 'DELETE FROM daily_reports WHERE id = ?', args: [req.params.id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
