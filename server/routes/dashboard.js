const express = require('express');
const router = express.Router();
const { getDb } = require('../db/database');

router.get('/', (req, res) => {
  const db = getDb();

  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  const weekStartStr = weekStart.toISOString().split('T')[0];
  const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const sevenDaysLater = new Date(now);
  sevenDaysLater.setDate(now.getDate() + 7);
  const sevenDaysStr = sevenDaysLater.toISOString().split('T')[0];

  // Auto-flag overdue invoices
  db.prepare(`
    UPDATE invoices SET status = 'Overdue'
    WHERE status = 'Sent' AND due_date < ? AND due_date != ''
  `).run(todayStr);

  const weekHours = db.prepare(`
    SELECT COALESCE(SUM(hours), 0) as total FROM time_entries
    WHERE date >= ?
  `).get(weekStartStr);

  const monthEarned = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM time_entries
    WHERE date >= ?
  `).get(monthStartStr);

  const unpaidInvoices = db.prepare(`
    SELECT COUNT(*) as count FROM invoices
    WHERE status IN ('Sent', 'Overdue')
  `).get();

  const activeClients = db.prepare(`
    SELECT COUNT(*) as count FROM clients WHERE status = 'Active'
  `).get();

  const todayEntries = db.prepare(`
    SELECT te.*, c.name as client_name
    FROM time_entries te
    LEFT JOIN clients c ON te.client_id = c.id
    WHERE te.date = ?
    ORDER BY te.created_at DESC
  `).all(todayStr);

  const upcomingInvoices = db.prepare(`
    SELECT i.*, c.name as client_name
    FROM invoices i
    LEFT JOIN clients c ON i.client_id = c.id
    WHERE i.due_date BETWEEN ? AND ?
    AND i.status NOT IN ('Paid')
    ORDER BY i.due_date ASC
  `).all(todayStr, sevenDaysStr);

  res.json({
    weekHours: weekHours.total,
    monthEarned: monthEarned.total,
    unpaidInvoices: unpaidInvoices.count,
    activeClients: activeClients.count,
    todayEntries,
    upcomingInvoices,
  });
});

module.exports = router;
