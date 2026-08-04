import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, BarChart, Bar
} from 'recharts';
import { dashboard, settings as settingsApi } from '../utils/api.js';
import { formatCurrency, formatDate, formatHours } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { fadeUp, staggerContainer, VIEWPORT } from '../utils/motion.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Clock, DollarSign, FileText, Users,
  ArrowRight, Calendar, AlertCircle,
  CheckCircle2, Flame, PlayCircle, PlusCircle, Activity,
  FolderOpen, CreditCard, TrendingUp, AlertTriangle, PieChart
} from 'lucide-react';

function StatCard({ label, value, sub, color, icon: Icon, custom, badge }) {
  const colors = {
    blue: 'bg-gradient-to-br from-blue-500/5 to-blue-500/10 border-blue-500/20 text-blue-700 dark:text-blue-400',
    orange: 'bg-gradient-to-br from-orange-500/5 to-orange-500/10 border-orange-500/20 text-orange-700 dark:text-orange-400',
    green: 'bg-gradient-to-br from-emerald-500/5 to-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-400',
    amber: 'bg-gradient-to-br from-amber-500/5 to-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-400',
    purple: 'bg-gradient-to-br from-purple-500/5 to-purple-500/10 border-purple-500/20 text-purple-700 dark:text-purple-400',
    indigo: 'bg-gradient-to-br from-indigo-500/5 to-indigo-500/10 border-indigo-500/20 text-indigo-700 dark:text-indigo-400',
  };

  const iconColors = {
    blue: 'bg-blue-500/10 text-blue-500',
    orange: 'bg-orange-500/10 text-orange-500',
    green: 'bg-emerald-500/10 text-emerald-500',
    amber: 'bg-amber-500/10 text-amber-500',
    purple: 'bg-purple-500/10 text-purple-500',
    indigo: 'bg-indigo-500/10 text-indigo-500',
  };

  return (
    <motion.div
      variants={fadeUp}
      custom={custom}
      className={`card-lift relative overflow-hidden rounded-2xl border p-5 backdrop-blur-sm bg-notion-sidebar ${colors[color]}`}
    >
      <div className="flex items-center justify-between mb-3 relative z-10">
        <p className="text-xs font-bold uppercase tracking-wider text-notion-secondary">{label}</p>
        <div className={`p-2 rounded-xl shadow-xs ${iconColors[color]}`}>
          <Icon size={18} strokeWidth={2.2} />
        </div>
      </div>
      <div className="relative z-10 flex items-baseline justify-between">
        <div>
          <p className="text-3xl font-extrabold tracking-tight text-notion-text mb-1 font-mono">{value}</p>
          {sub && <p className="text-xs font-medium text-notion-secondary">{sub}</p>}
        </div>
        {badge && (
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-notion-hover border border-notion-border text-notion-text">
            {badge}
          </span>
        )}
      </div>

      <div className="absolute -right-8 -top-8 w-28 h-28 bg-white/20 dark:bg-white/5 rounded-full blur-2xl opacity-50 z-0 pointer-events-none" />
    </motion.div>
  );
}

function timeOfDayGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// Custom tooltip for Recharts performance graph
function CustomChartTooltip({ active, payload, label }) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-notion-sidebar border border-notion-border rounded-xl p-3 shadow-xl text-xs space-y-1">
        <p className="font-bold text-notion-text">{label}</p>
        <p className="text-orange-500 font-semibold">
          Hours Logged: <span className="font-mono">{payload[0]?.value} hrs</span>
        </p>
        {payload[1] && (
          <p className="text-emerald-500 font-semibold">
            Earnings: <span className="font-mono">${payload[1]?.value.toFixed(2)}</span>
          </p>
        )}
      </div>
    );
  }
  return null;
}

