const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const { q } = req.query;
    let where = ' WHERE dr.account_id = ?';
    const args = [req.user.account_id];

    if (q) {
      where += ' AND (dr.summary LIKE ? OR dr.blockers LIKE ?)';
      args.push(`%${q}%`, `%${q}%`);
    }

    // Members only see their own reports.
    if (req.user.role === 'member') {
      where += ' AND dr.user_id = ?';
      args.push(req.user.user_id);
    }

    if (req.user.role === 'viewer') {
      if (req.user.viewer_link_id) {
        // 1. Client filter
        const { rows: allowedClients } = await db.execute({
          sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedClients.length > 0) {
          const clientIds = allowedClients.map(c => c.client_id);
          const placeholders = clientIds.map(() => '?').join(',');
          where += ` AND dr.client_id IN (${placeholders})`;
          args.push(...clientIds);
        }

        // 2. Specific time entries / work log items filter
        const { rows: allowedEntries } = await db.execute({
          sql: 'SELECT time_entry_id FROM viewer_link_time_entries WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedEntries.length > 0) {
          // Find corresponding daily reports: only those reports whose date and client match allowed time entries!
          where += ` AND EXISTS (
            SELECT 1 FROM time_entries te
            JOIN viewer_link_time_entries vlte ON te.id = vlte.time_entry_id
            WHERE vlte.viewer_link_id = ?
              AND te.date = dr.date
              AND COALESCE(te.client_id, -1) = COALESCE(dr.client_id, -1)
          )`;
          args.push(req.user.viewer_link_id);
        }
      } else if (req.user.viewer_link_client_id) {
        where += ' AND dr.client_id = ?';
        args.push(req.user.viewer_link_client_id);
      }

      if (req.user.viewer_link_project) {
        where += ' AND (dr.id IN (SELECT DISTINCT report_id FROM report_tasks WHERE description LIKE ?) OR dr.summary LIKE ?)';
        args.push(`%${req.user.viewer_link_project}%`, `%${req.user.viewer_link_project}%`);
      }
    }

    const query = `SELECT dr.*, c.name as client_name, u.name as user_name
                   FROM daily_reports dr
                   LEFT JOIN clients c ON dr.client_id = c.id
                   LEFT JOIN users u ON dr.user_id = u.id
                   ${where} ORDER BY dr.date DESC`;
    const { rows: reports } = await db.execute({ sql: query, args });
    res.json(reports);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows: [report] } = await db.execute({
      sql: `SELECT dr.*, c.name as client_name, u.name as user_name
            FROM daily_reports dr
            LEFT JOIN clients c ON dr.client_id = c.id
            LEFT JOIN users u ON dr.user_id = u.id
            WHERE dr.id = ? AND dr.account_id = ?`,
      args: [req.params.id, req.user.account_id],
    });
    if (!report) return res.status(404).json({ error: 'Not found' });
    // Members can only view their own reports.
    if (req.user.role === 'member' && Number(report.user_id) !== req.user.user_id) {
      return res.status(404).json({ error: 'Not found' });
    }

    const { rows: tasks } = await db.execute({ sql: 'SELECT * FROM report_tasks WHERE report_id = ?', args: [req.params.id] });
    const { rows: attachments } = await db.execute({ sql: 'SELECT * FROM attachments WHERE report_id = ?', args: [req.params.id] });

    if (req.user.role === 'viewer') {
      if (req.user.viewer_link_id) {
        // 1. Check clients whitelist
        const { rows: allowedClients } = await db.execute({
          sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedClients.length > 0) {
          const clientIds = allowedClients.map(c => Number(c.client_id));
          if (!clientIds.includes(Number(report.client_id))) {
            return res.status(404).json({ error: 'Not found' });
          }
        }

        // 2. Check time entries whitelist (corresponding reports)
        const { rows: allowedEntries } = await db.execute({
          sql: 'SELECT time_entry_id FROM viewer_link_time_entries WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedEntries.length > 0) {
          const { rows: [matchingEntry] } = await db.execute({
            sql: `
              SELECT 1 FROM time_entries te
              JOIN viewer_link_time_entries vlte ON te.id = vlte.time_entry_id
              WHERE vlte.viewer_link_id = ?
                AND te.date = ?
                AND COALESCE(te.client_id, -1) = COALESCE(?, -1)
              LIMIT 1
            `,
            args: [req.user.viewer_link_id, report.date, report.client_id]
          });
          if (!matchingEntry) {
            return res.status(404).json({ error: 'Not found' });
          }
        }
      } else if (req.user.viewer_link_client_id && report.client_id !== req.user.viewer_link_client_id) {
        return res.status(404).json({ error: 'Not found' });
      }

      if (req.user.viewer_link_project) {
        const reportMatchesProject = (report.summary || '').toLowerCase().includes(req.user.viewer_link_project.toLowerCase()) ||
          tasks.some(t => (t.description || '').toLowerCase().includes(req.user.viewer_link_project.toLowerCase()));
        if (!reportMatchesProject) {
          return res.status(404).json({ error: 'Not found' });
        }
      }
    }

    res.json({ ...report, tasks, attachments });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { date, client_id, summary = '', blockers = '', total_hours = 0, tasks = [] } = req.body;
    if (!date) return res.status(400).json({ error: 'Date is required' });

    const { rows: [existing] } = await db.execute({
      sql: 'SELECT id FROM daily_reports WHERE date = ? AND account_id = ? AND user_id = ?',
      args: [date, req.user.account_id, req.user.user_id],
    });
    if (existing) return res.status(409).json({ error: 'A report for this date already exists', id: existing.id });

    const result = await db.execute({
      sql: 'INSERT INTO daily_reports (account_id, user_id, date, client_id, summary, blockers, total_hours) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [req.user.account_id, req.user.user_id, date, client_id || null, summary, blockers, total_hours],
    });
    const reportId = Number(result.lastInsertRowid);

    if (tasks.length > 0) {
      await db.batch(tasks.map(t => ({
        sql: 'INSERT INTO report_tasks (account_id, report_id, description, hours) VALUES (?, ?, ?, ?)',
        args: [req.user.account_id, reportId, t.description, t.hours || 0],
      })), 'write');
    }

    const { rows: [report] } = await db.execute({ sql: 'SELECT * FROM daily_reports WHERE id = ?', args: [reportId] });
    const { rows: savedTasks } = await db.execute({ sql: 'SELECT * FROM report_tasks WHERE report_id = ?', args: [reportId] });
    res.status(201).json({ ...report, tasks: savedTasks, attachments: [] });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM daily_reports WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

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
          sql: 'INSERT INTO report_tasks (account_id, report_id, description, hours) VALUES (?, ?, ?, ?)',
          args: [req.user.account_id, req.params.id, t.description, t.hours || 0],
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
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT user_id FROM daily_reports WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await db.execute({ sql: 'DELETE FROM daily_reports WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
