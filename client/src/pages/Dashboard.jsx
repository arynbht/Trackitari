import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid
} from 'recharts';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { dashboard, settings as settingsApi } from '../utils/api.js';
import { formatCurrency, formatDate } from '../utils/formatters.js';
import { CHART_ACCENT } from '../utils/chartColors.js';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/ui/Table.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';

// ── Recharts tooltip ──────────────────────────────────────────────────────
function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface border border-border rounded-md px-3 py-2 shadow-menu text-xs">
      <p className="text-muted mb-0.5">{label}</p>
      <p className="font-mono font-semibold text-ink">
        ${(payload[0]?.value ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
      </p>
    </div>
  );
}

// ── Greeting based on time of day ────────────────────────────────────────
function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

// ── Format seconds to HH:MM:SS ───────────────────────────────────────────
function fmtTimer(s) {
  const h   = Math.floor(s / 3600);
  const m   = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

// ── Project budget health bar ────────────────────────────────────────────
function BudgetRow({ proj }) {
  const usedHours   = Number(proj.used_hours)   || 0;
  const budgetHours = Number(proj.budget_amount) || 0;

  const isHourly   = proj.budget_type === 'Hours';
  const used        = isHourly ? usedHours  : (Number(proj.used_amount)   || 0);
  const total       = isHourly ? budgetHours : (Number(proj.budget_amount) || 0);
  const pct         = total > 0 ? Math.min(Math.round((used / total) * 100), 100) : 0;
  const threshold   = Number(proj.budget_threshold) || 80;
  const isOver      = pct >= 100;
  const isNear      = pct >= threshold && !isOver;

  const barColor  = isOver ? 'bg-danger'  : isNear ? 'bg-warning'  : 'bg-success';
  const textColor = isOver ? 'text-danger' : isNear ? 'text-warning' : 'text-success';

  return (
    <div className="py-3 border-b border-divider last:border-0">
      <div className="flex items-start justify-between mb-2 gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink truncate">{proj.name}</p>
          <p className="text-[11px] text-muted truncate">{proj.client_name}</p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className={`font-mono text-xs font-semibold ${textColor}`}>
            {isHourly
              ? `${usedHours.toFixed(1)} / ${budgetHours}h`
              : `$${used.toLocaleString('en-US', { maximumFractionDigits: 0 })} / $${total.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
          </p>
          <p className="text-[10px] text-muted">{pct}%</p>
        </div>
      </div>
      <div className="h-1 w-full bg-surface2 rounded-sm overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className={`h-full ${barColor}`}
        />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [data, setData]         = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading]   = useState(true);

  // Live timer sync from localStorage (shared with TimeLog)
  const [timerActive, setTimerActive]   = useState(false);
  const [timerTask, setTimerTask]       = useState('');
  const [timerClient, setTimerClient]   = useState('');
  const [timerElapsed, setTimerElapsed] = useState(0);

  useEffect(() => {
    Promise.all([
      dashboard.get().catch(() => null),
      settingsApi.get().catch(() => null),
    ]).then(([d, s]) => {
      setData(d);
      setSettings(s);
    }).finally(() => setLoading(false));
  }, []);

  const syncTimer = () => {
    try {
      const raw = localStorage.getItem('invoiceos_active_timer');
      if (raw) {
        const t = JSON.parse(raw);
        if (t.active && t.startTime) {
          setTimerActive(true);
          setTimerTask(t.task || '');
          setTimerClient(t.clientName || '');
          setTimerElapsed(Math.floor((Date.now() - t.startTime) / 1000));
          return;
        }
      }
    } catch (_) {}
    setTimerActive(false);
    setTimerElapsed(0);
  };

  useEffect(() => {
    syncTimer();
    const iv = setInterval(syncTimer, 1000);
    window.addEventListener('storage', syncTimer);
    window.addEventListener('timer-change', syncTimer);
    return () => {
      clearInterval(iv);
      window.removeEventListener('storage', syncTimer);
      window.removeEventListener('timer-change', syncTimer);
    };
  }, []);

  // ── Derived data ──────────────────────────────────────────────────────
  const raw = settings?.business_name?.trim();
  const workspaceName = (raw && raw !== 'N/A' && raw !== 'NA') ? raw : null;
  const weekHours        = Number(data?.weekHours)            || 0;
  const monthEarned      = Number(data?.monthEarned)          || 0;
  const unbilledAmount   = Number(data?.unbilledAmount)        || 0;
  const unpaidAmount     = Number(data?.unpaidAmount)          || 0;
  const activeClients    = Number(data?.activeClients)         || 0;
  const unbilledExpenses = Number(data?.unbilledExpensesCount) || 0;
  const projectBudgets   = data?.projectBudgets    || [];
  const weeklyTrends     = data?.weeklyTrends      || [];
  const upcomingInvoices = data?.upcomingInvoices  || [];
  const todayEntries     = data?.todayEntries      || [];

  const formatHours = (h) => {
    const hrs  = Math.floor(h);
    const mins = Math.round((h - hrs) * 60);
    return mins > 0 ? `${hrs}h ${String(mins).padStart(2,'0')}m` : `${hrs}h`;
  };

  const fmtMoney = (cents) =>
    `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  // ── Loading skeleton ──────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="max-w-6xl mx-auto">
        <div className="h-6 w-48 bg-surface2 rounded-sm mb-2 animate-pulse" />
        <div className="h-4 w-32 bg-surface2 rounded-sm mb-8 animate-pulse" />
        <div className="grid grid-cols-3 gap-px mb-8 border border-border rounded-lg bg-border overflow-hidden">
          {[0,1,2].map(i => (
            <div key={i} className="h-20 bg-surface animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">

      {/* ─── PAGE HEADER ─────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 mb-8">
        <div>
          <h1 className="font-serif font-semibold text-ink leading-tight tracking-tight text-2xl">
            {greeting()}
            {workspaceName && (
              <span className="text-muted font-normal">, {workspaceName}</span>
            )}
          </h1>
          <p className="text-muted text-[13px] mt-1">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>

        {/* Live timer indicator */}
        {timerActive && (
          <div className="flex items-center gap-2.5 px-3 py-1.5 border border-border rounded-md bg-surface text-xs flex-shrink-0">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-60" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-accent" />
            </span>
            <span className="font-mono font-semibold text-ink">{fmtTimer(timerElapsed)}</span>
            {(timerTask || timerClient) && (
              <span className="text-muted truncate max-w-[160px]">
                {[timerTask, timerClient].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* ─── PRIMARY KPIs ─────────────────────────────────────────────── */}
      {/* Single bordered rectangle, subdivided by inner borders — not three cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 border border-border rounded-lg bg-surface overflow-hidden mb-8">
        <div className="px-6 py-5 sm:border-r border-border">
          <p className="metric-label mb-2">This week</p>
          <p className="metric-value">{formatHours(weekHours)}</p>
          <p className="metric-sub mt-1">hours logged</p>
        </div>
        <div className="px-6 py-5 border-t sm:border-t-0 sm:border-r border-border">
          <p className="metric-label mb-2">This month</p>
          <p className="metric-value">{fmtMoney(monthEarned)}</p>
          <p className="metric-sub mt-1">revenue</p>
        </div>
        <div className="px-6 py-5 border-t sm:border-t-0 border-border">
          <p className="metric-label mb-2">Outstanding</p>
          <p className="metric-value">{fmtMoney(unpaidAmount)}</p>
          <p className="metric-sub mt-1">in unpaid invoices</p>
        </div>
      </div>

      {/* ─── SECONDARY KPIs ───────────────────────────────────────────── */}
      {/* No surface — typography alone establishes the hierarchy below primary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-8">
        <div>
          <p className="metric-label mb-1">Unbilled work</p>
          <p className="font-mono text-ink font-semibold text-lg">{fmtMoney(unbilledAmount)}</p>
        </div>
        <div>
          <p className="metric-label mb-1">Active clients</p>
          <p className="font-mono text-ink font-semibold text-lg">{activeClients}</p>
        </div>
        <div>
          <p className="metric-label mb-1">Unbilled expenses</p>
          <p className="font-mono text-ink font-semibold text-lg">
            {unbilledExpenses === 0 ? '—' : unbilledExpenses}
          </p>
        </div>
      </div>

      <div className="h-px bg-divider mb-8" />

      {/* ─── MAIN BODY ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

        {/* ── Left: Earnings chart + Today's entries (2/3 width) ─────── */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-[13px] font-semibold text-ink">7-Day Earnings</h2>
              <p className="text-[12px] text-muted">Daily billable revenue, last 7 days</p>
            </div>
          </div>

          {weeklyTrends.length > 0 ? (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weeklyTrends} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="earningsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor={CHART_ACCENT} stopOpacity={0.15} />
                      <stop offset="95%" stopColor={CHART_ACCENT} stopOpacity={0}    />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--color-divider)" strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke="var(--color-muted)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="var(--color-muted)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${v}`}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="earnings"
                    stroke="var(--color-accent)"
                    strokeWidth={1.5}
                    fill="url(#earningsGrad)"
                    dot={false}
                    activeDot={{ r: 3, fill: 'var(--color-accent)', strokeWidth: 0 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-52 flex items-center justify-center">
              <EmptyState
                title="No entries this week"
                description="Time entries from the last 7 days will appear here."
                action={
                  <Link to="/time-log" className="btn btn-secondary btn-sm">
                    Log time
                  </Link>
                }
              />
            </div>
          )}

          {/* Today's entries */}
          {todayEntries.length > 0 && (
            <div className="mt-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[13px] font-semibold text-ink">Today</h2>
                <Link
                  to="/time-log"
                  className="text-xs text-muted hover:text-ink flex items-center gap-0.5 transition-colors"
                >
                  View all <ArrowRight size={11} />
                </Link>
              </div>
              <div className="border border-border rounded-lg bg-surface overflow-hidden">
                <Table scrollable={false}>
                  <Thead>
                    <Tr>
                      <Th>Task</Th>
                      <Th>Client</Th>
                      <Th numeric>Hours</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {todayEntries.slice(0, 5).map((entry) => (
                      <Tr key={entry.id}>
                        <Td className="font-medium truncate max-w-[160px]">
                          {entry.task || entry.description || '—'}
                        </Td>
                        <Td muted>{entry.client_name || '—'}</Td>
                        <Td numeric>{Number(entry.hours || 0).toFixed(2)}</Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </div>
            </div>
          )}
        </div>

        {/* ── Right: Due Soon → Budget Health (1/3 width, urgency first) */}
        <div className="space-y-6">

          {/* Upcoming invoices — what needs attention */}
          {upcomingInvoices.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[13px] font-semibold text-ink">Due Soon</h2>
                <Link
                  to="/invoices"
                  className="text-xs text-muted hover:text-ink flex items-center gap-0.5 transition-colors"
                >
                  Invoices <ArrowRight size={11} />
                </Link>
              </div>
              <div className="space-y-0">
                {upcomingInvoices.slice(0, 4).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between py-2.5 border-b border-divider last:border-0 gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">
                        {inv.client_name || 'Unknown client'}
                      </p>
                      <p className="text-[11px] text-muted">Due {formatDate(inv.due_date)}</p>
                    </div>
                    <div className="flex-shrink-0 flex items-center gap-1.5">
                      {inv.status === 'Overdue' && (
                        <AlertTriangle size={12} className="text-danger flex-shrink-0" />
                      )}
                      <span className="font-mono text-xs font-semibold text-ink">
                        {formatCurrency(inv.total)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Project budget health */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[13px] font-semibold text-ink">Budget Health</h2>
              <Link
                to="/clients"
                className="text-xs text-muted hover:text-ink flex items-center gap-0.5 transition-colors"
              >
                Projects <ArrowRight size={11} />
              </Link>
            </div>

            {projectBudgets.length > 0 ? (
              <div>
                {projectBudgets.map((proj) => (
                  <BudgetRow key={proj.id} proj={proj} />
                ))}
              </div>
            ) : (
              <EmptyState
                description="No active projects with budgets."
                action={
                  <Link to="/clients" className="btn btn-secondary btn-sm">
                    Set up projects
                  </Link>
                }
              />
            )}
          </div>

        </div>
      </div>

    </div>
  );
}
