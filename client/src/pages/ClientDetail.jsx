import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatHours, formatDate, statusColor, contractTypeColor } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { fadeUp, staggerContainer, VIEWPORT } from '../utils/motion.js';

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    clientsApi.get(id).then(setData).catch(() => navigate('/clients')).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="text-notion-secondary animate-pulse">Loading…</div>;
  if (!data) return null;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Clients', to: '/clients' }, { label: data.name }]} />
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="page-title">{data.name}</h1>
          <div className="flex items-center gap-2 mt-1">
            <span className={`status-badge ${contractTypeColor(data.contract_type)}`}>{data.contract_type}</span>
            <span className={`status-badge ${statusColor(data.status)}`}>{data.status}</span>
            <span className="text-sm text-notion-secondary">{formatCurrency(data.rate)}/hr</span>
          </div>
          {data.address && <p className="text-sm text-notion-secondary mt-1">{data.address}</p>}
        </div>
        <Link to={`/invoices/new?client=${id}`} className="btn-primary">Generate invoice</Link>
      </div>

      {/* Stats */}
      <motion.div
        className="grid grid-cols-3 gap-3 mb-8"
        initial="hidden"
        animate="visible"
        variants={staggerContainer}
      >
        {[
          { label: 'Total hours', value: formatHours(data.timeEntries?.reduce((s, e) => s + (e.hours || 0), 0)) },
          { label: 'Total invoiced', value: formatCurrency(data.invoices?.reduce((s, i) => s + (i.total || 0), 0)) },
          { label: 'Outstanding', value: formatCurrency(data.invoices?.reduce((s, i) => s + (i.balance || 0), 0)) },
        ].map(({ label, value }, i) => (
          <motion.div key={label} custom={i} variants={fadeUp} className="notion-card card-lift">
            <p className="text-xs text-notion-secondary mb-1">{label}</p>
            <p className="text-xl font-bold text-notion-text">{value}</p>
          </motion.div>
        ))}
      </motion.div>

      {/* Time entries */}
      <section className="mb-8">
        <h2 className="font-semibold text-notion-text mb-3">Time Entries</h2>
        <div className="border border-notion-border rounded-lg overflow-x-auto">
          <table className="notion-table">
            <thead>
              <tr>
                <th>Date</th><th>Project</th><th>Task</th><th>Hours</th><th>Amount</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(data.timeEntries || []).length === 0 && (
                <tr><td colSpan={6} className="text-center py-6 text-notion-secondary text-sm">No time entries yet.</td></tr>
              )}
              {(data.timeEntries || []).map(e => (
                <tr key={e.id} className="group">
                  <td>{formatDate(e.date)}</td>
                  <td>{e.project || '—'}</td>
                  <td>{e.task || '—'}</td>
                  <td>{formatHours(e.hours)}</td>
                  <td>{formatCurrency(e.amount)}</td>
                  <td><span className={`status-badge ${statusColor(e.status)}`}>{e.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Invoices */}
      <section className="mb-8">
        <h2 className="font-semibold text-notion-text mb-3">Invoices</h2>
        <div className="border border-notion-border rounded-lg overflow-x-auto">
          <table className="notion-table">
            <thead>
              <tr>
                <th>Invoice #</th><th>Date sent</th><th>Due date</th><th>Total</th><th>Balance</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(data.invoices || []).length === 0 && (
                <tr><td colSpan={6} className="text-center py-6 text-notion-secondary text-sm">No invoices yet.</td></tr>
              )}
              {(data.invoices || []).map(inv => (
                <tr key={inv.id} className="group">
                  <td><Link to={`/invoices/${inv.id}/edit`} className="text-notion-accent hover:underline">{inv.invoice_number}</Link></td>
                  <td>{formatDate(inv.date_sent)}</td>
                  <td>{formatDate(inv.due_date)}</td>
                  <td>{formatCurrency(inv.total)}</td>
                  <td className={inv.balance > 0 ? 'text-amber-600 font-medium' : ''}>{formatCurrency(inv.balance)}</td>
                  <td><span className={`status-badge ${statusColor(inv.status)}`}>{inv.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reports */}
      <section>
        <h2 className="font-semibold text-notion-text mb-3">Daily Reports</h2>
        <motion.div
          className="grid grid-cols-1 sm:grid-cols-3 gap-2"
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT}
          variants={staggerContainer}
        >
          {(data.reports || []).length === 0 && (
            <p className="text-sm text-notion-secondary col-span-3">No reports yet.</p>
          )}
          {(data.reports || []).map((r, i) => (
            <motion.div key={r.id} custom={i} variants={fadeUp}>
              <Link to="/daily-reports" className="notion-card card-lift hover:border-notion-accent transition-colors text-sm block">
                <p className="font-medium text-notion-text">{formatDate(r.date)}</p>
                <p className="text-xs text-notion-secondary mt-0.5">{r.total_hours} hrs</p>
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </section>
    </div>
  );
}
