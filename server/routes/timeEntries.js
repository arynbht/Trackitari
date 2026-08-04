const express = require('express');
const router = express.Router();
const { db } = require('../db/database');
const { generateTimeLogPDF } = require('../services/pdfService');
const { logActivity } = require('../services/activityLog');

async function applyViewerRestrictions(user, whereClause, args) {
  let where = whereClause;
  if (user.role === 'viewer') {
    if (user.viewer_link_id) {
      const { rows: allowedClients } = await db.execute({
        sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
        args: [user.viewer_link_id]
      });
      if (allowedClients.length > 0) {
        const clientIds = allowedClients.map(c => c.client_id);
        const placeholders = clientIds.map(() => '?').join(',');
        where += ` AND te.client_id IN (${placeholders})`;
        args.push(...clientIds);
      }

      const { rows: allowedEntries } = await db.execute({
        sql: 'SELECT time_entry_id FROM viewer_link_time_entries WHERE viewer_link_id = ?',
        args: [user.viewer_link_id]
      });
      if (allowedEntries.length > 0) {
        const entryIds = allowedEntries.map(e => e.time_entry_id);
        const placeholders = entryIds.map(() => '?').join(',');
        where += ` AND te.id IN (${placeholders})`;
        args.push(...entryIds);
      }
    } else if (user.viewer_link_client_id) {
      where += ' AND te.client_id = ?';
      args.push(user.viewer_link_client_id);
    }

    if (user.viewer_link_project) {
      where += ' AND te.project = ?';
      args.push(user.viewer_link_project);
    }
  }
  return where;
}

function applyUserScope(user, whereClause, args) {
  if (user.role === 'member') {
    args.push(user.user_id);
    return whereClause + ' AND te.user_id = ?';
  }
  return whereClause;
}

router.get('/', async (req, res, next) => {
  try {
    const { client_id, date_from, date_to, status, project, approval_status } = req.query;

    let where = ' WHERE te.account_id = ?';
    const args = [req.user.account_id];

    if (client_id) { where += ' AND te.client_id = ?'; args.push(client_id); }
    if (date_from) { where += ' AND te.date >= ?'; args.push(date_from); }
    if (date_to) { where += ' AND te.date <= ?'; args.push(date_to); }
    if (status) { where += ' AND te.status = ?'; args.push(status); }
    if (project) { where += ' AND te.project LIKE ?'; args.push(`%${project}%`); }
    if (approval_status) { where += ' AND te.approval_status = ?'; args.push(approval_status); }

    where = applyUserScope(req.user, where, args);
    where = await applyViewerRestrictions(req.user, where, args);

    const query = `SELECT te.*, c.name as client_name, u.name as user_name, t.name as task_name
                   FROM time_entries te
                   LEFT JOIN clients c ON te.client_id = c.id
                   LEFT JOIN users u ON te.user_id = u.id
                   LEFT JOIN tasks t ON te.task_id = t.id
                   ${where} ORDER BY te.date DESC, te.created_at DESC`;
    const { rows: entries } = await db.execute({ sql: query, args });

    const totalsQuery = `SELECT COALESCE(SUM(hours), 0) as total_hours, COALESCE(SUM(amount), 0) as total_amount FROM time_entries te${where}`;
    const { rows: [totals] } = await db.execute({ sql: totalsQuery, args });

    res.json({ entries, totals });
  } catch (err) { next(err); }
});

