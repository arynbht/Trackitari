const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

// GET /api/search?q=query
router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q || q.length < 2) {
      return res.json({ clients: [], projects: [], invoices: [], estimates: [], dailyReports: [], timeEntries: [], expenses: [] });
    }

    const accountId = req.user.account_id;
    const searchPattern = `%${q}%`;

    // 1. Clients
    const { rows: clients } = await db.execute({
      sql: `SELECT id, name, status, contract_type FROM clients WHERE account_id = ? AND (name LIKE ? OR notes LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern]
    });

    // 2. Projects
    const { rows: projects } = await db.execute({
      sql: `SELECT p.id, p.name, p.billing_method, c.name as client_name
            FROM projects p
            LEFT JOIN clients c ON p.client_id = c.id
            WHERE p.account_id = ? AND p.name LIKE ? LIMIT 5`,
      args: [accountId, searchPattern]
    });

    // 3. Invoices
    const { rows: invoices } = await db.execute({
      sql: `SELECT i.id, i.invoice_number, i.status, i.total, c.name as client_name
            FROM invoices i
            LEFT JOIN clients c ON i.client_id = c.id
            WHERE i.account_id = ? AND (i.invoice_number LIKE ? OR c.name LIKE ? OR i.notes LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern, searchPattern]
    });

    // 4. Estimates
    const { rows: estimates } = await db.execute({
      sql: `SELECT e.id, e.estimate_number, e.status, e.total, c.name as client_name
            FROM estimates e
            LEFT JOIN clients c ON e.client_id = c.id
            WHERE e.account_id = ? AND (e.estimate_number LIKE ? OR c.name LIKE ? OR e.notes LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern, searchPattern]
    });

    // 5. Daily Reports
    const { rows: dailyReports } = await db.execute({
      sql: `SELECT r.id, r.date, r.summary, r.blockers, c.name as client_name
            FROM daily_reports r
            LEFT JOIN clients c ON r.client_id = c.id
            WHERE r.account_id = ? AND (r.summary LIKE ? OR r.blockers LIKE ? OR r.date LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern, searchPattern]
    });

    // 6. Time Entries
    const { rows: timeEntries } = await db.execute({
      sql: `SELECT te.id, te.task, te.project, te.date, te.hours, te.amount, c.name as client_name
            FROM time_entries te
            LEFT JOIN clients c ON te.client_id = c.id
            WHERE te.account_id = ? AND (te.task LIKE ? OR te.project LIKE ? OR te.notes LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern, searchPattern]
    });

    // 7. Expenses
    const { rows: expenses } = await db.execute({
      sql: `SELECT ex.id, ex.category, ex.amount, ex.date, ex.notes, c.name as client_name
            FROM expenses ex
            LEFT JOIN clients c ON ex.client_id = c.id
            WHERE ex.account_id = ? AND (ex.category LIKE ? OR ex.notes LIKE ? OR c.name LIKE ?) LIMIT 5`,
      args: [accountId, searchPattern, searchPattern, searchPattern]
    });

    res.json({
      clients,
      projects,
      invoices,
      estimates,
      dailyReports,
      timeEntries,
      expenses,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
