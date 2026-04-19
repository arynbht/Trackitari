const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

router.get('/', (req, res) => {
  const db = getDb();
  const clients = db.prepare(`
    SELECT c.*,
      COALESCE(SUM(te.hours), 0) as total_hours,
      COALESCE(SUM(CASE WHEN i.status != 'Draft' THEN i.total ELSE 0 END), 0) as total_invoiced,
      COALESCE(SUM(i.paid), 0) as total_paid,
      COALESCE(SUM(i.balance), 0) as outstanding
    FROM clients c
    LEFT JOIN time_entries te ON te.client_id = c.id
    LEFT JOIN invoices i ON i.client_id = c.id
    GROUP BY c.id
    ORDER BY c.created_at DESC
  `).all();
  res.json(clients);
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);
  if (!client) return res.status(404).json({ error: 'Client not found' });

  const timeEntries = db.prepare('SELECT * FROM time_entries WHERE client_id = ? ORDER BY date DESC').all(req.params.id);
  const invoices = db.prepare('SELECT * FROM invoices WHERE client_id = ? ORDER BY created_at DESC').all(req.params.id);
  const reports = db.prepare('SELECT * FROM daily_reports WHERE client_id = ? ORDER BY date DESC').all(req.params.id);

  res.json({ ...client, timeEntries, invoices, reports });
});

router.post('/', (req, res) => {
  const db = getDb();
  const { name, contract_type = 'Hourly', rate = 0, status = 'Active', address = '', notes = '' } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  const result = db.prepare(`
    INSERT INTO clients (name, contract_type, rate, status, address, notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name, contract_type, Math.round(rate * 100), status, address, notes);

  res.status(201).json(db.prepare('SELECT * FROM clients WHERE id = ?').get(result.lastInsertRowid));
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const { name, contract_type, rate, status, address, notes } = req.body;
  const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Client not found' });

  db.prepare(`
    UPDATE clients SET
      name = ?, contract_type = ?, rate = ?, status = ?, address = ?, notes = ?
    WHERE id = ?
  `).run(
    name ?? existing.name,
    contract_type ?? existing.contract_type,
    rate !== undefined ? Math.round(rate * 100) : existing.rate,
    status ?? existing.status,
    address ?? existing.address,
    notes ?? existing.notes,
    req.params.id
  );

  res.json(db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id));
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM clients WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
