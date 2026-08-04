const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

// GET /api/reports/utilization?from=&to=
router.get('/utilization', async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const args = [req.user.account_id];
    let dateFilter = '';
    if (from) { dateFilter += ' AND te.date >= ?'; args.push(from); }
    if (to) { dateFilter += ' AND te.date <= ?'; args.push(to); }

    const { rows } = await db.execute({
      sql: `SELECT
              u.id as user_id, u.name as user_name,
              SUM(te.hours) as total_hours,
              SUM(CASE WHEN te.status != 'Non-billable' THEN te.hours ELSE 0 END) as billable_hours
            FROM time_entries te
            JOIN users u ON te.user_id = u.id
            WHERE te.account_id = ? ${dateFilter}
            GROUP BY u.id, u.name
            ORDER BY total_hours DESC`,
      args,
    });

    const weekArgs = [req.user.account_id];
    let weekFilter = '';
    if (from) { weekFilter += ' AND date >= ?'; weekArgs.push(from); }
    if (to) { weekFilter += ' AND date <= ?'; weekArgs.push(to); }

    const { rows: weekly } = await db.execute({
      sql: `SELECT
              strftime('%Y-%W', date) as week,
              SUM(hours) as total_hours,
              SUM(CASE WHEN status != 'Non-billable' THEN hours ELSE 0 END) as billable_hours
            FROM time_entries
            WHERE account_id = ? ${weekFilter}
            GROUP BY week
            ORDER BY week ASC`,
      args: weekArgs,
    });

    res.json({ by_user: rows, weekly });
  } catch (err) { next(err); }
});

// GET /api/reports/profitability?from=&to=
router.get('/profitability', async (req, res, next) => {
  try {
    const { from, to } = req.query;

    const { rows: byClient } = await db.execute({
      sql: `SELECT
              c.id as client_id, c.name as client_name,
              COALESCE(SUM(CASE WHEN i.status IN ('Paid','Sent','Overdue') THEN i.total ELSE 0 END), 0) as revenue,
              COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.client_id = c.id AND e.account_id = c.account_id), 0) as expenses
            FROM clients c
            LEFT JOIN invoices i ON i.client_id = c.id AND i.account_id = c.account_id
            WHERE c.account_id = ?
            GROUP BY c.id, c.name
            ORDER BY revenue DESC`,
      args: [req.user.account_id],
    });

    const { rows: byProject } = await db.execute({
      sql: `SELECT
              p.id as project_id, p.name as project_name,
              c.name as client_name,
              COALESCE(SUM(te.hours), 0) as total_hours,
              COALESCE(SUM(te.amount), 0) as revenue,
              COALESCE((SELECT SUM(amount) FROM expenses ex WHERE ex.project_id = p.id AND ex.account_id = p.account_id), 0) as expenses
            FROM projects p
            LEFT JOIN clients c ON p.client_id = c.id
            LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id AND te.status != 'Non-billable'
            WHERE p.account_id = ? AND p.archived = 0
            GROUP BY p.id, p.name
            ORDER BY revenue DESC`,
      args: [req.user.account_id],
    });

    res.json({ by_client: byClient, by_project: byProject });
  } catch (err) { next(err); }
});

// GET /api/reports/uninvoiced
router.get('/uninvoiced', async (req, res, next) => {
  try {
    const { rows } = await db.execute({
      sql: `SELECT
              c.id as client_id, c.name as client_name,
              SUM(te.hours) as hours,
              SUM(te.amount) as time_value,
              COALESCE((
                SELECT SUM(e.amount)
                FROM expenses e
                WHERE e.client_id = c.id AND e.billable = 1 AND e.invoice_id IS NULL AND e.account_id = te.account_id
              ), 0) as expense_value
            FROM time_entries te
            JOIN clients c ON te.client_id = c.id
            WHERE te.account_id = ? AND te.status = 'Uninvoiced'
            GROUP BY c.id, c.name
            ORDER BY time_value DESC`,
      args: [req.user.account_id],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

// GET /api/reports/by-person?from=&to=
router.get('/by-person', async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const isMember = req.user.role === 'member';
    const args = [req.user.account_id];
    let filter = '';
    if (isMember) { filter += ' AND te.user_id = ?'; args.push(req.user.user_id); }
    if (from) { filter += ' AND te.date >= ?'; args.push(from); }
    if (to) { filter += ' AND te.date <= ?'; args.push(to); }

    const { rows } = await db.execute({
      sql: `SELECT
              u.id as user_id, u.name as user_name,
              c.id as client_id, c.name as client_name,
              SUM(te.hours) as hours,
              SUM(te.amount) as amount
            FROM time_entries te
            JOIN users u ON te.user_id = u.id
            LEFT JOIN clients c ON te.client_id = c.id
            WHERE te.account_id = ? ${filter}
            GROUP BY u.id, u.name, c.id, c.name
            ORDER BY u.name, hours DESC`,
      args,
    });

    const byUser = {};
    for (const row of rows) {
      if (!byUser[row.user_id]) byUser[row.user_id] = { user_name: row.user_name, user_id: row.user_id, clients: [] };
      byUser[row.user_id].clients.push({ client_name: row.client_name || '(No client)', hours: Number(row.hours), amount: Number(row.amount) });
    }

    res.json(Object.values(byUser));
  } catch (err) { next(err); }
});

// GET /api/reports/contractor?from=&to=
// Hours and amount by contractor users
router.get('/contractor', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { from, to } = req.query;
    const args = [req.user.account_id];
    let filter = '';
    if (from) { filter += ' AND te.date >= ?'; args.push(from); }
    if (to) { filter += ' AND te.date <= ?'; args.push(to); }

    const { rows: contractors } = await db.execute({
      sql: `SELECT
              u.id as user_id, u.name as user_name, u.email as user_email,
              u.weekly_capacity_hours, u.timezone,
              COALESCE(SUM(te.hours), 0) as total_hours,
              COALESCE(SUM(te.amount), 0) as total_amount,
              COALESCE(SUM(CASE WHEN te.status != 'Non-billable' THEN te.hours ELSE 0 END), 0) as billable_hours
            FROM users u
            LEFT JOIN time_entries te ON te.user_id = u.id AND te.account_id = u.account_id ${filter}
            WHERE u.account_id = ? AND u.employee_type = 'contractor' AND u.is_active = 1
            GROUP BY u.id, u.name
            ORDER BY total_hours DESC`,
      args,
    });

    res.json(contractors);
  } catch (err) { next(err); }
});

// GET /api/reports/payments-received?from=&to=
router.get('/payments-received', async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { from, to } = req.query;
    const args = [req.user.account_id];
    let filter = '';
    if (from) { filter += ' AND ip.paid_at >= ?'; args.push(from); }
    if (to) { filter += ' AND ip.paid_at <= ?'; args.push(to); }

    const { rows } = await db.execute({
      sql: `SELECT
              ip.id, ip.invoice_id, ip.amount, ip.method, ip.paid_at, ip.notes,
              i.invoice_number, c.name as client_name
            FROM invoice_payments ip
            JOIN invoices i ON ip.invoice_id = i.id
            LEFT JOIN clients c ON i.client_id = c.id
            WHERE ip.account_id = ? ${filter}
            ORDER BY ip.paid_at DESC`,
      args,
    });

    const total = rows.reduce((sum, r) => sum + Number(r.amount), 0);
    res.json({ payments: rows, total });
  } catch (err) { next(err); }
});

module.exports = router;
