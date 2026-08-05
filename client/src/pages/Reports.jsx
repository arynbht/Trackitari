import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { TrendingUp, DollarSign, Clock, Users } from 'lucide-react';
import { reports as reportsApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { formatCurrency } from '../utils/formatters.js';
import { fadeUp } from '../utils/motion.js';
import { CHART_ACCENT, CHART_MUTED, CHART_SUCCESS, CHART_DANGER } from '../utils/chartColors.js';

const COLORS = ['#A34305', '#2B6CB0', '#276749', '#C05621', '#744210', '#2D3748', '#718096'];

function Tab({ label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-xs font-semibold font-sans border-b-2 transition-colors ${
        active ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
      }`}
    >
      {label}
    </button>
  );
}

function DateFilter({ from, to, onChange }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs text-muted">From</span>
      <input type="date" value={from} onChange={e => onChange({ from: e.target.value, to })}
        className="px-2 py-1 text-xs border border-border rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent" />
      <span className="text-xs text-muted">to</span>
      <input type="date" value={to} onChange={e => onChange({ from, to: e.target.value })}
        className="px-2 py-1 text-xs border border-border rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent" />
    </div>
  );
}

function UtilizationReport() {
  const [data, setData] = useState(null);
  const threeMonthsAgo = new Date(); threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  const [range, setRange] = useState({ from: threeMonthsAgo.toISOString().split('T')[0], to: new Date().toISOString().split('T')[0] });

  useEffect(() => { reportsApi.utilization(range).then(setData); }, [range.from, range.to]);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  const weeklyData = data.weekly.map(w => ({
    week: w.week,
    Billable: Number(w.billable_hours).toFixed(1),
    'Non-billable': (Number(w.total_hours) - Number(w.billable_hours)).toFixed(1),
  }));

  return (
    <div className="space-y-6">
      <DateFilter from={range.from} to={range.to} onChange={setRange} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {data.by_user.map(u => {
          const total = Number(u.total_hours);
          const billable = Number(u.billable_hours);
          const pct = total > 0 ? Math.round((billable / total) * 100) : 0;
          return (
            <div key={u.user_id} className="notion-card">
              <p className="text-xs text-muted mb-1">{u.user_name || 'Unknown'}</p>
              <p className="text-xl font-semibold font-mono">{total.toFixed(1)}h</p>
              <p className="text-xs text-muted">{billable.toFixed(1)}h billable ({pct}%)</p>
              <div className="mt-2 h-1.5 rounded-sm bg-border overflow-hidden">
                <div className="h-full rounded-sm bg-accent" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {weeklyData.length > 0 && (
        <div className="notion-card">
          <h3 className="text-sm font-medium text-ink mb-4">Weekly breakdown</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weeklyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="week" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="Billable" stackId="a" fill={CHART_ACCENT} radius={[0, 0, 0, 0]} />
              <Bar dataKey="Non-billable" stackId="a" fill={CHART_MUTED} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function ProfitabilityReport() {
  const [data, setData] = useState(null);
  const [view, setView] = useState('client');

  useEffect(() => { reportsApi.profitability().then(setData); }, []);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  const rows = view === 'client'
    ? data.by_client.map(r => ({ name: r.client_name || 'Unknown', revenue: Number(r.revenue) / 100, expenses: Number(r.expenses) / 100 }))
    : data.by_project.map(r => ({ name: `${r.project_name} (${r.client_name || '—'})`, revenue: Number(r.revenue) / 100, expenses: Number(r.expenses) / 100 }));

  return (
    <div className="space-y-4">
      <div className="flex gap-2 mb-4">
        <button onClick={() => setView('client')} className={`btn btn-sm ${view === 'client' ? 'btn-primary' : 'btn-secondary'}`}>By client</button>
        <button onClick={() => setView('project')} className={`btn btn-sm ${view === 'project' ? 'btn-primary' : 'btn-secondary'}`}>By project</button>
      </div>
      {rows.length > 0 && (
        <div className="notion-card">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={rows.slice(0, 10)} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
              <XAxis type="number" tickFormatter={v => `$${v.toFixed(0)}`} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
              <Tooltip formatter={v => formatCurrency(Math.round(v * 100))} />
              <Legend />
              <Bar dataKey="revenue" name="Revenue" fill={CHART_SUCCESS} radius={[0, 3, 3, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill={CHART_DANGER} radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="border border-border rounded-lg overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>{view === 'client' ? 'Client' : 'Project'}</th>
              <th>Revenue</th>
              <th>Expenses</th>
              <th>Profit</th>
              <th>Margin</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const profit = r.revenue - r.expenses;
              const margin = r.revenue > 0 ? Math.round((profit / r.revenue) * 100) : 0;
              return (
                <tr key={i}>
                  <td>{r.name}</td>
                  <td className="font-mono text-success">{formatCurrency(Math.round(r.revenue * 100))}</td>
                  <td className="font-mono text-danger">{formatCurrency(Math.round(r.expenses * 100))}</td>
                  <td className={`font-mono font-medium ${profit >= 0 ? 'text-success' : 'text-danger'}`}>{formatCurrency(Math.round(profit * 100))}</td>
                  <td>{margin}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function UninvoicedReport() {
  const [data, setData] = useState(null);

  useEffect(() => { reportsApi.uninvoiced().then(setData); }, []);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  const total = data.reduce((s, r) => s + Number(r.time_value) + Number(r.expense_value), 0);

  return (
    <div className="space-y-4">
      <div className="notion-card">
        <p className="text-xs text-muted mb-1">Total uninvoiced value</p>
        <p className="text-2xl font-bold font-mono text-warning">{formatCurrency(total)}</p>
      </div>
      {data.length === 0
        ? <p className="text-sm text-muted py-4">No uninvoiced entries.</p>
        : (
          <div className="border border-border rounded-lg overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Client</th><th>Hours</th><th>Time value</th><th>Expenses</th><th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.map(r => (
                  <tr key={r.client_id}>
                    <td className="font-medium">{r.client_name}</td>
                    <td className="font-mono">{Number(r.hours).toFixed(2)}</td>
                    <td className="font-mono">{formatCurrency(Number(r.time_value))}</td>
                    <td className="font-mono">{formatCurrency(Number(r.expense_value))}</td>
                    <td className="font-mono font-medium text-warning">{formatCurrency(Number(r.time_value) + Number(r.expense_value))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </div>
  );
}

function ByPersonReport() {
  const [data, setData] = useState(null);
  const threeMonthsAgo = new Date(); threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  const [range, setRange] = useState({ from: threeMonthsAgo.toISOString().split('T')[0], to: new Date().toISOString().split('T')[0] });

  useEffect(() => { reportsApi.byPerson(range).then(setData); }, [range.from, range.to]);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  return (
    <div className="space-y-4">
      <DateFilter from={range.from} to={range.to} onChange={setRange} />
      {data.length === 0
        ? <p className="text-sm text-muted py-4">No entries for this period.</p>
        : data.map(person => (
          <div key={person.user_id} className="notion-card">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-medium text-ink">{person.user_name || 'Unknown'}</h3>
              <span className="text-sm text-muted font-mono">
                {person.clients.reduce((s, c) => s + c.hours, 0).toFixed(2)}h total
              </span>
            </div>
            <div className="space-y-1.5">
              {person.clients.map((c, i) => (
                <div key={i} className="flex items-center gap-3 text-sm">
                  <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                  <span className="flex-1 text-ink">{c.client_name}</span>
                  <span className="font-mono text-muted">{c.hours.toFixed(2)}h</span>
                  <span className="font-mono text-xs text-muted">{formatCurrency(c.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        ))
      }
    </div>
  );
}

function ContractorReport() {
  const [data, setData] = useState(null);
  const threeMonthsAgo = new Date(); threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  const [range, setRange] = useState({ from: threeMonthsAgo.toISOString().split('T')[0], to: new Date().toISOString().split('T')[0] });

  useEffect(() => {
    reportsApi.contractor(range).then(setData).catch(() => setData([]));
  }, [range.from, range.to]);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  return (
    <div className="space-y-4">
      <DateFilter from={range.from} to={range.to} onChange={setRange} />
      {data.length === 0
        ? <p className="text-sm text-muted py-4">No contractor data for this period.</p>
        : (
          <div className="border border-border rounded-lg overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th><th>Email</th><th>Total hours</th><th>Billable hours</th>
                  <th>Total earned</th><th>Capacity</th><th>Timezone</th>
                </tr>
              </thead>
              <tbody>
                {data.map(c => (
                  <tr key={c.user_id}>
                    <td className="font-medium">{c.user_name}</td>
                    <td className="col-muted">{c.user_email}</td>
                    <td className="font-mono">{Number(c.total_hours).toFixed(2)}h</td>
                    <td className="font-mono">{Number(c.billable_hours).toFixed(2)}h</td>
                    <td className="font-mono">{formatCurrency(Number(c.total_amount))}</td>
                    <td className="col-muted">{c.weekly_capacity_hours}h/wk</td>
                    <td className="col-muted">{c.timezone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </div>
  );
}

function PaymentsReceivedReport() {
  const [data, setData] = useState(null);
  const threeMonthsAgo = new Date(); threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  const [range, setRange] = useState({ from: threeMonthsAgo.toISOString().split('T')[0], to: new Date().toISOString().split('T')[0] });

  useEffect(() => {
    reportsApi.paymentsReceived(range).then(setData).catch(() => setData({ payments: [], total: 0 }));
  }, [range.from, range.to]);

  if (!data) return <div className="py-8 text-center text-muted animate-pulse">Loading…</div>;

  return (
    <div className="space-y-4">
      <DateFilter from={range.from} to={range.to} onChange={setRange} />
      <div className="notion-card">
        <p className="text-xs text-muted mb-1">Total received</p>
        <p className="text-2xl font-bold font-mono text-success">{formatCurrency(data.total)}</p>
      </div>
      {data.payments.length === 0
        ? <p className="text-sm text-muted py-4">No payments in this period.</p>
        : (
          <div className="border border-border rounded-lg overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th><th>Client</th><th>Invoice</th><th>Method</th><th>Amount</th><th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map(p => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{p.paid_at ? new Date(p.paid_at).toLocaleDateString() : '—'}</td>
                    <td>{p.client_name || '—'}</td>
                    <td className="font-mono">{p.invoice_number}</td>
                    <td className="col-muted">{p.method}</td>
                    <td className="font-mono font-medium text-success">{formatCurrency(Number(p.amount))}</td>
                    <td className="col-muted max-w-[180px] truncate">{p.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </div>
  );
}

const TABS = [
  { id: 'utilization', label: 'Utilization', icon: Clock },
  { id: 'profitability', label: 'Profitability', icon: TrendingUp },
  { id: 'uninvoiced', label: 'Uninvoiced', icon: DollarSign },
  { id: 'by-person', label: 'By person', icon: Users },
  { id: 'contractor', label: 'Contractors', icon: Users },
  { id: 'payments', label: 'Payments', icon: DollarSign },
];

export default function Reports() {
  const [tab, setTab] = useState('utilization');

  return (
    <div>
      <Breadcrumb items={[{ label: 'Reports' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Reports</h1>
      </div>

      <div className="flex gap-1 border-b border-border mb-6 overflow-x-auto">
        {TABS.map(t => <Tab key={t.id} label={t.label} active={tab === t.id} onClick={() => setTab(t.id)} />)}
      </div>

      <motion.div key={tab} initial="hidden" animate="visible" variants={fadeUp}>
        {tab === 'utilization' && <UtilizationReport />}
        {tab === 'profitability' && <ProfitabilityReport />}
        {tab === 'uninvoiced' && <UninvoicedReport />}
        {tab === 'by-person' && <ByPersonReport />}
        {tab === 'contractor' && <ContractorReport />}
        {tab === 'payments' && <PaymentsReceivedReport />}
      </motion.div>
    </div>
  );
}