export default function Dashboard() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const isViewer = auth?.role === 'viewer';
  const isMember = auth?.role === 'member';

  useEffect(() => {
    Promise.all([
      dashboard.get().catch(() => ({})),
      settingsApi.get().catch(() => ({}))
    ])
      .then(([dashboardData, settings]) => {
        setData(dashboardData);
        setName(settings.your_name || '');
        setBusinessName(settings.business_name || '');
      })
      .finally(() => setLoading(false));
  }, []);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-notion-secondary animate-pulse gap-2">
      <Activity size={20} className="animate-spin" /> Loading dashboard...
    </div>
  );

  return (
    <motion.div className="max-w-6xl mx-auto pb-12" initial="hidden" animate="visible" variants={staggerContainer}>
      <Breadcrumb items={[{ label: 'Overview' }]} />

      {/* Header Greeting */}
      <motion.div custom={0} variants={fadeUp} className="flex flex-col md:flex-row md:items-end justify-between mb-8 mt-2 gap-4">
        <div>
          <p className="text-xs font-semibold text-notion-secondary mb-1 flex items-center gap-1.5 uppercase tracking-wider">
            <Calendar size={14} className="text-orange-500" /> {today}
          </p>
          <h1 className="text-3xl sm:text-4xl font-serif font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-notion-text via-notion-text to-notion-secondary">
            {timeOfDayGreeting()}{name ? `, ${name.split(' ')[0]}` : ''}
          </h1>
          <p className="text-sm text-notion-secondary mt-1">Here is your executive overview for work, billing, and project health.</p>
        </div>
        {!isViewer && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => navigate('/time-log')} className="btn-primary hover:scale-105 transition-transform duration-200 shadow-sm text-xs py-2 px-3.5">
              <PlayCircle size={15} /> Log Time
            </button>
            <button onClick={() => navigate('/invoices')} className="btn-ghost hover:scale-105 transition-transform duration-200 border border-notion-border bg-notion-sidebar shadow-xs text-xs py-2 px-3.5">
              <PlusCircle size={15} /> New Invoice
            </button>
            <button onClick={() => navigate('/expenses')} className="btn-ghost hover:scale-105 transition-transform duration-200 border border-notion-border bg-notion-sidebar shadow-xs text-xs py-2 px-3.5">
              <CreditCard size={15} /> Add Expense
            </button>
          </div>
        )}
      </motion.div>

      {/* KPI Stats Grid */}
      <motion.div variants={staggerContainer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
        <StatCard label="This Week" value={formatHours(data?.weekHours)} sub="Logged hours" color="orange" icon={Clock} custom={0} />
        <StatCard label="This Month" value={formatCurrency(data?.monthEarned)} sub="Billed revenue" color="green" icon={DollarSign} custom={1} />
        <StatCard label="Unbilled" value={formatCurrency(data?.unbilledAmount)} sub="Time & expenses" color="indigo" icon={TrendingUp} custom={2} />
        <StatCard label="Unpaid Invoices" value={data?.unpaidInvoices ?? 0} sub={data?.unpaidAmount ? formatCurrency(data.unpaidAmount) : 'Outstanding'} color="amber" icon={FileText} custom={3} />
        <StatCard label="Clients / Projects" value={`${data?.activeClients ?? 0} / ${data?.activeProjectsCount ?? 0}`} sub="Active workspace" color="purple" icon={Users} custom={4} />
        <StatCard label="Unbilled Expenses" value={data?.unbilledExpensesCount ?? 0} sub="Ready to bill" color="blue" icon={CreditCard} custom={5} />
      </motion.div>

      {/* Analytics & Performance Graph Section */}
      {!isViewer && (data?.weeklyTrends || []).length > 0 && (
        <motion.div
          variants={fadeUp}
          className="mb-8 card-lift bg-notion-sidebar rounded-2xl border border-notion-border p-6 shadow-sm relative overflow-hidden"
        >
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-serif font-bold text-notion-text text-lg flex items-center gap-2">
                <TrendingUp size={18} className="text-orange-500" /> Weekly Activity & Earnings Trend
              </h2>
              <p className="text-xs text-notion-secondary">Daily hours logged and earned revenue over the last 7 days.</p>
            </div>
            <Link to="/reports" className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1">
              View Detailed Reports <ArrowRight size={13} />
            </Link>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.weeklyTrends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorHours" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ea580c" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#ea580c" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorEarnings" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" opacity={0.1} />
                <XAxis dataKey="day" stroke="currentColor" className="text-[11px] text-notion-secondary" />
                <YAxis stroke="currentColor" className="text-[11px] text-notion-secondary" />
                <Tooltip content={<CustomChartTooltip />} />
                <Area type="monotone" dataKey="hours" name="Hours" stroke="#ea580c" strokeWidth={2.5} fillOpacity={1} fill="url(#colorHours)" />
                <Area type="monotone" dataKey="earnings" name="Earnings ($)" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorEarnings)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>
      )}

      {/* 2-Column Content Layout */}
      <div className="grid lg:grid-cols-3 gap-6">

        {/* Column 1 & 2: Today's Focus & Budget Monitor */}
        <div className="lg:col-span-2 space-y-6">

          {/* Today's Focus */}
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT}
            variants={fadeUp}
            className="card-lift bg-notion-sidebar rounded-2xl border border-notion-border shadow-sm overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-notion-border flex items-center justify-between bg-notion-bg/40">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-orange-500/10 text-orange-500 rounded-lg">
                  <Flame size={18} />
                </div>
                <div>
                  <h2 className="font-serif font-bold text-notion-text text-base">Today's Focus</h2>
                  <p className="text-xs text-notion-secondary">Time logged for today's tasks</p>
                </div>
              </div>
              <Link to="/time-log" className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:text-orange-700 flex items-center gap-1 group">
                Open Time Log <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            <div className="p-3">
              {(data?.todayEntries || []).length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-notion-secondary">
                  <Clock size={36} className="mb-2 opacity-20 text-orange-500" />
                  <p className="text-xs font-semibold text-notion-text">No time logged yet today.</p>
                  <p className="text-xs text-notion-secondary mb-3">Start a stopwatch or log a manual entry.</p>
                  <button onClick={() => navigate('/time-log')} className="btn-primary text-xs py-1.5 px-3">
                    <PlayCircle size={14} /> Start Timer
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {data.todayEntries.map((entry) => (
                    <div key={entry.id} className="group flex items-center justify-between p-3 rounded-xl hover:bg-notion-hover transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center font-bold text-xs border border-orange-500/20">
                          {(entry.client_name || 'N/A').substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-notion-text group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">{entry.task || entry.project || 'Uncategorized Task'}</p>
                          <p className="text-[11px] font-medium text-notion-secondary">{entry.client_name || 'No Client'}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-notion-text font-mono">{formatHours(entry.hours)} <span className="text-[10px] font-normal text-notion-secondary">hrs</span></p>
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 font-mono">{formatCurrency(entry.amount)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>

          {/* Project Budget Health Bar Monitor */}
          {!isViewer && (data?.projectBudgets || []).length > 0 && (
            <motion.div
              initial="hidden"
              whileInView="visible"
              viewport={VIEWPORT}
              variants={fadeUp}
              className="card-lift bg-notion-sidebar rounded-2xl border border-notion-border shadow-sm p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-serif font-bold text-notion-text text-base flex items-center gap-2">
                    <PieChart size={18} className="text-purple-500" /> Project Budget Health
                  </h2>
                  <p className="text-xs text-notion-secondary">Monitor project burn rate against budgeted thresholds.</p>
                </div>
                <Link to="/clients" className="text-xs font-semibold text-purple-600 dark:text-purple-400 hover:underline">
                  Manage Projects
                </Link>
              </div>

              <div className="space-y-4">
                {data.projectBudgets.map((proj) => {
                  const isHours = proj.budget_type === 'Hours';
                  const limit = proj.budget_amount || 1;
                  const current = isHours ? (proj.used_hours || 0) : ((proj.used_amount || 0) / 100);
                  const pct = Math.min(100, Math.round((current / limit) * 100));
                  const isOver = pct >= 100;
                  const isNear = pct >= (proj.budget_threshold || 80);

                  const barColor = isOver ? 'bg-red-500' : isNear ? 'bg-amber-500' : 'bg-emerald-500';

                  return (
                    <div key={proj.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-notion-text font-bold">{proj.name} <span className="text-notion-secondary font-normal">({proj.client_name || 'Client'})</span></span>
                        <span className="font-mono text-notion-secondary">
                          {isHours ? `${current.toFixed(1)} / ${limit} hrs` : `${formatCurrency(current * 100)} / ${formatCurrency(limit * 100)}`} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-notion-hover overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

        </div>

        {/* Column 3: Action Needed & Invoices */}
        <div className="space-y-6">

          {/* Action Needed Card */}
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT}
            variants={fadeUp}
            className="card-lift bg-notion-sidebar rounded-2xl border border-notion-border shadow-sm overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-notion-border flex items-center justify-between bg-notion-bg/40">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500/10 text-amber-500 rounded-lg">
                  <AlertCircle size={18} />
                </div>
                <h2 className="font-serif font-bold text-notion-text text-base">Action Needed</h2>
              </div>
              <Link to="/invoices" className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-700 flex items-center gap-1 group">
                All Invoices <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            <div className="p-3">
              {(data?.upcomingInvoices || []).length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-notion-secondary">
                  <CheckCircle2 size={36} className="mb-2 opacity-20 text-emerald-500" />
                  <p className="text-xs font-semibold text-notion-text">All caught up!</p>
                  <p className="text-xs text-notion-secondary">No invoices due within the next 7 days.</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {data.upcomingInvoices.map((inv) => {
                    const isOverdue = inv.status === 'Overdue';
                    return (
                      <Link
                        key={inv.id}
                        to="/invoices"
                        className="group flex items-center justify-between p-3 rounded-xl hover:bg-notion-hover transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${isOverdue ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
                          <div>
                            <p className="text-xs font-bold text-notion-text group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">{inv.invoice_number}</p>
                            <p className="text-[11px] font-medium text-notion-secondary">{inv.client_name}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-bold text-notion-text font-mono">{formatCurrency(inv.total)}</p>
                          <p className={`text-[10px] font-semibold mt-0.5 ${isOverdue ? 'text-red-500 bg-red-500/10 px-1.5 py-0.5 rounded' : 'text-notion-secondary'}`}>
                            {isOverdue ? 'Overdue' : `Due ${formatDate(inv.due_date)}`}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>

          {/* Quick Shortcuts Card */}
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT}
            variants={fadeUp}
            className="card-lift bg-notion-sidebar rounded-2xl border border-notion-border p-5 shadow-sm space-y-3"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-notion-secondary">Quick Shortcuts</h3>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              <button onClick={() => navigate('/time-log')} className="p-3 rounded-xl bg-notion-hover hover:bg-orange-500/10 hover:text-orange-500 transition-colors flex items-center gap-2 text-left">
                <Clock size={16} className="text-orange-500" /> Log Time
              </button>
              <button onClick={() => navigate('/invoices')} className="p-3 rounded-xl bg-notion-hover hover:bg-emerald-500/10 hover:text-emerald-500 transition-colors flex items-center gap-2 text-left">
                <FileText size={16} className="text-emerald-500" /> New Invoice
              </button>
              <button onClick={() => navigate('/expenses')} className="p-3 rounded-xl bg-notion-hover hover:bg-purple-500/10 hover:text-purple-500 transition-colors flex items-center gap-2 text-left">
                <CreditCard size={16} className="text-purple-500" /> Log Expense
              </button>
              <button onClick={() => navigate('/reports')} className="p-3 rounded-xl bg-notion-hover hover:bg-blue-500/10 hover:text-blue-500 transition-colors flex items-center gap-2 text-left">
                <TrendingUp size={16} className="text-blue-500" /> Reports
              </button>
            </div>
          </motion.div>

        </div>

      </div>
    </motion.div>
  );
}
