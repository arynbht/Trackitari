import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dashboard } from '../utils/api.js';
import { formatCurrency, formatDate, formatHours } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { 
  Clock, DollarSign, FileText, Users, 
  ArrowRight, Plus, Calendar, AlertCircle, 
  CheckCircle2, Flame, PlayCircle, PlusCircle, Activity
} from 'lucide-react';

function StatCard({ label, value, sub, color, icon: Icon }) {
  const colors = {
    blue: 'bg-gradient-to-br from-blue-50 to-blue-100/50 border-blue-100 text-blue-700 dark:from-blue-900/20 dark:to-blue-800/10 dark:border-blue-800/30 dark:text-blue-400',
    green: 'bg-gradient-to-br from-emerald-50 to-emerald-100/50 border-emerald-100 text-emerald-700 dark:from-emerald-900/20 dark:to-emerald-800/10 dark:border-emerald-800/30 dark:text-emerald-400',
    amber: 'bg-gradient-to-br from-amber-50 to-amber-100/50 border-amber-100 text-amber-700 dark:from-amber-900/20 dark:to-amber-800/10 dark:border-amber-800/30 dark:text-amber-400',
    purple: 'bg-gradient-to-br from-purple-50 to-purple-100/50 border-purple-100 text-purple-700 dark:from-purple-900/20 dark:to-purple-800/10 dark:border-purple-800/30 dark:text-purple-400',
  };

  const iconColors = {
    blue: 'text-blue-500 dark:text-blue-400',
    green: 'text-emerald-500 dark:text-emerald-400',
    amber: 'text-amber-500 dark:text-amber-400',
    purple: 'text-purple-500 dark:text-purple-400',
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl border p-5 backdrop-blur-sm transition-all duration-300 hover:shadow-lg hover:-translate-y-1 ${colors[color]}`}>
      <div className="flex items-center justify-between mb-3 relative z-10">
        <p className="text-sm font-semibold uppercase tracking-wider opacity-80">{label}</p>
        <div className={`p-2 bg-white/60 dark:bg-black/20 rounded-xl shadow-sm ${iconColors[color]}`}>
          <Icon size={20} strokeWidth={2.5} />
        </div>
      </div>
      <div className="relative z-10">
        <p className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mb-1">{value}</p>
        {sub && <p className="text-xs opacity-70 font-medium">{sub}</p>}
      </div>
      
      {/* Decorative background flare */}
      <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/40 dark:bg-white/5 rounded-full blur-2xl opacity-50 z-0 pointer-events-none" />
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

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-notion-secondary dark:text-[#888886] animate-pulse gap-2">
      <Activity size={20} className="animate-spin" /> Loading dashboard...
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto pb-10 page-enter">
      <Breadcrumb items={[{ label: 'Overview' }]} />

      <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 mt-2 gap-4">
        <div>
          <p className="text-sm text-notion-secondary dark:text-[#888886] mb-1 font-medium flex items-center gap-1.5">
            <Calendar size={14} /> {today}
          </p>
          <h1 className="text-4xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-600 dark:from-white dark:to-slate-400">
            Good morning 👋
          </h1>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/time-log')} className="btn-primary hover:scale-105 transition-transform duration-200 shadow-sm">
            <PlayCircle size={16} /> Log Time
          </button>
          <button onClick={() => navigate('/invoices')} className="btn-ghost hover:scale-105 transition-transform duration-200 border border-transparent dark:border-[#2f2f2f] bg-white dark:bg-[#252525] shadow-sm">
            <PlusCircle size={16} /> New Invoice
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        <StatCard label="Hours this week" value={formatHours(data?.weekHours)} color="blue" icon={Clock} />
        <StatCard label="Earned this month" value={formatCurrency(data?.monthEarned)} color="green" icon={DollarSign} />
        <StatCard label="Unpaid invoices" value={data?.unpaidInvoices ?? 0} color="amber" icon={FileText} />
        <StatCard label="Active clients" value={data?.activeClients ?? 0} color="purple" icon={Users} />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Today's entries */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-100 dark:border-[#2f2f2f] shadow-sm overflow-hidden flex flex-col transition-shadow hover:shadow-md">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-[#2f2f2f] bg-slate-50/50 dark:bg-[#1f1f1f] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg">
                <Flame size={18} />
              </div>
              <h2 className="font-bold text-slate-800 dark:text-[#e6e6e4] text-lg">Today's Focus</h2>
            </div>
            <Link to="/time-log" className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1 group">
              View all <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
          <div className="flex-1 p-2">
            {(data?.todayEntries || []).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-400 dark:text-[#888886]">
                <Clock size={40} className="mb-3 opacity-20" />
                <p className="text-sm font-medium">No entries yet today.</p>
                <button onClick={() => navigate('/time-log')} className="mt-4 text-xs font-semibold text-blue-600 bg-blue-50 dark:bg-blue-900/20 px-3 py-1.5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors">
                  Start Timer
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {data.todayEntries.map((entry) => (
                  <div key={entry.id} className="group flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-[#252525] transition-colors cursor-pointer">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-[#2a2a2a] flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 text-xs border border-white dark:border-[#333]">
                        {(entry.client_name || 'N/A').substring(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-800 dark:text-[#e6e6e4] group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{entry.task || entry.project || 'Uncategorized Task'}</p>
                        <p className="text-xs font-medium text-slate-500 dark:text-[#888886]">{entry.client_name || 'No client'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-slate-800 dark:text-[#e6e6e4]">{formatHours(entry.hours)} <span className="text-xs font-medium text-slate-400">hr</span></p>
                      <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 inline-block px-1.5 py-0.5 rounded mt-0.5">{formatCurrency(entry.amount)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Upcoming invoices */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-100 dark:border-[#2f2f2f] shadow-sm overflow-hidden flex flex-col transition-shadow hover:shadow-md">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-[#2f2f2f] bg-slate-50/50 dark:bg-[#1f1f1f] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-lg">
                <AlertCircle size={18} />
              </div>
              <h2 className="font-bold text-slate-800 dark:text-[#e6e6e4] text-lg">Action Needed</h2>
            </div>
            <Link to="/invoices" className="text-sm font-medium text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 flex items-center gap-1 group">
              All Invoices <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
          <div className="flex-1 p-2">
            {(data?.upcomingInvoices || []).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-400 dark:text-[#888886]">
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
                      className="group flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-[#252525] transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-2 h-2 rounded-full ${isOverdue ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
                        <div>
                          <p className="text-sm font-bold text-slate-800 dark:text-[#e6e6e4] group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">{inv.invoice_number}</p>
                          <p className="text-xs font-medium text-slate-500 dark:text-[#888886]">{inv.client_name}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-800 dark:text-[#e6e6e4]">{formatCurrency(inv.total)}</p>
                        <p className={`text-xs font-medium mt-0.5 ${isOverdue ? 'text-red-500 bg-red-50 dark:bg-red-900/20 px-1.5 py-0.5 rounded' : 'text-slate-500 dark:text-[#888886]'}`}>
                          {isOverdue ? 'Overdue' : `Due ${formatDate(inv.due_date)}`}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
