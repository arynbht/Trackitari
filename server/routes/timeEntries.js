const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');
const { generateTimeLogPDF } = require('../services/pdfService');

router.get('/', (req, res) => {
  const db = getDb();
  const { client_id, date_from, date_to, status, project } = req.query;

  let query = `
    SELECT te.*, c.name as client_name
    FROM time_entries te
    LEFT JOIN clients c ON te.client_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (client_id) { query += ' AND te.client_id = ?'; params.push(client_id); }
  if (date_from) { query += ' AND te.date >= ?'; params.push(date_from); }
  if (date_to) { query += ' AND te.date <= ?'; params.push(date_to); }
  if (status) { query += ' AND te.status = ?'; params.push(status); }
  if (project) { query += ' AND te.project LIKE ?'; params.push(`%${project}%`); }

  query += ' ORDER BY te.date DESC, te.created_at DESC';

  const entries = db.prepare(query).all(...params);
  const totals = db.prepare(`
    SELECT COALESCE(SUM(hours), 0) as total_hours, COALESCE(SUM(amount), 0) as total_amount
    FROM time_entries te WHERE 1=1
    ${client_id ? 'AND te.client_id = ?' : ''}
  `).get(...(client_id ? [client_id] : []));

  res.json({ entries, totals });
});

router.get('/export/csv', (req, res) => {
  const db = getDb();
  const entries = db.prepare(`
    SELECT te.date, c.name as client, te.project, te.task,
           te.start_time, te.end_time, te.hours, te.rate, te.amount, te.status, te.notes
    FROM time_entries te
    LEFT JOIN clients c ON te.client_id = c.id
    ORDER BY te.date DESC
  `).all();

  const headers = ['Date','Client','Project','Task','Start','End','Hours','Rate','Amount','Status','Notes'];
  const rows = entries.map(e => [
    e.date, e.client || '', e.project, e.task,
    e.start_time, e.end_time, e.hours,
    (e.rate / 100).toFixed(2), (e.amount / 100).toFixed(2),
    e.status, e.notes
  ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));

  const csv = [headers.join(','), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="time-entries.csv"');
  res.send(csv);
});

router.post('/export/pdf', async (req, res) => {
  const db = getDb();
  const { ids } = req.body;

  let entries;
  if (Array.isArray(ids) && ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',');
    entries = db.prepare(`
      SELECT te.*, c.name as client_name
      FROM time_entries te
      LEFT JOIN clients c ON te.client_id = c.id
      WHERE te.id IN (${placeholders})
      ORDER BY te.date ASC
    `).all(...ids);
  } else {
    entries = db.prepare(`
      SELECT te.*, c.name as client_name
      FROM time_entries te
      LEFT JOIN clients c ON te.client_id = c.id
      ORDER BY te.date ASC
    `).all();
  }

  const settingsRows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(settingsRows.map(r => [r.key, r.value]));

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="time-report.pdf"');

  try {
    await generateTimeLogPDF({ entries, settings }, res);
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: 'PDF generation failed' });
  }
});

router.post('/', (req, res) => {
  const db = getDb();
  const { client_id, project = '', task = '', date, start_time = '', end_time = '', hours = 0, rate = 0, status = 'Uninvoiced', notes = '' } = req.body;
  if (!date) return res.status(400).json({ error: 'Date is required' });

  const rateCents = Math.round(rate * 100);
  const amount = Math.round(hours * rateCents);

  const result = db.prepare(`
    INSERT INTO time_entries (client_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(client_id || null, project, task, date, start_time, end_time, hours, rateCents, amount, status, notes);

  const entry = db.prepare(`
    SELECT te.*, c.name as client_name FROM time_entries te
    LEFT JOIN clients c ON te.client_id = c.id
    WHERE te.id = ?
  `).get(result.lastInsertRowid);

  res.status(201).json(entry);
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const { client_id, project, task, date, start_time, end_time, hours, rate, status, notes } = req.body;
  const newHours = hours !== undefined ? hours : existing.hours;
  const newRate = rate !== undefined ? Math.round(rate * 100) : existing.rate;
  const newAmount = Math.round(newHours * newRate);

  db.prepare(`
    UPDATE time_entries SET
      client_id = ?, project = ?, task = ?, date = ?,
      start_time = ?, end_time = ?, hours = ?, rate = ?, amount = ?, status = ?, notes = ?
    WHERE id = ?
  `).run(
    client_id !== undefined ? (client_id || null) : existing.client_id,
    project ?? existing.project, task ?? existing.task,
    date ?? existing.date, start_time ?? existing.start_time,
    end_time ?? existing.end_time, newHours, newRate, newAmount,
    status ?? existing.status, notes ?? existing.notes,
    req.params.id
  );

  const entry = db.prepare(`
    SELECT te.*, c.name as client_name FROM time_entries te
    LEFT JOIN clients c ON te.client_id = c.id
    WHERE te.id = ?
  `).get(req.params.id);
  res.json(entry);
});

router.patch('/bulk-status', (req, res) => {
  const db = getDb();
  const { ids, status } = req.body;
  if (!Array.isArray(ids) || !status) return res.status(400).json({ error: 'ids array and status required' });

  const update = db.prepare('UPDATE time_entries SET status = ? WHERE id = ?');
  const updateMany = db.transaction((ids) => ids.forEach(id => update.run(status, id)));
  updateMany(ids);
  res.json({ success: true, updated: ids.length });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM time_entries WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
