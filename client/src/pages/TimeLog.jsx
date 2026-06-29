import { useState, useEffect } from 'react';
import { timeEntries, clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatHours, formatDate, statusColor, todayISO, calcHours } from '../utils/formatters.js';
import InlineEdit from '../components/ui/InlineEdit.jsx';
import Modal from '../components/ui/Modal.jsx';
import SlashMenu from '../components/ui/SlashMenu.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const STATUS_OPTIONS = ['Uninvoiced', 'Invoiced', 'Paid'];
const SORT_KEYS = ['date', 'client_name', 'project', 'hours', 'amount', 'status'];
const CHART_PERIODS = ['week', 'month', 'year', 'all'];

function EntryForm({ initial = {}, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    date: todayISO(), client_id: '', project: '', task: '',
    start_time: '', end_time: '', hours: '', rate: '', status: 'Uninvoiced', notes: '',
    ...initial,
    rate: initial.rate !== undefined ? (initial.rate / 100) : '',
  });

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  function handleTimeChange(key, val) {
    const updated = { ...form, [key]: val };
    if (updated.start_time && updated.end_time) {
      updated.hours = calcHours(updated.start_time, updated.end_time);
    }
    setForm(updated);
  }

  function handleSubmit(e) {
    e.preventDefault();
    const hours = parseFloat(form.hours) || 0;
    const rate = parseFloat(form.rate) || 0;
    onSave({ ...form, hours, rate, client_id: form.client_id || null });
  }

  const inputCls = 'w-full px-2 py-1.5 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-md bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent';

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Date *</label>
          <input type="date" value={form.date} onChange={e => set('date', e.target.value)} required className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Client</label>
          <select value={form.client_id} onChange={e => set('client_id', e.target.value)} className={inputCls}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Project</label>
          <input value={form.project} onChange={e => set('project', e.target.value)} className={inputCls} placeholder="Project name" />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Task</label>
          <input value={form.task} onChange={e => set('task', e.target.value)} className={inputCls} placeholder="Task description" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Start</label>
          <input type="time" value={form.start_time} onChange={e => handleTimeChange('start_time', e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">End</label>
          <input type="time" value={form.end_time} onChange={e => handleTimeChange('end_time', e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Hours</label>
          <input type="number" step="0.25" min="0" value={form.hours} onChange={e => set('hours', e.target.value)} className={inputCls} placeholder="0.00" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Rate ($/hr)</label>
          <input type="number" step="0.01" min="0" value={form.rate} onChange={e => set('rate', e.target.value)} className={inputCls} placeholder="0.00" />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Status</label>
          <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
            {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Notes</label>
        <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} className={inputCls} placeholder="Optional notes…" />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
        <button type="submit" className="btn-primary">Save</button>
      </div>
    </form>
  );
}

// ── Chart helpers ─────────────────────────────────────────────────────────────

function getChartBuckets(entries, period, selectedMonth) {
  const now = new Date();

  if (period === 'week') {
    const mondayOffset = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - mondayOffset);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      const day = entries.filter(e => e.date === dateStr);
      return {
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        hours: day.reduce((s, e) => s + (e.hours || 0), 0),
        amount: day.reduce((s, e) => s + (e.amount || 0), 0),
      };
    });
  }

  if (period === 'month') {
    const [yearStr, monthNumStr] = selectedMonth.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthNumStr, 10) - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthStr = selectedMonth;
    const monthEntries = entries.filter(e => e.date && e.date.startsWith(monthStr));
    const buckets = [];
    let start = 1;
    while (start <= daysInMonth) {
      const end = Math.min(start + 6, daysInMonth);
      const days = Array.from({ length: end - start + 1 }, (_, i) =>
        `${monthStr}-${String(start + i).padStart(2, '0')}`
      );
      const week = monthEntries.filter(e => days.includes(e.date));
      buckets.push({
        label: `${start}–${end}`,
        hours: week.reduce((s, e) => s + (e.hours || 0), 0),
        amount: week.reduce((s, e) => s + (e.amount || 0), 0),
      });
      start += 7;
    }
    return buckets;
  }

  if (period === 'year') {
    const year = now.getFullYear();
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return Array.from({ length: 12 }, (_, i) => {
      const ms = `${year}-${String(i + 1).padStart(2, '0')}`;
      const me = entries.filter(e => e.date && e.date.startsWith(ms));
      return {
        label: names[i],
        hours: me.reduce((s, e) => s + (e.hours || 0), 0),
        amount: me.reduce((s, e) => s + (e.amount || 0), 0),
      };
    });
  }

  // 'all' — group by month; switch to years if span > 24 months
  const dates = entries.map(e => e.date).filter(Boolean).sort();
  if (!dates.length) return [];
  const first = new Date(dates[0]);
  const last = new Date(dates[dates.length - 1]);
  const spanMonths =
    (last.getFullYear() - first.getFullYear()) * 12 +
    (last.getMonth() - first.getMonth()) + 1;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  if (spanMonths > 24) {
    return Array.from(
      { length: last.getFullYear() - first.getFullYear() + 1 },
      (_, i) => {
        const yr = first.getFullYear() + i;
        const ye = entries.filter(e => e.date && e.date.startsWith(String(yr)));
        return {
          label: String(yr),
          hours: ye.reduce((s, e) => s + (e.hours || 0), 0),
          amount: ye.reduce((s, e) => s + (e.amount || 0), 0),
        };
      }
    );
  }

  const buckets = [];
  const cur = new Date(first.getFullYear(), first.getMonth(), 1);
  const endDate = new Date(last.getFullYear(), last.getMonth(), 1);
  while (cur <= endDate) {
    const ms = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`;
    const me = entries.filter(e => e.date && e.date.startsWith(ms));
    const lbl = spanMonths > 12
      ? `${names[cur.getMonth()]} '${String(cur.getFullYear()).slice(2)}`
      : names[cur.getMonth()];
    buckets.push({
      label: lbl,
      hours: me.reduce((s, e) => s + (e.hours || 0), 0),
      amount: me.reduce((s, e) => s + (e.amount || 0), 0),
    });
    cur.setMonth(cur.getMonth() + 1);
  }
  return buckets;
}

