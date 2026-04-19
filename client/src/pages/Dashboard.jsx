import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dashboard } from '../utils/api.js';
import { formatCurrency, formatDate, formatHours, statusColor } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';

function StatCard({ label, value, sub, color = 'blue' }) {
  const colors = {
    blue: 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400',
    green: 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400',
    amber: 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400',
    purple: 'bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400',
  };
  return (
    <div className={`rounded-xl p-4 ${colors[color]}`}>
      <p className="text-xs font-medium uppercase tracking-wider opacity-70 mb-1">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
      {sub && <p className="text-xs opacity-60 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    dashboard.get().then(setData).finally(() => setLoading(false));
  }, []);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  if (loading) return <div className="text-notion-secondary dark:text-[#888886] animate-pulse">Loading…</div>;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Dashboard' }]} />

      <p className="text-xs text-notion-secondary dark:text-[#888886] mb-1">{today}</p>
      <h1 className="page-title mb-6">Good morning 👋</h1>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
        <StatCard label="Hours this week" value={formatHours(data?.weekHours)} color="blue" />
        <StatCard label="Earned this month" value={formatCurrency(data?.monthEarned)} color="green" />
        <StatCard label="Unpaid invoices" value={data?.unpaidInvoices ?? 0} color="amber" />
        <StatCard label="Active clients" value={data?.activeClients ?? 0} color="purple" />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Today's entries */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Today's Time Entries</h2>
            <Link to="/time-log" className="text-xs text-notion-accent hover:underline">View all →</Link>
          </div>
          {(data?.todayEntries || []).length === 0 ? (
            <div className="notion-card text-center py-8 text-notion-secondary dark:text-[#888886] text-sm">
              No entries yet today.
              <br />
              <button
                onClick={() => navigate('/time-log')}
                className="btn-primary mt-3"
              >
                + Log time
              </button>
            </div>
          ) : (
            <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-hidden">
              {data.todayEntries.map((entry, i) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between px-4 py-3 ${i < data.todayEntries.length - 1 ? 'border-b border-notion-border dark:border-[#2f2f2f]' : ''}`}
                >
                  <div>
                    <p className="text-sm font-medium text-notion-text dark:text-[#e6e6e4]">{entry.task || entry.project || '—'}</p>
                    <p className="text-xs text-notion-secondary dark:text-[#888886]">{entry.client_name || 'No client'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">{formatHours(entry.hours)} hrs</p>
                    <p className="text-xs text-notion-secondary dark:text-[#888886]">{formatCurrency(entry.amount)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming invoices */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Due in 7 Days</h2>
            <Link to="/invoices" className="text-xs text-notion-accent hover:underline">View all →</Link>
          </div>
          {(data?.upcomingInvoices || []).length === 0 ? (
            <div className="notion-card text-center py-8 text-notion-secondary dark:text-[#888886] text-sm">
              No invoices due soon.
            </div>
          ) : (
            <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-hidden">
              {data.upcomingInvoices.map((inv, i) => (
                <Link
                  key={inv.id}
                  to="/invoices"
                  className={`flex items-center justify-between px-4 py-3 hover:bg-notion-hover dark:hover:bg-[#2a2a2a] ${i < data.upcomingInvoices.length - 1 ? 'border-b border-notion-border dark:border-[#2f2f2f]' : ''}`}
                >
                  <div>
                    <p className="text-sm font-medium text-notion-text dark:text-[#e6e6e4]">{inv.invoice_number}</p>
                    <p className="text-xs text-notion-secondary dark:text-[#888886]">{inv.client_name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">{formatCurrency(inv.total)}</p>
                    <p className={`text-xs ${inv.status === 'Overdue' ? 'text-amber-600 font-medium' : 'text-notion-secondary dark:text-[#888886]'}`}>
                      Due {formatDate(inv.due_date)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
