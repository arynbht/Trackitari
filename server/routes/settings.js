const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

router.get('/', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(
    rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
  );
  res.json(settings);
});

router.put('/', (req, res) => {
  const db = getDb();
  const update = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  const updateAll = db.transaction((data) => {
    Object.entries(data)
      .filter(([key]) => !key.endsWith('_password'))
      .forEach(([key, value]) => update.run(key, String(value)));
  });
  updateAll(req.body);
  const rows = db.prepare('SELECT key, value FROM settings').all();
  res.json(Object.fromEntries(
    rows.filter(r => !r.key.endsWith('_password')).map(r => [r.key, r.value])
  ));
});

router.get('/export', (req, res) => {
  const db = getDb();
  const data = {
    clients: db.prepare('SELECT * FROM clients').all(),
    time_entries: db.prepare('SELECT * FROM time_entries').all(),
    daily_reports: db.prepare('SELECT * FROM daily_reports').all(),
    report_tasks: db.prepare('SELECT * FROM report_tasks').all(),
    invoices: db.prepare('SELECT * FROM invoices').all(),
    invoice_items: db.prepare('SELECT * FROM invoice_items').all(),
    attachments: db.prepare('SELECT * FROM attachments').all(),
    settings: db.prepare('SELECT * FROM settings').all(),
    exported_at: new Date().toISOString(),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="invoiceos-backup-${new Date().toISOString().split('T')[0]}.json"`);
  res.json(data);
});

router.post('/import', (req, res) => {
  const db = getDb();
  const { clients, time_entries, daily_reports, report_tasks, invoices, invoice_items, settings } = req.body;

  const importData = db.transaction(() => {
    if (clients) {
      db.prepare('DELETE FROM clients').run();
      const ins = db.prepare('INSERT OR REPLACE INTO clients (id, name, contract_type, rate, status, address, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      clients.forEach(c => ins.run(c.id, c.name, c.contract_type, c.rate, c.status, c.address, c.notes, c.created_at));
    }
    if (settings) {
      const ins = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      settings.forEach(s => ins.run(s.key, s.value));
    }
  });

  try {
    importData();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
