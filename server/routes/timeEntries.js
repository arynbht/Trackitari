const express = require('express');
const router = express.Router();
const { db } = require('../db/database');
const { generateTimeLogPDF } = require('../services/pdfService');

router.get('/', async (req, res, next) => {
  try {
    const { client_id, date_from, date_to, status, project } = req.query;

    let where = ' WHERE te.account_id = ?';
    const args = [req.user.account_id];

    if (client_id) { where += ' AND te.client_id = ?'; args.push(client_id); }
    if (date_from) { where += ' AND te.date >= ?'; args.push(date_from); }
    if (date_to) { where += ' AND te.date <= ?'; args.push(date_to); }
    if (status) { where += ' AND te.status = ?'; args.push(status); }
    if (project) { where += ' AND te.project LIKE ?'; args.push(`%${project}%`); }

    const query = `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id${where} ORDER BY te.date DESC, te.created_at DESC`;
    const { rows: entries } = await db.execute({ sql: query, args });

    const totalsQuery = `SELECT COALESCE(SUM(hours), 0) as total_hours, COALESCE(SUM(amount), 0) as total_amount FROM time_entries te${where}`;
    const { rows: [totals] } = await db.execute({ sql: totalsQuery, args });

    res.json({ entries, totals });
  } catch (err) { next(err); }
});

router.get('/export/csv', async (req, res, next) => {
  try {
    const { rows: entries } = await db.execute({
      sql: `
        SELECT te.date, c.name as client, te.project, te.task,
               te.start_time, te.end_time, te.hours, te.rate, te.amount, te.status, te.notes
        FROM time_entries te
        LEFT JOIN clients c ON te.client_id = c.id
        WHERE te.account_id = ?
        ORDER BY te.date DESC
      `,
      args: [req.user.account_id],
    });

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
        sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.account_id = ? AND te.id IN (${placeholders}) ORDER BY te.date ASC`,
        args: [req.user.account_id, ...ids],
      }));
    } else {
      ({ rows: entries } = await db.execute({
        sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.account_id = ? ORDER BY te.date ASC`,
        args: [req.user.account_id],
      }));
    }

    const { rows: settingsRows } = await db.execute({ sql: 'SELECT key, value FROM settings WHERE account_id = ?', args: [req.user.account_id] });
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
      sql: 'INSERT INTO time_entries (account_id, client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [req.user.account_id, client_id || null, project, task, date, start_time, end_time, hours, rateCents, amount, status, notes],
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
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM time_entries WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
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
      sql: 'UPDATE time_entries SET status = ? WHERE id = ? AND account_id = ?',
      args: [status, id, req.user.account_id],
    })), 'write');

    res.json({ success: true, updated: ids.length });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({ sql: 'DELETE FROM time_entries WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
