const express = require('express');
const router = express.Router();
const { db } = require('../db/database');

router.get('/', async (req, res, next) => {
  try {
    const accountId = req.user.account_id;
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    
    // Week start (Sunday)
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    const weekStartStr = weekStart.toISOString().split('T')[0];
    
    // Month start
    const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    
    // 7 days later for upcoming invoices
    const sevenDaysLater = new Date(now);
    sevenDaysLater.setDate(now.getDate() + 7);
    const sevenDaysStr = sevenDaysLater.toISOString().split('T')[0];

    // 6 days ago for the weekly trend window (chart always shows last 7 days)
    const sixDaysAgo = new Date(now);
    sixDaysAgo.setDate(now.getDate() - 6);
    const sixDaysAgoStr = sixDaysAgo.toISOString().split('T')[0];

    // MEMBER ROLE
    if (req.user.role === 'member') {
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
        weekBillableHours: memberWeekHours.total,
        monthEarned: memberMonthEarned.total,
        unbilledAmount: 0,
        unpaidInvoices: 0,
        unpaidAmount: 0,
        activeClients: 0,
        activeProjectsCount: 0,
        projectBudgets: [],
        weeklyTrends: [],
        unbilledExpensesCount: 0,
        todayEntries: memberTodayEntries,
        upcomingInvoices: [],
        pendingApproval: pendingApproval.count,
        userName: memberUser?.name || '',
      });
    }

    // VIEWER ROLE
    if (req.user.role === 'viewer') {
      let sql = `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries te WHERE te.account_id = ? AND te.date >= ?`;
      const args = [accountId, weekStartStr];

      if (req.user.viewer_link_id) {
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
        weekBillableHours: weekHours.total,
        monthEarned: 0,
        unbilledAmount: 0,
        unpaidInvoices: 0,
        unpaidAmount: 0,
        activeClients: 0,
        activeProjectsCount: 0,
        projectBudgets: [],
        weeklyTrends: [],
        unbilledExpensesCount: 0,
        todayEntries: [],
        upcomingInvoices: [],
      });
    }

    // ADMIN ROLE
    // Must run before the reads below so overdue status is fresh when we count unpaid invoices.
    await db.execute({
      sql: `UPDATE invoices SET status = 'Overdue' WHERE account_id = ? AND status = 'Sent' AND due_date < ? AND due_date != ''`,
      args: [accountId, todayStr],
    });

    // Fire all 11 independent reads concurrently — one Turso round-trip window instead of 18 serial.
    // The weekly trend (query 11) replaces the old 7-call for-loop with a single GROUP BY.
    const [
      { rows: [weekHours] },
      { rows: [monthEarned] },
      { rows: [unbilledTime] },
      { rows: [unbilledExpenses] },
      { rows: [unpaidStats] },
      { rows: [activeClients] },
      { rows: [activeProjects] },
      { rows: todayEntries },
      { rows: upcomingInvoices },
      { rows: projectBudgets },
      { rows: trendRows },
    ] = await Promise.all([
      db.execute({
        sql: `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE account_id = ? AND date >= ?`,
        args: [accountId, weekStartStr],
      }),
      db.execute({
        sql: `SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE account_id = ? AND date >= ?`,
        args: [accountId, monthStartStr],
      }),
      db.execute({
        sql: `SELECT COALESCE(SUM(amount), 0) as total FROM time_entries WHERE account_id = ? AND status = 'Uninvoiced'`,
        args: [accountId],
      }),
      db.execute({
        sql: `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count FROM expenses WHERE account_id = ? AND billable = 1 AND (invoice_id IS NULL OR invoice_id = 0)`,
        args: [accountId],
      }),
      db.execute({
        sql: `SELECT COUNT(*) as count, COALESCE(SUM(balance), COALESCE(SUM(total), 0)) as total_unpaid FROM invoices WHERE account_id = ? AND status IN ('Sent', 'Overdue')`,
        args: [accountId],
      }),
      db.execute({
        sql: `SELECT COUNT(*) as count FROM clients WHERE account_id = ? AND status = 'Active'`,
        args: [accountId],
      }),
      db.execute({
        sql: `SELECT COUNT(*) as count FROM projects WHERE account_id = ? AND archived = 0`,
        args: [accountId],
      }),
      db.execute({
        sql: `SELECT te.*, c.name as client_name FROM time_entries te LEFT JOIN clients c ON te.client_id = c.id WHERE te.account_id = ? AND te.date = ? ORDER BY te.created_at DESC`,
        args: [accountId, todayStr],
      }),
      db.execute({
        sql: `SELECT i.*, c.name as client_name FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.account_id = ? AND i.due_date BETWEEN ? AND ? AND i.status NOT IN ('Paid') ORDER BY i.due_date ASC`,
        args: [accountId, todayStr, sevenDaysStr],
      }),
      db.execute({
        sql: `SELECT p.id, p.name, p.budget_type, p.budget_amount, p.budget_threshold, c.name as client_name,
                     COALESCE(SUM(te.hours), 0) as used_hours,
                     COALESCE(SUM(te.amount), 0) as used_amount
              FROM projects p
              LEFT JOIN clients c ON p.client_id = c.id
              LEFT JOIN time_entries te ON te.project_id = p.id AND te.account_id = p.account_id
              WHERE p.account_id = ? AND p.archived = 0 AND p.budget_type IS NOT NULL AND p.budget_amount > 0
              GROUP BY p.id
              ORDER BY p.name ASC
              LIMIT 5`,
        args: [accountId],
      }),
      // Replaces the old 7-call for-loop: one GROUP BY instead of 7 serial point queries
      db.execute({
        sql: `SELECT date, COALESCE(SUM(hours), 0) as hours, COALESCE(SUM(amount), 0) as amount
              FROM time_entries
              WHERE account_id = ? AND date >= ?
              GROUP BY date`,
        args: [accountId, sixDaysAgoStr],
      }),
    ]);

    // Build the 7-day array in JS — no additional DB calls
    const trendByDate = Object.fromEntries(trendRows.map(r => [r.date, r]));
    const weeklyTrends = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
      const stat = trendByDate[dateStr] || { hours: 0, amount: 0 };
      weeklyTrends.push({
        date: dateStr,
        day: dayName,
        hours: Number(stat.hours) || 0,
        earnings: (Number(stat.amount) || 0) / 100,
      });
    }

    const unbilledAmount = unbilledTime.total + unbilledExpenses.total;

    res.json({
      weekHours: weekHours.total,
      weekBillableHours: weekHours.total,
      monthEarned: monthEarned.total,
      unbilledAmount,
      unpaidInvoices: unpaidStats.count,
      unpaidAmount: unpaidStats.total_unpaid,
      activeClients: activeClients.count,
      activeProjectsCount: activeProjects.count,
      projectBudgets,
      weeklyTrends,
      unbilledExpensesCount: unbilledExpenses.count,
      todayEntries,
      upcomingInvoices,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