router.get('/export/csv', async (req, res, next) => {
  try {
    let where = ' WHERE te.account_id = ?';
    const args = [req.user.account_id];

    where = applyUserScope(req.user, where, args);
    where = await applyViewerRestrictions(req.user, where, args);

    const { rows: entries } = await db.execute({
      sql: `SELECT te.date, c.name as client, te.project, te.task,
                   te.start_time, te.end_time, te.hours, te.rate, te.amount, te.status, te.notes, te.approval_status
            FROM time_entries te
            LEFT JOIN clients c ON te.client_id = c.id
            ${where} ORDER BY te.date DESC`,
      args,
    });

    const headers = ['Date', 'Client', 'Project', 'Task', 'Start', 'End', 'Hours', 'Rate', 'Amount', 'Status', 'Notes', 'Approval'];
    const rows = entries.map(e => [
      e.date, e.client || '', e.project, e.task,
      e.start_time, e.end_time, e.hours,
      (e.rate / 100).toFixed(2), (e.amount / 100).toFixed(2),
      e.status, e.notes, e.approval_status,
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
    let where = ' WHERE te.account_id = ?';
    const args = [req.user.account_id];

    where = applyUserScope(req.user, where, args);
    where = await applyViewerRestrictions(req.user, where, args);

    if (Array.isArray(ids) && ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      where += ` AND te.id IN (${placeholders})`;
      args.push(...ids);
    }

    const { rows: entries } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id ${where} ORDER BY te.date ASC`,
      args,
    });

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
    const { client_id, project_id, task_id, project = '', task = '', date, start_time = '', end_time = '', hours = 0, rate = 0, status = 'Uninvoiced', notes = '' } = req.body;
    if (!date) return res.status(400).json({ error: 'Date is required' });

    if (client_id) {
      const { rows: [cl] } = await db.execute({ sql: 'SELECT require_time_notes FROM clients WHERE id = ? AND account_id = ?', args: [client_id, req.user.account_id] });
      if (cl?.require_time_notes && !notes?.trim()) return res.status(400).json({ error: 'Notes are required for this client' });
    }

    // Resolve effective rate: task rate overrides project/manual rate when task_id provided
    let effectiveRateCents = Math.round(rate * 100);
    if (task_id) {
      const { rows: [taskRow] } = await db.execute({ sql: 'SELECT rate FROM tasks WHERE id = ? AND account_id = ?', args: [task_id, req.user.account_id] });
      if (taskRow?.rate !== null && taskRow?.rate !== undefined) effectiveRateCents = Number(taskRow.rate);
    }

    const amount = Math.round(hours * effectiveRateCents);
    const approvalStatus = req.user.role === 'member' ? 'pending' : 'approved';

    const result = await db.execute({
      sql: `INSERT INTO time_entries (account_id, user_id, client_id, project_id, task_id, project, task, date, start_time, end_time, hours, rate, amount, status, notes, approval_status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, req.user.user_id, client_id || null, project_id || null, task_id || null, project, task, date, start_time, end_time, hours, effectiveRateCents, amount, status, notes, approvalStatus],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [entry] } = await db.execute({
      sql: `SELECT te.*, c.name as client_name, u.name as user_name, t.name as task_name
            FROM time_entries te
            LEFT JOIN clients c ON te.client_id = c.id
            LEFT JOIN users u ON te.user_id = u.id
            LEFT JOIN tasks t ON te.task_id = t.id
            WHERE te.id = ?`,
      args: [id],
    });
    logActivity(req.user.account_id, req.user.user_id, 'time_entry.created', 'time_entry', id, { date, hours });
    res.status(201).json(entry);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM time_entries WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { client_id, project_id, task_id, project, task, date, start_time, end_time, hours, rate, status, notes } = req.body;

    const effectiveClientId = client_id !== undefined ? (client_id || null) : existing.client_id;
    if (effectiveClientId) {
      const { rows: [cl] } = await db.execute({ sql: 'SELECT require_time_notes FROM clients WHERE id = ? AND account_id = ?', args: [effectiveClientId, req.user.account_id] });
      const effectiveNotes = notes !== undefined ? notes : existing.notes;
      if (cl?.require_time_notes && !effectiveNotes?.trim()) return res.status(400).json({ error: 'Notes are required for this client' });
    }

    const newHours = hours !== undefined ? hours : existing.hours;

    // Resolve effective rate with task override
    let newRate = rate !== undefined ? Math.round(rate * 100) : existing.rate;
    const effectiveTaskId = task_id !== undefined ? (task_id || null) : existing.task_id;
    if (effectiveTaskId) {
      const { rows: [taskRow] } = await db.execute({ sql: 'SELECT rate FROM tasks WHERE id = ? AND account_id = ?', args: [effectiveTaskId, req.user.account_id] });
      if (taskRow?.rate !== null && taskRow?.rate !== undefined) newRate = Number(taskRow.rate);
    }

    const newAmount = Math.round(newHours * newRate);
    const newApproval = req.user.role === 'member' ? 'pending' : existing.approval_status;

    await db.execute({
      sql: `UPDATE time_entries SET client_id = ?, project_id = ?, task_id = ?, project = ?, task = ?, date = ?, start_time = ?, end_time = ?,
            hours = ?, rate = ?, amount = ?, status = ?, notes = ?, approval_status = ? WHERE id = ?`,
      args: [
        effectiveClientId,
        project_id !== undefined ? (project_id || null) : existing.project_id,
        effectiveTaskId,
        project ?? existing.project, task ?? existing.task,
        date ?? existing.date, start_time ?? existing.start_time,
        end_time ?? existing.end_time, newHours, newRate, newAmount,
        status ?? existing.status, notes ?? existing.notes, newApproval,
        req.params.id,
      ],
    });

    const { rows: [entry] } = await db.execute({
      sql: `SELECT te.*, c.name as client_name, u.name as user_name, t.name as task_name
            FROM time_entries te
            LEFT JOIN clients c ON te.client_id = c.id
            LEFT JOIN users u ON te.user_id = u.id
            LEFT JOIN tasks t ON te.task_id = t.id
            WHERE te.id = ?`,
      args: [req.params.id],
    });
    res.json(entry);
  } catch (err) { next(err); }
});

router.patch('/bulk-status', async (req, res, next) => {
  try {
    const { ids, status } = req.body;
    if (!Array.isArray(ids) || !status) return res.status(400).json({ error: 'ids array and status required' });

    const userFilter = req.user.role === 'member' ? 'AND user_id = ?' : '';
    const baseArgs = req.user.role === 'member'
      ? [status, req.user.account_id, req.user.user_id]
      : [status, req.user.account_id];

    await db.batch(ids.map(id => ({
      sql: `UPDATE time_entries SET status = ? WHERE id = ? AND account_id = ? ${userFilter}`,
      args: [...baseArgs, id],
    })), 'write');

    res.json({ success: true, updated: ids.length });
  } catch (err) { next(err); }
});

// Admin-only: approve, reject (with reason), or reset to pending
router.patch('/bulk-approve', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { ids, approval_status, rejection_reason = '' } = req.body;
    if (!Array.isArray(ids) || !['approved', 'pending', 'rejected'].includes(approval_status)) {
      return res.status(400).json({ error: 'ids array and approval_status (approved|pending|rejected) required' });
    }

    await db.batch(ids.map(id => ({
      sql: 'UPDATE time_entries SET approval_status = ?, rejection_reason = ? WHERE id = ? AND account_id = ?',
      args: [approval_status, approval_status === 'rejected' ? rejection_reason : '', id, req.user.account_id],
    })), 'write');

    logActivity(req.user.account_id, req.user.user_id, `time_entry.${approval_status}`, 'time_entry', null, { ids, rejection_reason });
    res.json({ success: true, updated: ids.length });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT user_id FROM time_entries WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });

    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await db.execute({ sql: 'DELETE FROM time_entries WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
