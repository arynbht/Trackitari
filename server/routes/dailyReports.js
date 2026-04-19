const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

router.get('/', (req, res) => {
  const db = getDb();
  const { q } = req.query;
  let reports;
  if (q) {
    reports = db.prepare(`
      SELECT dr.*, c.name as client_name
      FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id
      WHERE dr.summary LIKE ? OR dr.blockers LIKE ?
      ORDER BY dr.date DESC
    `).all(`%${q}%`, `%${q}%`);
  } else {
    reports = db.prepare(`
      SELECT dr.*, c.name as client_name
      FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id
      ORDER BY dr.date DESC
    `).all();
  }
  res.json(reports);
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const report = db.prepare(`
    SELECT dr.*, c.name as client_name
    FROM daily_reports dr LEFT JOIN clients c ON dr.client_id = c.id
    WHERE dr.id = ?
  `).get(req.params.id);
  if (!report) return res.status(404).json({ error: 'Not found' });

  const tasks = db.prepare('SELECT * FROM report_tasks WHERE report_id = ?').all(req.params.id);
  const attachments = db.prepare('SELECT * FROM attachments WHERE report_id = ?').all(req.params.id);

  res.json({ ...report, tasks, attachments });
});

router.post('/', (req, res) => {
  const db = getDb();
  const { date, client_id, summary = '', blockers = '', total_hours = 0, tasks = [] } = req.body;
  if (!date) return res.status(400).json({ error: 'Date is required' });

  const existing = db.prepare('SELECT id FROM daily_reports WHERE date = ?').get(date);
  if (existing) return res.status(409).json({ error: 'A report for this date already exists', id: existing.id });

  const result = db.prepare(`
    INSERT INTO daily_reports (date, client_id, summary, blockers, total_hours)
    VALUES (?, ?, ?, ?, ?)
  `).run(date, client_id || null, summary, blockers, total_hours);

  const reportId = result.lastInsertRowid;

  const insertTask = db.prepare('INSERT INTO report_tasks (report_id, description, hours) VALUES (?, ?, ?)');
  const insertTasks = db.transaction((tasks) => tasks.forEach(t => insertTask.run(reportId, t.description, t.hours || 0)));
  insertTasks(tasks);

  const report = db.prepare('SELECT * FROM daily_reports WHERE id = ?').get(reportId);
  const savedTasks = db.prepare('SELECT * FROM report_tasks WHERE report_id = ?').all(reportId);
  res.status(201).json({ ...report, tasks: savedTasks, attachments: [] });
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const { client_id, summary, blockers, total_hours, tasks } = req.body;
  const existing = db.prepare('SELECT * FROM daily_reports WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  db.prepare(`
    UPDATE daily_reports SET client_id = ?, summary = ?, blockers = ?, total_hours = ?
    WHERE id = ?
  `).run(
    client_id !== undefined ? (client_id || null) : existing.client_id,
    summary ?? existing.summary,
    blockers ?? existing.blockers,
    total_hours ?? existing.total_hours,
    req.params.id
  );

  if (tasks !== undefined) {
    db.prepare('DELETE FROM report_tasks WHERE report_id = ?').run(req.params.id);
    const insertTask = db.prepare('INSERT INTO report_tasks (report_id, description, hours) VALUES (?, ?, ?)');
    const insertTasks = db.transaction((tasks) => tasks.forEach(t => insertTask.run(req.params.id, t.description, t.hours || 0)));
    insertTasks(tasks);
  }

  const report = db.prepare(`
    SELECT dr.*, c.name as client_name FROM daily_reports dr
    LEFT JOIN clients c ON dr.client_id = c.id WHERE dr.id = ?
  `).get(req.params.id);
  const savedTasks = db.prepare('SELECT * FROM report_tasks WHERE report_id = ?').all(req.params.id);
  const attachments = db.prepare('SELECT * FROM attachments WHERE report_id = ?').all(req.params.id);
  res.json({ ...report, tasks: savedTasks, attachments });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM daily_reports WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
