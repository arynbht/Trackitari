const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    let sql = `
      SELECT c.*,
        COALESCE(SUM(te.hours), 0) as total_hours,
        COALESCE(SUM(CASE WHEN i.status != 'Draft' THEN i.total ELSE 0 END), 0) as total_invoiced,
        COALESCE(SUM(i.paid), 0) as total_paid,
        COALESCE(SUM(i.balance), 0) as outstanding
      FROM clients c
      LEFT JOIN time_entries te ON te.client_id = c.id
      LEFT JOIN invoices i ON i.client_id = c.id
      WHERE c.account_id = ?
    `;
    const args = [req.user.account_id];

    if (req.user.role === 'viewer') {
      if (req.user.viewer_link_id) {
        const { rows: allowedClients } = await db.execute({
          sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedClients.length > 0) {
          const clientIds = allowedClients.map(c => c.client_id);
          const placeholders = clientIds.map(() => '?').join(',');
          sql += ` AND c.id IN (${placeholders})`;
          args.push(...clientIds);
        }
      } else if (req.user.viewer_link_client_id) {
        sql += ' AND c.id = ?';
        args.push(req.user.viewer_link_client_id);
      }
    }

    sql += `
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `;

    const { rows: clients } = await db.execute({ sql, args });
    res.json(clients);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (req.user.role === 'viewer') {
      if (req.user.viewer_link_id) {
        const { rows: allowedClients } = await db.execute({
          sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedClients.length > 0) {
          const clientIds = allowedClients.map(c => Number(c.client_id));
          if (!clientIds.includes(Number(req.params.id))) {
            return res.status(404).json({ error: 'Client not found' });
          }
        }
      } else if (req.user.viewer_link_client_id && Number(req.params.id) !== Number(req.user.viewer_link_client_id)) {
        return res.status(404).json({ error: 'Client not found' });
      }
    }
    const { rows: [client] } = await db.execute({ sql: 'SELECT * FROM clients WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!client) return res.status(404).json({ error: 'Client not found' });

    const { rows: timeEntries } = await db.execute({ sql: 'SELECT * FROM time_entries WHERE client_id = ? AND account_id = ? ORDER BY date DESC', args: [req.params.id, req.user.account_id] });
    const { rows: invoices } = await db.execute({ sql: 'SELECT * FROM invoices WHERE client_id = ? AND account_id = ? ORDER BY created_at DESC', args: [req.params.id, req.user.account_id] });
    const { rows: reports } = await db.execute({ sql: 'SELECT * FROM daily_reports WHERE client_id = ? AND account_id = ? ORDER BY date DESC', args: [req.params.id, req.user.account_id] });
    const { rows: projectRows } = await db.execute({
      sql: `SELECT p.*, COALESCE(SUM(te.hours), 0) as used_hours, COALESCE(SUM(te.amount), 0) as used_amount
            FROM projects p LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id
            WHERE p.client_id = ? AND p.account_id = ? GROUP BY p.id ORDER BY p.created_at DESC`,
      args: [req.params.id, req.user.account_id],
    });

    res.json({ ...client, timeEntries, invoices, reports, projects: projectRows });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, contract_type = 'Hourly', rate = 0, status = 'Active', address = '', notes = '', require_time_notes = 0 } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const result = await db.execute({
      sql: 'INSERT INTO clients (account_id, name, contract_type, rate, status, address, notes, require_time_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      args: [req.user.account_id, name, contract_type, Math.round(rate * 100), status, address, notes, require_time_notes ? 1 : 0],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [client] } = await db.execute({ sql: 'SELECT * FROM clients WHERE id = ?', args: [id] });
    res.status(201).json(client);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({ sql: 'SELECT * FROM clients WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!existing) return res.status(404).json({ error: 'Client not found' });

    const { name, contract_type, rate, status, address, notes, require_time_notes, color } = req.body;
    await db.execute({
      sql: 'UPDATE clients SET name = ?, contract_type = ?, rate = ?, status = ?, address = ?, notes = ?, require_time_notes = ?, color = ? WHERE id = ?',
      args: [
        name ?? existing.name,
        contract_type ?? existing.contract_type,
        rate !== undefined ? Math.round(rate * 100) : existing.rate,
        status ?? existing.status,
        address ?? existing.address,
        notes ?? existing.notes,
        require_time_notes !== undefined ? (require_time_notes ? 1 : 0) : existing.require_time_notes,
        color !== undefined ? color : (existing.color || ''),
        req.params.id,
      ],
    });
    const { rows: [client] } = await db.execute({ sql: 'SELECT * FROM clients WHERE id = ?', args: [req.params.id] });
    res.json(client);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({ sql: 'DELETE FROM clients WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
