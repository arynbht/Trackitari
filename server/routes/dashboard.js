const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    const weekStartStr = weekStart.toISOString().split('T')[0];
    const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const sevenDaysLater = new Date(now);
    sevenDaysLater.setDate(now.getDate() + 7);
    const sevenDaysStr = sevenDaysLater.toISOString().split('T')[0];

    await db.execute({
      sql: `UPDATE invoices SET status = 'Overdue' WHERE status = 'Sent' AND due_date < ? AND due_date != ''`,
      args: [todayStr],
    });

    const { rows: [weekHours] } = await db.execute({
      sql: `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE date >= ?`,
      args: [weekStartStr],
    });
    const { rows: [monthEarned] } = await db.execute({
      sql: `SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE date >= ?`,
      args: [monthStartStr],
    });
    const { rows: [unpaidInvoices] } = await db.execute(
      `SELECT COUNT(*) as count FROM invoices WHERE status IN ('Sent', 'Overdue')`
    );
    const { rows: [activeClients] } = await db.execute(
      `SELECT COUNT(*) as count FROM clients WHERE status = 'Active'`
    );
    const { rows: todayEntries } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.date = ? ORDER BY te.created_at DESC`,
      args: [todayStr],
    });
    const { rows: upcomingInvoices } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.due_date BETWEEN ? AND ? AND i.status NOT IN ('Paid') ORDER BY i.due_date ASC`,
      args: [todayStr, sevenDaysStr],
    });

    res.json({
      weekHours: weekHours.total,
      monthEarned: monthEarned.total,
      unpaidInvoices: unpaidInvoices.count,
      activeClients: activeClients.count,
      todayEntries,
      upcomingInvoices,
    });
  } catch (err) { next(err); }
});

module.exports = router;