function getPeriodEntries(entries, period, selectedMonth) {
  const now = new Date();
  if (period === 'week') {
    const mondayOffset = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - mondayOffset);
    const sun = new Date(monday);
    sun.setDate(monday.getDate() + 6);
    const from = monday.toISOString().split('T')[0];
    const to = sun.toISOString().split('T')[0];
    return entries.filter(e => e.date >= from && e.date <= to);
  }
  if (period === 'month') {
    return entries.filter(e => e.date && e.date.startsWith(selectedMonth));
  }
  if (period === 'year') {
    return entries.filter(e => e.date && e.date.startsWith(String(now.getFullYear())));
  }
  return entries;
}

function getAvailableMonths(entries) {
  const now = new Date();
  const dates = entries.map(e => e.date).filter(Boolean).sort();
  const earliest = dates.length ? new Date(dates[0]) : now;
  const cur = new Date(now.getFullYear(), now.getMonth(), 1);
  const start = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
  const months = [];
  while (cur >= start) {
    months.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`);
    cur.setMonth(cur.getMonth() - 1);
  }
  return months;
}

function formatMonthLabel(monthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function BarChart({ data, metric }) {
  if (!data.length) {
    return (
      <div className="h-28 flex items-center justify-center text-sm text-notion-secondary dark:text-[#888886]">
        No data
      </div>
    );
  }

  const maxVal = Math.max(...data.map(d => d[metric]), 0.001);
  const BAR_H = 88;

  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height: BAR_H + 'px' }}>
        {data.map((d, i) => {
          const h = d[metric] > 0 ? Math.max((d[metric] / maxVal) * BAR_H, 4) : 0;
          const tip = metric === 'hours'
            ? `${d.label}: ${d[metric].toFixed(2)}h`
            : `${d.label}: $${(d[metric] / 100).toFixed(2)}`;
          return (
            <div
              key={i}
              title={tip}
              className="flex-1 flex items-end cursor-default group"
              style={{ height: '100%' }}
            >
              <div
                className="w-full rounded-t-sm transition-all duration-300 bg-emerald-500 dark:bg-emerald-600 group-hover:bg-emerald-400 dark:group-hover:bg-emerald-500"
                style={{ height: `${h}px` }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-[3px] mt-1.5">
        {data.map((d, i) => (
          <div
            key={i}
            className="flex-1 text-center truncate text-notion-secondary dark:text-[#888886]"
            style={{ fontSize: '9px' }}
          >
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function TimeLog() {
  const [entries, setEntries] = useState([]);
  const [clients, setClients] = useState([]);
  const [totals, setTotals] = useState({ total_hours: 0, total_amount: 0 });
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [filters, setFilters] = useState({ client_id: '', date_from: '', date_to: '', status: '' });
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [slashMenu, setSlashMenu] = useState(false);
  const [chartPeriod, setChartPeriod] = useState('week');
  const [chartMetric, setChartMetric] = useState('hours');
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // Timer state
  const [timerActive, setTimerActive] = useState(false);
  const [timerStart, setTimerStart] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const toast = useToast();
  const { auth } = useAuth();
  const isViewer = auth?.role === 'viewer';

  useEffect(() => {
    let interval;
    if (timerActive && timerStart) {
      interval = setInterval(() => {
        setElapsed(Math.floor((new Date() - timerStart) / 1000));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [timerActive, timerStart]);

  function formatElapsed(seconds) {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  function handleStartTimer() {
    setTimerStart(new Date());
    setTimerActive(true);
  }

  function handleStopTimer() {
    setTimerActive(false);
    const end = new Date();
    const formatTimeInput = (d) => d.toTimeString().slice(0, 5);
    const decimalHours = (elapsed / 3600).toFixed(2);
    setEditing({
      start_time: formatTimeInput(timerStart),
      end_time: formatTimeInput(end),
      hours: decimalHours,
    });
    setShowModal(true);
    setTimerStart(null);
    setElapsed(0);
  }

  async function load() {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
    const [res, cls] = await Promise.all([timeEntries.list(params), clientsApi.list()]);
    setEntries(res.entries);
    setTotals(res.totals);
    setClients(cls);
    setLoading(false);
  }

  useEffect(() => { load(); }, [filters]);

  async function handleSave(data) {
    try {
      if (editing?.id) {
        const updated = await timeEntries.update(editing.id, data);
        setEntries(e => e.map(x => x.id === updated.id ? updated : x));
        toast('Entry updated');
      } else {
        const created = await timeEntries.create(data);
        setEntries(e => [created, ...e]);
        toast('Entry added');
      }
      setShowModal(false);
      setEditing(null);
      load();
    } catch (err) {
      toast(err.error || 'Error saving entry', 'error');
    }
  }

  async function handleInlineUpdate(id, field, value) {
    try {
      const updated = await timeEntries.update(id, { [field]: value });
      setEntries(e => e.map(x => x.id === updated.id ? updated : x));
    } catch (err) {
      toast('Error updating field', 'error');
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this entry?')) return;
    await timeEntries.delete(id);
    setEntries(e => e.filter(x => x.id !== id));
    toast('Entry deleted');
  }

  async function handleBulkStatus(status) {
    if (selected.size === 0) return;
    await timeEntries.bulkStatus([...selected], status);
    setSelected(new Set());
    load();
    toast(`Marked ${selected.size} entries as ${status}`);
  }

  const sorted = [...entries].sort((a, b) => {
    const mult = sort.dir === 'asc' ? 1 : -1;
    const av = a[sort.key] ?? ''; const bv = b[sort.key] ?? '';
    return av < bv ? -mult : av > bv ? mult : 0;
  });

  function toggleSort(key) {
    setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });
  }

  function SortTh({ k, label }) {
    return (
      <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary dark:text-[#888886] uppercase tracking-wider border-b border-notion-border dark:border-[#2f2f2f] bg-notion-sidebar dark:bg-[#252525] cursor-pointer select-none hover:text-notion-text dark:hover:text-[#e6e6e4]"
        onClick={() => toggleSort(k)}>
        {label} {sort.key === k ? (sort.dir === 'asc' ? '↑' : '↓') : ''}
      </th>
    );
  }

  async function handleExportPDF() {
    try {
      await timeEntries.exportPDF(selected.size > 0 ? [...selected] : []);
    } catch {
      toast('Error generating PDF', 'error');
    }
  }

  const slashCommands = [
    { icon: '＋', label: 'New time entry', action: () => { setEditing(null); setShowModal(true); } },
    { icon: '✓', label: 'Mark selected as Invoiced', action: () => handleBulkStatus('Invoiced') },
    { icon: '⬇', label: 'Export CSV', action: () => timeEntries.exportCSV() },
    { icon: '⎙', label: 'Export PDF', action: handleExportPDF },
  ];

  // ── Chart data ──────────────────────────────────────────────────────────────
  const chartBuckets = getChartBuckets(entries, chartPeriod, selectedMonth);
  const periodEntries = getPeriodEntries(entries, chartPeriod, selectedMonth);
  const periodHours = periodEntries.reduce((s, e) => s + (e.hours || 0), 0);
  const periodAmount = periodEntries.reduce((s, e) => s + (e.amount || 0), 0);
  const periodLabel = chartPeriod === 'month'
    ? formatMonthLabel(selectedMonth)
    : { week: 'this week', year: 'this year', all: 'all time' }[chartPeriod];
  const availableMonths = getAvailableMonths(entries);

  return (
    <div>
      <Breadcrumb items={[{ label: 'Time Log' }]} />
      <div className="flex items-center justify-between mb-2">
        <h1 className="page-title">Time Log</h1>
        <div className="flex items-center gap-2">
          <button onClick={() => timeEntries.exportCSV()} className="btn-ghost text-xs">⬇ CSV</button>
          <button onClick={handleExportPDF} className="btn-ghost text-xs" title={selected.size > 0 ? `Export ${selected.size} selected as PDF` : 'Export all as PDF'}>
            ⎙ PDF{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
          {!isViewer && selected.size > 0 && (
            <button onClick={() => handleBulkStatus('Invoiced')} className="btn-ghost text-xs">
              Mark {selected.size} as Invoiced
            </button>
          )}
          {!isViewer && (timerActive ? (
            <div className="flex items-center gap-2 bg-red-50 dark:bg-red-900/20 text-red-600 rounded-md px-3 py-1.5 text-sm font-medium border border-red-200 dark:border-red-900/50">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="font-mono min-w-[60px] inline-block text-center">{formatElapsed(elapsed)}</span>
              <button onClick={handleStopTimer} className="ml-2 hover:text-red-800 transition-colors">
                Clock Out
              </button>
            </div>
          ) : (
            <button onClick={handleStartTimer} className="btn-primary bg-emerald-600 hover:bg-emerald-700">
              ▶ Start Timer
            </button>
          ))}
          {!isViewer && (
            <>
              <div className="relative border-l border-notion-border dark:border-[#2f2f2f] pl-2 ml-1">
                <button onClick={() => setSlashMenu(s => !s)} className="btn-ghost text-xs" title="Commands">/</button>
                {slashMenu && (
                  <div className="absolute right-0 top-8 z-50">
                    <SlashMenu commands={slashCommands} onClose={() => setSlashMenu(false)} />
                  </div>
                )}
              </div>
              <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn-primary">+ New entry</button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-4 p-3 bg-notion-sidebar dark:bg-[#252525] rounded-lg border border-notion-border dark:border-[#2f2f2f]">
        <select value={filters.client_id} onChange={e => setFilters(f => ({ ...f, client_id: e.target.value }))}
          className="text-xs px-2 py-1 border border-notion-border dark:border-[#3a3a3a] rounded bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4]">
          <option value="">All clients</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={filters.date_from} onChange={e => setFilters(f => ({ ...f, date_from: e.target.value }))}
          className="text-xs px-2 py-1 border border-notion-border dark:border-[#3a3a3a] rounded bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4]" />
        <input type="date" value={filters.date_to} onChange={e => setFilters(f => ({ ...f, date_to: e.target.value }))}
          className="text-xs px-2 py-1 border border-notion-border dark:border-[#3a3a3a] rounded bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4]" />
        <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
          className="text-xs px-2 py-1 border border-notion-border dark:border-[#3a3a3a] rounded bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4]">
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
        </select>
        {Object.values(filters).some(Boolean) && (
          <button onClick={() => setFilters({ client_id: '', date_from: '', date_to: '', status: '' })}
            className="text-xs text-notion-secondary dark:text-[#888886] hover:text-red-500">✕ Clear</button>
        )}
      </div>

      {/* Chart */}
      <div className="mb-4 border border-notion-border dark:border-[#2f2f2f] rounded-lg p-4 bg-white dark:bg-[#1e1e1e]">
        <div className="flex items-center justify-between mb-4">
          {/* Period selector */}
          <div className="flex gap-1 p-0.5 bg-notion-sidebar dark:bg-[#252525] rounded-lg border border-notion-border dark:border-[#2f2f2f]">
            {CHART_PERIODS.map(p => (
              <button
                key={p}
                onClick={() => setChartPeriod(p)}
                className={`text-xs px-3 py-1 rounded-md transition-colors capitalize ${
                  chartPeriod === p
                    ? 'bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] shadow-sm font-medium'
                    : 'text-notion-secondary dark:text-[#888886] hover:text-notion-text dark:hover:text-[#e6e6e4]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          {chartPeriod === 'month' && (
            <select
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="text-xs px-2 py-1 border border-notion-border dark:border-[#3a3a3a] rounded bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4]"
            >
              {availableMonths.map(m => (
                <option key={m} value={m}>{formatMonthLabel(m)}</option>
              ))}
            </select>
          )}
          {/* Metric toggle */}
          <div className="flex gap-1 p-0.5 bg-notion-sidebar dark:bg-[#252525] rounded-lg border border-notion-border dark:border-[#2f2f2f]">
            {[['hours', 'Hours'], ['amount', 'Earnings']].map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setChartMetric(val)}
                className={`text-xs px-3 py-1 rounded-md transition-colors ${
                  chartMetric === val
                    ? 'bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] shadow-sm font-medium'
                    : 'text-notion-secondary dark:text-[#888886] hover:text-notion-text dark:hover:text-[#e6e6e4]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Period totals */}
        <div className="flex gap-6 mb-4">
          <div>
            <div className="text-xs text-notion-secondary dark:text-[#888886] mb-0.5">Hours · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text dark:text-[#e6e6e4] tabular-nums">
              {formatHours(periodHours)}
            </div>
          </div>
          <div className="w-px bg-notion-border dark:bg-[#2f2f2f]" />
          <div>
            <div className="text-xs text-notion-secondary dark:text-[#888886] mb-0.5">Entries · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text dark:text-[#e6e6e4] tabular-nums">
              {periodEntries.length}
            </div>
          </div>
          <div className="w-px bg-notion-border dark:bg-[#2f2f2f]" />
          <div>
            <div className="text-xs text-notion-secondary dark:text-[#888886] mb-0.5">Earned · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text dark:text-[#e6e6e4] tabular-nums">
              {formatCurrency(periodAmount)}
            </div>
          </div>
        </div>

        {/* Bars */}
        {loading
          ? <div className="h-28 flex items-center justify-center text-sm text-notion-secondary dark:text-[#888886]">Loading…</div>
          : <BarChart data={chartBuckets} metric={chartMetric} />
        }
      </div>

      {/* Table */}
      <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-x-auto">
        <table className="notion-table">
          <thead>
            <tr>
              {!isViewer && (
                <th className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] bg-notion-sidebar dark:bg-[#252525] w-8">
                  <input type="checkbox"
                    checked={selected.size === entries.length && entries.length > 0}
                    onChange={e => setSelected(e.target.checked ? new Set(entries.map(x => x.id)) : new Set())}
                    className="rounded" />
                </th>
              )}
              <SortTh k="date" label="Date" />
              <SortTh k="client_name" label="Client" />
              <SortTh k="project" label="Project" />
              <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary uppercase tracking-wider border-b border-notion-border dark:border-[#2f2f2f] bg-notion-sidebar dark:bg-[#252525]">Task</th>
              <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary uppercase tracking-wider border-b border-notion-border dark:border-[#2f2f2f] bg-notion-sidebar dark:bg-[#252525]">Start / End</th>
              <SortTh k="hours" label="Hours" />
              <SortTh k="amount" label="Amount" />
              <SortTh k="status" label="Status" />
              {!isViewer && <th className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] bg-notion-sidebar dark:bg-[#252525] w-16"></th>}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={isViewer ? 8 : 10} className="text-center py-8 text-notion-secondary dark:text-[#888886]">Loading…</td></tr>
            )}
            {!loading && sorted.length === 0 && (
              <tr><td colSpan={isViewer ? 8 : 10} className="text-center py-8 text-notion-secondary dark:text-[#888886]">No entries found.</td></tr>
            )}
            {sorted.map(entry => (
              <tr key={entry.id} className="group">
                {!isViewer && (
                  <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                    <input type="checkbox"
                      checked={selected.has(entry.id)}
                      onChange={e => setSelected(s => { const n = new Set(s); e.target.checked ? n.add(entry.id) : n.delete(entry.id); return n; })}
                      className="rounded" />
                  </td>
                )}
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] whitespace-nowrap text-sm">
                  {isViewer
                    ? entry.date
                    : <InlineEdit value={entry.date} type="date" onChange={v => handleInlineUpdate(entry.id, 'date', v)} />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">
                  {entry.client_name || <span className="text-notion-secondary dark:text-[#888886]">—</span>}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">
                  {isViewer
                    ? (entry.project || <span className="text-notion-secondary dark:text-[#888886]">—</span>)
                    : <InlineEdit value={entry.project} onChange={v => handleInlineUpdate(entry.id, 'project', v)} placeholder="—" />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm max-w-[180px]">
                  {isViewer
                    ? (entry.task || <span className="text-notion-secondary dark:text-[#888886]">—</span>)
                    : <InlineEdit value={entry.task} onChange={v => handleInlineUpdate(entry.id, 'task', v)} placeholder="—" />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-xs text-notion-secondary dark:text-[#888886] whitespace-nowrap">
                  {entry.start_time || '—'} {entry.end_time ? `→ ${entry.end_time}` : ''}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm font-medium">
                  {formatHours(entry.hours)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm font-medium">
                  {formatCurrency(entry.amount)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  {isViewer
                    ? <span className="text-xs">{entry.status}</span>
                    : <InlineEdit
                        value={entry.status}
                        onChange={v => handleInlineUpdate(entry.id, 'status', v)}
                        options={STATUS_OPTIONS.map(s => ({ value: s, label: s }))}
                        className="text-xs"
                      />}
                </td>
                {!isViewer && (
                  <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                    <div className="row-actions flex gap-1">
                      <button onClick={() => { setEditing(entry); setShowModal(true); }}
                        className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Edit">✏</button>
                      <button onClick={() => handleDelete(entry.id)}
                        className="p-1 text-xs text-notion-secondary hover:text-red-500" title="Delete">✕</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {!loading && entries.length > 0 && (
            <tfoot>
              <tr className="bg-notion-sidebar dark:bg-[#252525]">
                <td colSpan={isViewer ? 5 : 6} className="py-2 px-3 text-xs font-medium text-notion-secondary dark:text-[#888886] text-right border-t border-notion-border dark:border-[#2f2f2f]">Totals</td>
                <td className="py-2 px-3 text-sm font-semibold border-t border-notion-border dark:border-[#2f2f2f]">{formatHours(totals.total_hours)}</td>
                <td className="py-2 px-3 text-sm font-semibold border-t border-notion-border dark:border-[#2f2f2f]">{formatCurrency(totals.total_amount)}</td>
                <td colSpan={isViewer ? 1 : 2} className="border-t border-notion-border dark:border-[#2f2f2f]"></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <Modal open={showModal} onClose={() => { setShowModal(false); setEditing(null); }} title={editing?.id ? 'Edit Time Entry' : 'New Time Entry'} size="lg">
        <EntryForm
          initial={editing || {}}
          clients={clients}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditing(null); }}
        />
      </Modal>
    </div>
  );
}
