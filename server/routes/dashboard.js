const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const accountId = req.user.account_id;
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    const weekStartStr = weekStart.toISOString().split('T')[0];
    const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const sevenDaysLater = new Date(now);
    sevenDaysLater.setDate(now.getDate() + 7);
    const sevenDaysStr = sevenDaysLater.toISOString().split('T')[0];

    if (req.user.role === 'member') {
      // Members see only their own stats, no invoice data.
      const userId = req.user.user_id;
      const { rows: [memberUser] } = await db.execute({
        sql: 'SELECT name FROM users WHERE id = ?',
        args: [userId],
      });
      const { rows: [memberWeekHours] } = await db.execute({
        sql: `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE account_id = ? AND user_id = ? AND date >= ?`,
        args: [accountId, userId, weekStartStr],
      });
      const { rows: [memberMonthEarned] } = await db.execute({
        sql: `SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE account_id = ? AND user_id = ? AND date >= ?`,
        args: [accountId, userId, monthStartStr],
      });
      const { rows: memberTodayEntries } = await db.execute({
        sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.account_id = ? AND te.user_id = ? AND te.date = ? ORDER BY te.created_at DESC`,
        args: [accountId, userId, todayStr],
      });
      const { rows: [pendingApproval] } = await db.execute({
        sql: `SELECT COUNT(*) as count FROM time_entries WHERE account_id = ? AND user_id = ? AND approval_status = 'pending'`,
        args: [accountId, userId],
      });
      return res.json({
        weekHours: memberWeekHours.total,
        monthEarned: memberMonthEarned.total,
        unpaidInvoices: 0,
        activeClients: 0,
        todayEntries: memberTodayEntries,
        upcomingInvoices: [],
        pendingApproval: pendingApproval.count,
        userName: memberUser?.name || '',
      });
    }

    if (req.user.role === 'viewer') {
      let sql = `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries te WHERE te.account_id = ? AND te.date >= ?`;
      const args = [accountId, weekStartStr];

      if (req.user.viewer_link_id) {
        // 1. Client filter
        const { rows: allowedClients } = await db.execute({
          sql: 'SELECT client_id FROM viewer_link_clients WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedClients.length > 0) {
          const clientIds = allowedClients.map(c => c.client_id);
          const placeholders = clientIds.map(() => '?').join(',');
          sql += ` AND te.client_id IN (${placeholders})`;
          args.push(...clientIds);
        }

        // 2. Time entries filter
        const { rows: allowedEntries } = await db.execute({
          sql: 'SELECT time_entry_id FROM viewer_link_time_entries WHERE viewer_link_id = ?',
          args: [req.user.viewer_link_id]
        });
        if (allowedEntries.length > 0) {
          const entryIds = allowedEntries.map(e => e.time_entry_id);
          const placeholders = entryIds.map(() => '?').join(',');
          sql += ` AND te.id IN (${placeholders})`;
          args.push(...entryIds);
        }
      } else if (req.user.viewer_link_client_id) {
        sql += ' AND te.client_id = ?';
        args.push(req.user.viewer_link_client_id);
      }

      if (req.user.viewer_link_project) {
        sql += ' AND te.project = ?';
        args.push(req.user.viewer_link_project);
      }

      const { rows: [weekHours] } = await db.execute({ sql, args });
      return res.json({
        weekHours: weekHours.total,
        monthEarned: 0,
        unpaidInvoices: 0,
        activeClients: 0,
        todayEntries: [],
        upcomingInvoices: [],
      });
    }

    await db.execute({
      sql: `UPDATE invoices SET status = 'Overdue' WHERE account_id = ? AND status = 'Sent' AND due_date < ? AND due_date != ''`,
      args: [accountId, todayStr],
    });

    const { rows: [weekHours] } = await db.execute({
      sql: `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE account_id = ? AND date >= ?`,
      args: [accountId, weekStartStr],
    });
    const { rows: [monthEarned] } = await db.execute({
      sql: `SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE account_id = ? AND date >= ?`,
      args: [accountId, monthStartStr],
    });
    const { rows: [unpaidInvoices] } = await db.execute({
      sql: `SELECT COUNT(*) as count FROM invoices WHERE account_id = ? AND status IN ('Sent', 'Overdue')`,
      args: [accountId],
    });
    const { rows: [activeClients] } = await db.execute({
      sql: `SELECT COUNT(*) as count FROM clients WHERE account_id = ? AND status = 'Active'`,
      args: [accountId],
    });
    const { rows: todayEntries } = await db.execute({
      sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.account_id = ? AND te.date = ? ORDER BY te.created_at DESC`,
      args: [accountId, todayStr],
    });
    const { rows: upcomingInvoices } = await db.execute({
      sql: `SELECT i.*, c.name as client_name FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.account_id = ? AND i.due_date BETWEEN ? AND ? AND i.status NOT IN ('Paid') ORDER BY i.due_date ASC`,
      args: [accountId, todayStr, sevenDaysStr],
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
