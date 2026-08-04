const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const router = express.Router();
const { db } = require('../db/database');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function toDateStr(raw) {
  if (!raw) return new Date().toISOString().split('T')[0];
  const d = new Date(raw);
  return isNaN(d.getTime()) ? new Date().toISOString().split('T')[0] : d.toISOString().split('T')[0];
}

function parseHours(raw) {
  const n = parseFloat(raw);
  return isNaN(n) ? 0 : n;
}

// GET /api/imports — list import batches for this account
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.execute({
      sql: `SELECT b.*, u.name as imported_by,
              (SELECT COUNT(*) FROM import_batch_items WHERE batch_id = b.id) as item_count
            FROM import_batches b
            LEFT JOIN users u ON b.user_id = u.id
            WHERE b.account_id = ?
            ORDER BY b.created_at DESC`,
      args: [req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /api/imports/harvest — import Harvest CSV export
// Expected columns (case-insensitive): Date, Client, Project, Task, Notes, Hours
router.post('/harvest', upload.single('file'), async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const text = req.file.buffer.toString('utf-8');
    const records = parse(text, { columns: true, skip_empty_lines: true, trim: true });
    if (records.length === 0) return res.status(400).json({ error: 'No rows found in CSV' });

    // Normalize headers to lowercase for lookup
    function col(record, ...names) {
      const normalized = Object.fromEntries(Object.entries(record).map(([k, v]) => [k.toLowerCase().trim(), v]));
      for (const n of names) {
        if (normalized[n] !== undefined) return normalized[n];
      }
      return '';
    }

    const accountId = req.user.account_id;
    const clientCache = {};
    const projectCache = {};
    const batchItems = [];

    const batchResult = await db.execute({
      sql: 'INSERT INTO import_batches (account_id, user_id, type, filename, row_count) VALUES (?, ?, ?, ?, ?)',
      args: [accountId, req.user.user_id, 'harvest', req.file.originalname, records.length],
    });
    const batchId = Number(batchResult.lastInsertRowid);

    let imported = 0, skipped = 0;
    for (const record of records) {
      try {
        const clientName = col(record, 'client');
        const projectName = col(record, 'project');
        const notes = col(record, 'notes', 'description', 'task');
        const hours = parseHours(col(record, 'hours'));
        const dateStr = toDateStr(col(record, 'date'));
        const isBillable = col(record, 'billable?', 'billable').toLowerCase() !== 'no';

        if (!dateStr || hours <= 0) { skipped++; continue; }

        // Resolve or create client
        let clientId = null;
        if (clientName) {
          const cacheKey = clientName.toLowerCase();
          if (clientCache[cacheKey]) {
            clientId = clientCache[cacheKey];
          } else {
            const { rows: [existing] } = await db.execute({
              sql: 'SELECT id FROM clients WHERE account_id = ? AND LOWER(name) = ?',
              args: [accountId, cacheKey],
            });
            if (existing) {
              clientId = Number(existing.id);
            } else {
              const cr = await db.execute({
                sql: "INSERT INTO clients (account_id, name, status) VALUES (?, ?, 'Active')",
                args: [accountId, clientName],
              });
              clientId = Number(cr.lastInsertRowid);
              batchItems.push({ entity_type: 'client', entity_id: clientId });
            }
            clientCache[cacheKey] = clientId;
          }
        }

        // Resolve or create project
        let projectId = null;
        if (projectName && clientId) {
          const projKey = `${clientId}:${projectName.toLowerCase()}`;
          if (projectCache[projKey]) {
            projectId = projectCache[projKey];
          } else {
            const { rows: [existing] } = await db.execute({
              sql: 'SELECT id FROM projects WHERE account_id = ? AND client_id = ? AND LOWER(name) = ?',
              args: [accountId, clientId, projectName.toLowerCase()],
            });
            if (existing) {
              projectId = Number(existing.id);
            } else {
              const pr = await db.execute({
                sql: 'INSERT INTO projects (account_id, client_id, name) VALUES (?, ?, ?)',
                args: [accountId, clientId, projectName],
              });
              projectId = Number(pr.lastInsertRowid);
              batchItems.push({ entity_type: 'project', entity_id: projectId });
            }
            projectCache[projKey] = projectId;
          }
        }

        // Get account default rate
        const { rows: [rateRow] } = await db.execute({
          sql: "SELECT value FROM settings WHERE account_id = ? AND key = 'default_rate'",
          args: [accountId],
        });
        const rate = Math.round(parseFloat(rateRow?.value || '0') * 100);
        const amount = Math.round(hours * rate);

        const teResult = await db.execute({
          sql: `INSERT INTO time_entries (account_id, user_id, client_id, project_id, project, date, hours, rate, amount, notes, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [accountId, req.user.user_id, clientId, projectId, projectName, dateStr, hours, rate, amount, notes, isBillable ? 'Uninvoiced' : 'Non-billable'],
        });
        batchItems.push({ entity_type: 'time_entry', entity_id: Number(teResult.lastInsertRowid) });
        imported++;
      } catch (rowErr) {
        console.error('[import] row error:', rowErr.message);
        skipped++;
      }
    }

    if (batchItems.length > 0) {
      await db.batch(batchItems.map(item => ({
        sql: 'INSERT INTO import_batch_items (batch_id, entity_type, entity_id) VALUES (?, ?, ?)',
        args: [batchId, item.entity_type, item.entity_id],
      })), 'write');
    }

    await db.execute({ sql: 'UPDATE import_batches SET row_count = ? WHERE id = ?', args: [imported, batchId] });
    res.status(201).json({ batch_id: batchId, imported, skipped });
  } catch (err) { next(err); }
});

// DELETE /api/imports/:id — revert an import batch
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const { rows: [batch] } = await db.execute({
      sql: 'SELECT * FROM import_batches WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!batch) return res.status(404).json({ error: 'Batch not found' });

    const { rows: items } = await db.execute({
      sql: 'SELECT * FROM import_batch_items WHERE batch_id = ?',
      args: [req.params.id],
    });

    // Delete in reverse dependency order
    const byType = {};
    for (const item of items) {
      if (!byType[item.entity_type]) byType[item.entity_type] = [];
      byType[item.entity_type].push(Number(item.entity_id));
    }

    for (const id of byType['time_entry'] || []) {
      await db.execute({ sql: 'DELETE FROM time_entries WHERE id = ? AND account_id = ?', args: [id, req.user.account_id] });
    }
    for (const id of byType['expense'] || []) {
      await db.execute({ sql: 'DELETE FROM expenses WHERE id = ? AND account_id = ?', args: [id, req.user.account_id] });
    }
    for (const id of byType['project'] || []) {
      await db.execute({ sql: 'DELETE FROM projects WHERE id = ? AND account_id = ?', args: [id, req.user.account_id] });
    }
    for (const id of byType['client'] || []) {
      await db.execute({ sql: 'DELETE FROM clients WHERE id = ? AND account_id = ?', args: [id, req.user.account_id] });
    }

    await db.execute({ sql: 'DELETE FROM import_batches WHERE id = ?', args: [req.params.id] });
    res.json({ success: true, reverted: items.length });
  } catch (err) { next(err); }
});

module.exports = router;
