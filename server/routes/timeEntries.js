const express = require('express');
const router = express.Router();
const { db } = require('../db/database');
const { generateTimeLogPDF } = require('../services/pdfService');

router.get('/', async (req, res, next) => {
  try {
    const { client_id, date_from, date_to, status, project } = req.query;

    let query = `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE 1=1`;
    const args = [];

    if (client_id) { query += ' AND te.client_id = ?'; args.push(client_id); }
    if (date_from) { query += ' AND te.date >= ?'; args.push(date_from); }
    if (date_to) { query += ' AND te.date <= ?'; args.push(date_to); }
    if (status) { query += ' AND te.status = ?'; args.push(status); }
    if (project) { query += ' AND te.project LIKE ?'; args.push(`%${project}%`); }
    query += ' ORDER BY te.date DESC, te.created_at DESC';

    const { rows: entries } = await db.execute({ sql: query, args });

    const totalsQuery = `SELECT COALESCE(SUM(hours), 0) as total_hours, COALESCE(SUM(amount), 0) as total_amount FROM time_entries te WHERE 1=1${client_id ? ' AND te.client_id = ?' : ''}`;
    const { rows: [totals] } = await db.execute({ sql: totalsQuery, args: client_id ? [client_id] : [] });

    res.json({ entries, totals });
  } catch (err) { next(err); }
});

router.get('/export/csv', async (req, res, next) => {
  try {
    const { rows: entries } = await db.execute(`
      SELECT te.date, c.name as client, te.project, te.task,
             te.start_time, te.end_time, te.hours, te.rate, te.amount, te.status, te.notes
      FROM time_entries te
      LEFT JOIN clients c ON te.client_id = c.id
      ORDER BY te.date DESC
    `);

    const headers = ['Date', 'Client', 'Project', 'Task', 'Start', 'End', 'Hours', 'Rate', 'Amount', 'Status', 'Notes'];
    const rows = entries.map(e => [
      e.date, e.client || '', e.project, e.task,
      e.start_time, e.end_time, e.hours,
      (e.rate / 100).toFixed(2), (e.amount / 100).toFixed(2),
      e.status, e.notes,
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));

    const csv = [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="time-entries.csv"');
    res.send(csv);
  } catch (err) { next(err); }
});

router.post('/export/pdf', async (req, res, next) => {
  try {
    const { ids } = req.body;
    let entries;
    if (Array.isArray(ids) && ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      ({ rows: entries } = await db.execute({
        sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.id IN (${placeholders}) ORDER BY te.date ASC`,
        args: ids,
      }));
    } else {
      ({ rows: entries } = await db.execute(
        `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id ORDER BY te.date ASC`
      ));
    }

    const { rows: settingsRows } = await db.execute('SELECT key, value FROM settings');
    const settings = Object.fromEntries(settingsRows.map(r => [r.key, r.value]));

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="time-report.pdf"');

    await generateTimeLogPDF({ entries, settings }, res);
  } catch (err) {
    if (!res.headersSent) next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { client_id, project = '', task = '', date, start_time = '', end_time = '', hours = 0, rate = 0, status = 'Uninvoiced', notes = '' } = req.body;
    if (!date) return res.status(400).json({ error: 'Date is required' });

    const rateCents = Math.round(rate * 100);
    const amount = Math.round(hours * rateCents);

    const result = await db.execute({
      sql: 'INSERT INTO time_entries (client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [client_id || null, project, task, date, start_time, end_time, hours, rateCents, amount, status, notes],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [entry] } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.id = ?`,
      args: [id],
    });
    res.status(201).json(entry);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM time_entries WHERE id = ?', args: [req.params.id] });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const { client_id, project, task, date, start_time, end_time, hours, rate, status, notes } = req.body;
    const newHours = hours !== undefined ? hours : existing.hours;
    const newRate = rate !== undefined ? Math.round(rate * 100) : existing.rate;
    const newAmount = Math.round(newHours * newRate);

    await db.execute({
      sql: `UPDATE time_entries SET client_id = ?, project = ?, task = ?, date = ?, start_time = ?, end_time = ?, hours = ?, rate = ?, amount = ?, status = ?, notes = ? WHERE id = ?`,
      args: [
        client_id !== undefined ? (client_id || null) : existing.client_id,
        project ?? existing.project, task ?? existing.task,
        date ?? existing.date, start_time ?? existing.start_time,
        end_time ?? existing.end_time, newHours, newRate, newAmount,
        status ?? existing.status, notes ?? existing.notes,
        req.params.id,
      ],
    });

    const { rows: [entry] } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.id = ?`,
      args: [req.params.id],
    });
    res.json(entry);
  } catch (err) { next(err); }
});

router.patch('/bulk-status', async (req, res, next) => {
  try {
    const { ids, status } = req.body;
    if (!Array.isArray(ids) || !status) return res.status(400).json({ error: 'ids array and status required' });

    await db.batch(ids.map(id => ({
      sql: 'UPDATE time_entries SET status = ? WHERE id = ?',
      args: [status, id],
    })), 'write');

    res.json({ success: true, updated: ids.length });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({ sql: 'DELETE FROM time_entries WHERE id = ?', args: [req.params.id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
