import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { dashboard, settings as settingsApi } from '../utils/api.js';
import { formatCurrency, formatDate, formatHours } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { fadeUp, staggerContainer, VIEWPORT } from '../utils/motion.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Clock, DollarSign, FileText, Users,
  ArrowRight, Plus, Calendar, AlertCircle,
  CheckCircle2, Flame, PlayCircle, PlusCircle, Activity,
  ClipboardList
} from 'lucide-react';

function StatCard({ label, value, sub, color, icon: Icon, custom }) {
  const colors = {
    blue: 'bg-gradient-to-br from-orange-50 to-orange-100/50 border-orange-100 text-orange-700 dark:from-orange-900/20 dark:to-orange-800/10 dark:border-orange-800/30 dark:text-orange-400',
    green: 'bg-gradient-to-br from-emerald-50 to-emerald-100/50 border-emerald-100 text-emerald-700 dark:from-emerald-900/20 dark:to-emerald-800/10 dark:border-emerald-800/30 dark:text-emerald-400',
    amber: 'bg-gradient-to-br from-amber-50 to-amber-100/50 border-amber-100 text-amber-700 dark:from-amber-900/20 dark:to-amber-800/10 dark:border-amber-800/30 dark:text-amber-400',
    purple: 'bg-gradient-to-br from-purple-50 to-purple-100/50 border-purple-100 text-purple-700 dark:from-purple-900/20 dark:to-purple-800/10 dark:border-purple-800/30 dark:text-purple-400',
  };

  const iconColors = {
    blue: 'text-orange-500 dark:text-orange-400',
    green: 'text-emerald-500 dark:text-emerald-400',
    amber: 'text-amber-500 dark:text-amber-400',
    purple: 'text-purple-500 dark:text-purple-400',
  };

  return (
    <motion.div
      variants={fadeUp}
      custom={custom}
      className={`card-lift relative overflow-hidden rounded-2xl border p-5 backdrop-blur-sm ${colors[color]}`}
    >
      <div className="flex items-center justify-between mb-3 relative z-10">
        <p className="text-sm font-semibold uppercase tracking-wider opacity-80">{label}</p>
        <div className={`p-2 bg-white/60 dark:bg-black/20 rounded-xl shadow-sm ${iconColors[color]}`}>
          <Icon size={20} strokeWidth={2.5} />
        </div>
      </div>
      <div className="relative z-10">
        <p className="text-3xl font-extrabold tracking-tight text-notion-text mb-1">{value}</p>
        {sub && <p className="text-xs opacity-70 font-medium">{sub}</p>}
      </div>

      {/* Decorative background flare */}
      <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/40 dark:bg-white/5 rounded-full blur-2xl opacity-50 z-0 pointer-events-none" />
    </motion.div>
  );
}

function timeOfDayGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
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

  if (isMember) {
    return (
      <motion.div className="max-w-6xl mx-auto pb-10" initial="hidden" animate="visible" variants={staggerContainer}>
        <Breadcrumb items={[{ label: 'Overview' }]} />

        <motion.div custom={0} variants={fadeUp} className="flex flex-col md:flex-row md:items-end justify-between mb-8 mt-2 gap-4">
          <div>
            <p className="text-sm text-notion-secondary mb-1 font-medium flex items-center gap-1.5">
              <Calendar size={14} /> {today}
            </p>
            <h1 className="text-4xl font-serif font-semibold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-notion-text to-notion-secondary">
              {timeOfDayGreeting()}{data?.userName ? `, ${data.userName.split(' ')[0]}` : ''}
            </h1>
            <p className="text-sm text-notion-secondary mt-1">Your personal work summary.</p>
          </div>
          <button onClick={() => navigate('/time-log')} className="btn-primary hover:scale-105 transition-transform duration-200 shadow-sm">
            <PlayCircle size={16} /> Log Time
          </button>
        </motion.div>

        <motion.div variants={staggerContainer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-10">
          <StatCard label="Hours this week" value={formatHours(data?.weekHours)} color="blue" icon={Clock} custom={0} />
          <StatCard label="Earned this month" value={formatCurrency(data?.monthEarned)} color="green" icon={DollarSign} custom={1} />
          {data?.pendingApproval > 0 && (
            <StatCard label="Pending approval" value={data.pendingApproval} sub="entries awaiting admin review" color="amber" icon={AlertCircle} custom={2} />
          )}
        </motion.div>

        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true }}
          variants={fadeUp}
          custom={0}
          className="card-lift bg-notion-bg rounded-2xl border border-notion-border shadow-sm overflow-hidden"
        >
          <div className="px-6 py-5 border-b border-notion-border bg-notion-sidebar flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 rounded-lg">
                <Flame size={18} />
              </div>
              <h2 className="font-serif font-bold text-notion-text text-lg">Today's Focus</h2>
            </div>
            <Link to="/time-log" className="text-sm font-medium text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 flex items-center gap-1 group">
              View all <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
          <div className="p-2">
            {(data?.todayEntries || []).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-notion-secondary">
                <Clock size={40} className="mb-3 opacity-20" />
                <p className="text-sm font-medium">No entries yet today.</p>
                <button onClick={() => navigate('/time-log')} className="mt-4 text-xs font-semibold text-orange-600 bg-orange-50 dark:bg-orange-900/20 px-3 py-1.5 rounded-full hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-colors">
                  Start Timer
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {data.todayEntries.map((entry) => (
                  <div key={entry.id} className="group flex items-center justify-between p-3 rounded-xl hover:bg-notion-hover transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-notion-hover flex items-center justify-center font-bold text-notion-text text-xs border border-notion-bg">
                        {(entry.client_name || 'N/A').substring(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-notion-text">{entry.task || entry.project || 'Uncategorized Task'}</p>
                        <p className="text-xs font-medium text-notion-secondary">{entry.client_name || 'No client'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-notion-text">{formatHours(entry.hours)} <span className="text-xs font-medium text-notion-secondary">hr</span></p>
                      {entry.approval_status === 'pending' && (
                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 inline-block px-1.5 py-0.5 rounded mt-0.5">Pending</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    );
  }

  if (isViewer) {
    return (
      <motion.div className="max-w-4xl mx-auto pb-10" initial="hidden" animate="visible" variants={staggerContainer}>
        <Breadcrumb items={[{ label: 'Overview' }]} />

        {/* Welcome Header */}
        <motion.div custom={0} variants={fadeUp} className="flex flex-col md:flex-row md:items-end justify-between mb-8 mt-2 gap-4">
          <div>
            <p className="text-sm text-notion-secondary mb-1 font-medium flex items-center gap-1.5">
              <Calendar size={14} /> {today}
            </p>
            <h1 className="text-4xl font-serif font-semibold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-notion-text to-notion-secondary">
              Welcome to the Workspace Portal
            </h1>
            <p className="text-sm text-notion-secondary mt-1">
              You are viewing {businessName || name ? `${businessName || name}'s workspace` : 'this workspace'} in guest mode.
            </p>
          </div>
        </motion.div>

        {/* Read-only Access Notice Banner */}
        <motion.div
          variants={fadeUp}
          className="mb-8 p-5 bg-gradient-to-r from-orange-50 to-orange-100/50 border border-orange-100 dark:from-orange-950/20 dark:to-orange-900/10 dark:border-orange-900/30 rounded-2xl flex gap-4 items-start shadow-sm"
        >
          <div className="p-2 bg-white/85 dark:bg-black/20 text-orange-600 dark:text-orange-400 rounded-xl flex-shrink-0 mt-0.5 animate-pulse">
            <Clock size={20} />
          </div>
          <div>
            <h3 className="font-serif font-bold text-notion-text text-sm mb-1">Guest Mode Active</h3>
            <p className="text-xs text-notion-secondary leading-relaxed">
              You have secure, view-only privileges. Browse work logs and daily updates from the sidebar navigation or use the links below to access detailed views.
            </p>
          </div>
        </motion.div>

        {/* Navigation Cards */}
        <motion.div variants={staggerContainer} className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
          <motion.div
            variants={fadeUp}
            onClick={() => navigate('/time-log')}
            className="card-lift bg-white dark:bg-notion-sidebar border border-notion-border rounded-2xl p-6 shadow-sm flex flex-col justify-between min-h-[160px] cursor-pointer hover:border-orange-500/30 dark:hover:border-orange-400/20 transition-all relative overflow-hidden"
          >
            <div className="absolute -right-6 -top-6 w-24 h-24 bg-orange-500/5 dark:bg-orange-400/5 rounded-full blur-xl pointer-events-none" />
            <div className="flex items-center justify-between mb-4">
              <div className="p-3 bg-orange-500/10 dark:bg-orange-500/20 text-orange-500 dark:text-orange-400 rounded-xl">
                <Clock size={22} />
              </div>
              <span className="text-xs text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 font-semibold px-2.5 py-1 rounded-full">
                {formatHours(data?.weekHours)} hrs this week
              </span>
            </div>
            <div>
              <h2 className="font-serif font-bold text-notion-text text-lg mb-1 flex items-center gap-1.5 group">
                Time Log <ArrowRight size={16} className="text-notion-secondary group-hover:translate-x-1 transition-transform" />
              </h2>
              <p className="text-xs text-notion-secondary">
                Review work hours, tasks, and historical logging for projects.
              </p>
            </div>
          </motion.div>

          <motion.div
            variants={fadeUp}
            onClick={() => navigate('/daily-reports')}
            className="card-lift bg-white dark:bg-notion-sidebar border border-notion-border rounded-2xl p-6 shadow-sm flex flex-col justify-between min-h-[160px] cursor-pointer hover:border-emerald-500/30 dark:hover:border-emerald-400/20 transition-all relative overflow-hidden"
          >
            <div className="absolute -right-6 -top-6 w-24 h-24 bg-emerald-500/5 dark:bg-emerald-400/5 rounded-full blur-xl pointer-events-none" />
            <div className="flex items-center justify-between mb-4">
              <div className="p-3 bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-500 dark:text-emerald-400 rounded-xl">
                <ClipboardList size={22} />
              </div>
            </div>
            <div>
              <h2 className="font-serif font-bold text-notion-text text-lg mb-1 flex items-center gap-1.5 group">
                Daily Reports <ArrowRight size={16} className="text-notion-secondary group-hover:translate-x-1 transition-transform" />
              </h2>
              <p className="text-xs text-notion-secondary">
                Read daily summaries, progress reports, and blockers.
              </p>
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div className="max-w-6xl mx-auto pb-10" initial="hidden" animate="visible" variants={staggerContainer}>
      <Breadcrumb items={[{ label: 'Overview' }]} />

      <motion.div custom={0} variants={fadeUp} className="flex flex-col md:flex-row md:items-end justify-between mb-8 mt-2 gap-4">
        <div>
          <p className="text-sm text-notion-secondary mb-1 font-medium flex items-center gap-1.5">
            <Calendar size={14} /> {today}
          </p>
          <h1 className="text-4xl font-serif font-semibold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-notion-text to-notion-secondary">
            {timeOfDayGreeting()}{name ? `, ${name.split(' ')[0]}` : ''}
          </h1>
          <p className="text-sm text-notion-secondary mt-1">Here's where your work and billing stand right now.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/time-log')} className="btn-primary hover:scale-105 transition-transform duration-200 shadow-sm">
            <PlayCircle size={16} /> Log Time
          </button>
          <button onClick={() => navigate('/invoices')} className="btn-ghost hover:scale-105 transition-transform duration-200 border border-transparent bg-notion-bg shadow-sm">
            <PlusCircle size={16} /> New Invoice
          </button>
        </div>
      </motion.div>

      {/* Stats */}
      <motion.div variants={staggerContainer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        <StatCard label="Hours this week" value={formatHours(data?.weekHours)} color="blue" icon={Clock} custom={0} />
        <StatCard label="Earned this month" value={formatCurrency(data?.monthEarned)} color="green" icon={DollarSign} custom={1} />
        <StatCard label="Unpaid invoices" value={data?.unpaidInvoices ?? 0} color="amber" icon={FileText} custom={2} />
        <StatCard label="Active clients" value={data?.activeClients ?? 0} color="purple" icon={Users} custom={3} />
      </motion.div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Today's entries */}
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT}
          variants={fadeUp}
          custom={0}
          className="card-lift bg-notion-bg rounded-2xl border border-notion-border shadow-sm overflow-hidden flex flex-col"
        >
          <div className="px-6 py-5 border-b border-notion-border bg-notion-sidebar flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 rounded-lg">
                <Flame size={18} />
              </div>
              <h2 className="font-serif font-bold text-notion-text text-lg">Today's Focus</h2>
            </div>
            <Link to="/time-log" className="text-sm font-medium text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 flex items-center gap-1 group">
              View all <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
          <div className="flex-1 p-2">
            {(data?.todayEntries || []).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-notion-secondary">
                <Clock size={40} className="mb-3 opacity-20" />
                <p className="text-sm font-medium">No entries yet today.</p>
                <button onClick={() => navigate('/time-log')} className="mt-4 text-xs font-semibold text-orange-600 bg-orange-50 dark:bg-orange-900/20 px-3 py-1.5 rounded-full hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-colors">
                  Start Timer
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {data.todayEntries.map((entry) => (
                  <div key={entry.id} className="group flex items-center justify-between p-3 rounded-xl hover:bg-notion-hover transition-colors cursor-pointer">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-notion-hover flex items-center justify-center font-bold text-notion-text text-xs border border-notion-bg">
                        {(entry.client_name || 'N/A').substring(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-notion-text group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">{entry.task || entry.project || 'Uncategorized Task'}</p>
                        <p className="text-xs font-medium text-notion-secondary">{entry.client_name || 'No client'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-notion-text">{formatHours(entry.hours)} <span className="text-xs font-medium text-notion-secondary">hr</span></p>
                      <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 inline-block px-1.5 py-0.5 rounded mt-0.5">{formatCurrency(entry.amount)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>

        {/* Upcoming invoices */}
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT}
          variants={fadeUp}
          custom={1}
          className="card-lift bg-notion-bg rounded-2xl border border-notion-border shadow-sm overflow-hidden flex flex-col"
        >
          <div className="px-6 py-5 border-b border-notion-border bg-notion-sidebar flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-lg">
                <AlertCircle size={18} />
              </div>
              <h2 className="font-serif font-bold text-notion-text text-lg">Action Needed</h2>
            </div>
            <Link to="/invoices" className="text-sm font-medium text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 flex items-center gap-1 group">
              All Invoices <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
          <div className="flex-1 p-2">
            {(data?.upcomingInvoices || []).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-notion-secondary">
                <CheckCircle2 size={40} className="mb-3 opacity-20 text-emerald-500" />
                <p className="text-sm font-medium">All caught up! No invoices due soon.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {data.upcomingInvoices.map((inv) => {
                  const isOverdue = inv.status === 'Overdue';
                  return (
                    <Link
                      key={inv.id}
                      to="/invoices"
                      className="group flex items-center justify-between p-3 rounded-xl hover:bg-notion-hover transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-2 h-2 rounded-full ${isOverdue ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
                        <div>
                          <p className="text-sm font-bold text-notion-text group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">{inv.invoice_number}</p>
                          <p className="text-xs font-medium text-notion-secondary">{inv.client_name}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-notion-text">{formatCurrency(inv.total)}</p>
                        <p className={`text-xs font-medium mt-0.5 ${isOverdue ? 'text-red-500 bg-red-50 dark:bg-red-900/20 px-1.5 py-0.5 rounded' : 'text-notion-secondary'}`}>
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
      </div>
    </motion.div>
  );
}
