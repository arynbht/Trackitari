import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { timeEntries, clients as clientsApi, projects as projectsApi, tasks as tasksApi } from '../utils/api.js';
import { formatCurrency, formatHours, formatDate, statusColor, todayISO, calcHours } from '../utils/formatters.js';
import InlineEdit from '../components/ui/InlineEdit.jsx';
import Modal from '../components/ui/Modal.jsx';
import SlashMenu from '../components/ui/SlashMenu.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fadeUp } from '../utils/motion.js';
import { Plus, Check, Download, Printer, Play, Pencil, X } from 'lucide-react';

const STATUS_OPTIONS = ['Uninvoiced', 'Invoiced', 'Paid'];
const SORT_KEYS = ['date', 'client_name', 'project', 'hours', 'amount', 'status'];
const CHART_PERIODS = ['week', 'month', 'year', 'all'];

function EntryForm({ initial = {}, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    date: todayISO(), client_id: '', project_id: '', project: '', task: '',
    start_time: '', end_time: '', hours: '', status: 'Uninvoiced', notes: '',
    ...initial,
    rate: initial.rate !== undefined ? (initial.rate / 100) : '',
    task_id: initial.task_id || '',
  });
  const [clientProjects, setClientProjects] = useState([]);
  const [projectTasks, setProjectTasks] = useState([]);

  useEffect(() => {
    if (form.client_id) {
      projectsApi.list({ client_id: form.client_id }).then(setClientProjects).catch(() => setClientProjects([]));
    } else {
      setClientProjects([]);
    }
  }, [form.client_id]);

  useEffect(() => {
    if (form.project_id) {
      tasksApi.list(form.project_id).then(setProjectTasks).catch(() => setProjectTasks([]));
    } else {
      setProjectTasks([]);
      setForm(f => ({ ...f, task_id: '' }));
    }
  }, [form.project_id]);

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  function handleClientChange(v) {
    setForm(f => ({ ...f, client_id: v, project_id: '', project: '', task_id: '' }));
  }

  function handleProjectChange(pid) {
    const p = clientProjects.find(x => String(x.id) === String(pid));
    setForm(f => ({ ...f, project_id: pid, project: p?.name || '', task_id: '' }));
  }

  function handleTaskChange(tid) {
    const t = projectTasks.find(x => String(x.id) === String(tid));
    setForm(f => ({ ...f, task_id: tid, task: t?.name || f.task }));
  }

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
    onSave({ ...form, hours, rate, client_id: form.client_id || null, project_id: form.project_id || null, task_id: form.task_id || null });
  }

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded bg-surface text-ink focus:outline-none focus:border-accent transition-colors';

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Date *</label>
          <input type="date" value={form.date} onChange={e => set('date', e.target.value)} required className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Client</label>
          <select value={form.client_id} onChange={e => handleClientChange(e.target.value)} className={inputCls}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Project</label>
          {clientProjects.length > 0 ? (
            <select value={form.project_id} onChange={e => handleProjectChange(e.target.value)} className={inputCls}>
              <option value="">No project</option>
              {clientProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          ) : (
            <input value={form.project} onChange={e => set('project', e.target.value)} className={inputCls} placeholder={form.client_id ? 'No projects yet' : 'Project name'} />
          )}
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Task</label>
          {projectTasks.length > 0 ? (
            <select value={form.task_id} onChange={e => handleTaskChange(e.target.value)} className={inputCls}>
              <option value="">No task</option>
              {projectTasks.map(t => <option key={t.id} value={t.id}>{t.name}{t.rate != null ? ` ($${(t.rate/100).toFixed(0)}/hr)` : ''}</option>)}
            </select>
          ) : (
            <input value={form.task} onChange={e => set('task', e.target.value)} className={inputCls} placeholder="Task description" />
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Start</label>
          <input type="time" value={form.start_time} onChange={e => handleTimeChange('start_time', e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">End</label>
          <input type="time" value={form.end_time} onChange={e => handleTimeChange('end_time', e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Hours</label>
          <input type="number" step="0.25" min="0" value={form.hours} onChange={e => set('hours', e.target.value)} className={inputCls} placeholder="0.00" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Rate ($/hr)</label>
          <input type="number" step="0.01" min="0" value={form.rate} onChange={e => set('rate', e.target.value)} className={inputCls} placeholder="0.00" />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Status</label>
          <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
            {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary mb-1">Notes</label>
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
      <div className="h-28 flex items-center justify-center text-sm text-notion-secondary">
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
            className="flex-1 text-center truncate text-notion-secondary"
            style={{ fontSize: '9px' }}
          >
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}

function WeeklyMatrixView({ clients, entries, onSaveBatch, onReload }) {
  const [currentMonday, setCurrentMonday] = useState(() => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
  });

  const [matrixRows, setMatrixRows] = useState([]);
  const [selectedClient, setSelectedClient] = useState('');
  const [projectsList, setProjectsList] = useState([]);
  const [selectedProject, setSelectedProject] = useState('');

  // 7 days of current week
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(currentMonday);
    d.setDate(currentMonday.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const name = d.toLocaleDateString('en-US', { weekday: 'short' });
    const num = d.getDate();
    return { date: d, iso, name, num };
  });

  useEffect(() => {
    if (selectedClient) {
      projectsApi.list({ client_id: selectedClient }).then(setProjectsList).catch(() => setProjectsList([]));
    } else setProjectsList([]);
  }, [selectedClient]);

  // Load week entries into matrix rows
  useEffect(() => {
    const weekIsos = new Set(weekDays.map(w => w.iso));
    const weekEntries = entries.filter(e => weekIsos.has(e.date));

    const grouped = {};
    weekEntries.forEach(e => {
      const key = `${e.client_id || 'none'}-${e.project_id || e.project || 'General'}`;
      if (!grouped[key]) {
        grouped[key] = {
          client_id: e.client_id,
          client_name: e.client_name || 'No Client',
          project_id: e.project_id,
          project: e.project || 'General',
          days: {},
        };
      }
      grouped[key].days[e.date] = (grouped[key].days[e.date] || 0) + (e.hours || 0);
    });

    setMatrixRows(Object.values(grouped));
  }, [currentMonday, entries]);

  function handleCellChange(rowIndex, iso, value) {
    const val = parseFloat(value) || 0;
    setMatrixRows(prev => {
      const copy = [...prev];
      copy[rowIndex] = {
        ...copy[rowIndex],
        days: { ...copy[rowIndex].days, [iso]: val },
      };
      return copy;
    });
  }

  function handleAddRow() {
    if (!selectedClient) return;
    const client = clients.find(c => String(c.id) === String(selectedClient));
    const projectObj = projectsList.find(p => String(p.id) === String(selectedProject));
    const newRow = {
      client_id: selectedClient,
      client_name: client?.name || 'Client',
      project_id: selectedProject || null,
      project: projectObj?.name || 'General',
      days: {},
    };
    setMatrixRows(prev => [...prev, newRow]);
    setSelectedClient('');
    setSelectedProject('');
  }

  function prevWeek() {
    const d = new Date(currentMonday);
    d.setDate(d.getDate() - 7);
    setCurrentMonday(d);
  }

  function nextWeek() {
    const d = new Date(currentMonday);
    d.setDate(d.getDate() + 7);
    setCurrentMonday(d);
  }

  function thisWeek() {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    setCurrentMonday(new Date(d.setDate(diff)));
  }

  async function handleSaveMatrix() {
    try {
      const promises = [];
      matrixRows.forEach(row => {
        Object.entries(row.days).forEach(([dateIso, hours]) => {
          if (hours > 0) {
            promises.push(timeEntries.create({
              date: dateIso,
              client_id: row.client_id ? Number(row.client_id) : null,
              project_id: row.project_id ? Number(row.project_id) : null,
              project: row.project,
              hours,
              task: 'General',
              status: 'Uninvoiced',
            }));
          }
        });
      });
      await Promise.all(promises);
      onSaveBatch();
    } catch {
      alert('Failed to save weekly matrix');
    }
  }

  const startDateStr = weekDays[0].date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endDateStr = weekDays[6].date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-notion-sidebar border border-notion-border rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <button onClick={prevWeek} className="btn-ghost text-xs px-3 py-1.5">← Prev Week</button>
          <button onClick={thisWeek} className="btn-ghost text-xs px-3 py-1.5 font-bold">Today</button>
          <button onClick={nextWeek} className="btn-ghost text-xs px-3 py-1.5">Next Week →</button>
        </div>
        <div className="text-center">
          <p className="font-serif font-bold text-notion-text text-base">
            Week of {startDateStr} – {endDateStr}
          </p>
        </div>
        <button onClick={handleSaveMatrix} className="btn-primary text-xs py-2 px-4 shadow-sm">
          Save Weekly Timesheet
        </button>
      </div>

      <div className="bg-notion-sidebar border border-notion-border rounded-2xl overflow-hidden shadow-sm overflow-x-auto">
        <table className="w-full text-sm border-collapse min-w-[700px]">
          <thead>
            <tr className="bg-notion-bg/60 border-b border-notion-border text-left">
              <th className="px-4 py-3 text-xs font-bold text-notion-secondary uppercase tracking-wider w-56">Client & Project</th>
              {weekDays.map((w, idx) => (
                <th key={w.iso} className={`px-2 py-3 text-center text-xs font-bold uppercase tracking-wider ${idx >= 5 ? 'text-orange-600 dark:text-orange-400 bg-orange-500/5' : 'text-notion-secondary'}`}>
                  {w.name} <span className="block font-mono text-[11px] font-normal">{w.num}</span>
                </th>
              ))}
              <th className="px-4 py-3 text-right text-xs font-bold text-notion-secondary uppercase tracking-wider w-24">Total</th>
            </tr>
          </thead>
          <tbody>
            {matrixRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-notion-secondary text-xs">
                  No project rows for this week. Select a client below to add a row.
                </td>
              </tr>
            ) : (
              matrixRows.map((row, rIdx) => {
                const rowTotal = weekDays.reduce((sum, w) => sum + (row.days[w.iso] || 0), 0);
                return (
                  <tr key={rIdx} className="border-b last:border-0 border-notion-border hover:bg-notion-hover/50 transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-bold text-notion-text text-xs truncate">{row.client_name}</p>
                      <p className="text-[11px] text-notion-secondary truncate">{row.project}</p>
                    </td>
                    {weekDays.map((w) => (
                      <td key={w.iso} className="px-1.5 py-2 text-center">
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          max="24"
                          placeholder="0"
                          value={row.days[w.iso] || ''}
                          onChange={e => handleCellChange(rIdx, w.iso, e.target.value)}
                          className="w-14 text-center px-1 py-1 text-xs font-mono border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-orange-500"
                        />
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right font-mono font-bold text-notion-text text-xs">
                      {rowTotal.toFixed(2)}h
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        <div className="p-3 bg-notion-bg/40 border-t border-notion-border flex items-center gap-2 flex-wrap">
          <select value={selectedClient} onChange={e => setSelectedClient(e.target.value)} className="text-xs px-3 py-1.5 border border-notion-border rounded-xl bg-notion-bg text-notion-text">
            <option value="">Select client to add row…</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {projectsList.length > 0 && (
            <select value={selectedProject} onChange={e => setSelectedProject(e.target.value)} className="text-xs px-3 py-1.5 border border-notion-border rounded-xl bg-notion-bg text-notion-text">
              <option value="">All Projects</option>
              {projectsList.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <button onClick={handleAddRow} disabled={!selectedClient} className="btn-ghost text-xs py-1.5 px-3 disabled:opacity-40">
            + Add Row
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TimeLog() {
  const [entries, setEntries] = useState([]);
  const [clients, setClients] = useState([]);
  const [totals, setTotals] = useState({ total_hours: 0, total_amount: 0 });
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewMode, setViewMode] = useState('table');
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

  const [timerActive, setTimerActive] = useState(false);
  const [timerStart, setTimerStart] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const toast = useToast();
  const { auth } = useAuth();
  const isViewer = auth?.role === 'viewer';
  const isAdmin = auth?.role === 'admin';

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
    if (timerActive && !confirm('A timer is currently running. Submit entries anyway?')) return;
    await timeEntries.bulkStatus([...selected], status);
    setSelected(new Set());
    load();
    toast(`Marked ${selected.size} entries as ${status}`);
  }

  async function handleBulkApprove() {
    if (selected.size === 0) return;
    if (timerActive && !confirm('A timer is currently running. Approve entries anyway?')) return;
    await timeEntries.bulkApprove([...selected], 'approved');
    setSelected(new Set());
    load();
    toast(`Approved ${selected.size} entries`);
  }

  function toggleSort(key) {
    setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });
  }

  function SortTh({ k, label }) {
    return (
      <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary uppercase tracking-wider border-b border-notion-border bg-notion-sidebar cursor-pointer select-none hover:text-notion-text"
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
    { icon: <Plus size={14} />, label: 'New time entry', action: () => { setEditing(null); setShowModal(true); } },
    { icon: <Check size={14} />, label: 'Mark selected as Invoiced', action: () => handleBulkStatus('Invoiced') },
    { icon: <Download size={14} />, label: 'Export CSV', action: () => timeEntries.exportCSV() },
    { icon: <Printer size={14} />, label: 'Export PDF', action: handleExportPDF },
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

  const sorted = [...periodEntries].sort((a, b) => {
    const mult = sort.dir === 'asc' ? 1 : -1;
    const av = a[sort.key] ?? ''; const bv = b[sort.key] ?? '';
    return av < bv ? -mult : av > bv ? mult : 0;
  });

  return (
    <div>
      <Breadcrumb items={[{ label: 'Time Log' }]} />
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2">
        <div className="flex items-center gap-3">
          <h1 className="page-title">Time Log</h1>
          <div className="flex bg-surface2 p-0.5 border border-border rounded">
            <button
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                viewMode === 'table' ? 'bg-surface text-ink shadow-card border border-border' : 'text-muted hover:text-ink'
              }`}
            >
              List view
            </button>
            <button
              onClick={() => setViewMode('matrix')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                viewMode === 'matrix' ? 'bg-surface text-ink shadow-card border border-border' : 'text-muted hover:text-ink'
              }`}
            >
              Weekly timesheet
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => timeEntries.exportCSV()} className="btn-ghost text-xs"><Download size={14} /> CSV</button>
          <button onClick={handleExportPDF} className="btn-ghost text-xs" title={selected.size > 0 ? `Export ${selected.size} selected as PDF` : 'Export all as PDF'}>
            <Printer size={14} /> PDF{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
          {!isViewer && selected.size > 0 && (
            <button onClick={() => handleBulkStatus('Invoiced')} className="btn-ghost text-xs">
              Mark {selected.size} as Invoiced
            </button>
          )}
          {isAdmin && selected.size > 0 && (
            <button onClick={handleBulkApprove} className="btn-ghost text-xs text-emerald-600 dark:text-emerald-400">
              Approve {selected.size}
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
            <button onClick={handleStartTimer} className="btn btn-primary">
              <Play size={14} /> Start Timer
            </button>
          ))}
          {!isViewer && (
            <>
              <div className="relative border-l border-notion-border pl-2 ml-1">
                <button onClick={() => setSlashMenu(s => !s)} className="btn-ghost text-xs" title="Commands">/</button>
                {slashMenu && (
                  <div className="absolute right-0 top-8 z-50">
                    <SlashMenu commands={slashCommands} onClose={() => setSlashMenu(false)} />
                  </div>
                )}
              </div>
              <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn-primary"><Plus size={14} /> New entry</button>
            </>
          )}
        </div>
      </div>

      {viewMode === 'matrix' ? (
        <WeeklyMatrixView
          clients={clients}
          entries={entries}
          onSaveBatch={() => { toast('Weekly timesheet saved!'); load(); }}
          onReload={load}
        />
      ) : (
        <>

      {/* Filters */}
      <div className="filter-bar mb-4">
        <select value={filters.client_id} onChange={e => setFilters(f => ({ ...f, client_id: e.target.value }))}
          className="input input-sm" style={{ width: 'auto', minWidth: '140px' }}>
          <option value="">All clients</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={filters.date_from} onChange={e => setFilters(f => ({ ...f, date_from: e.target.value }))}
          className="input input-sm" style={{ width: 'auto' }} />
        <input type="date" value={filters.date_to} onChange={e => setFilters(f => ({ ...f, date_to: e.target.value }))}
          className="input input-sm" style={{ width: 'auto' }} />
        <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
          className="input input-sm" style={{ width: 'auto' }}>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
        </select>
        {Object.values(filters).some(Boolean) && (
          <button onClick={() => setFilters({ client_id: '', date_from: '', date_to: '', status: '' })}
            className="btn btn-ghost btn-sm flex items-center gap-1"><X size={12} /> Clear</button>
        )}
      </div>

      {/* Chart */}
      <div className="mb-6 border border-border rounded-lg p-4 bg-surface">
        <div className="flex items-center justify-between mb-4">
          {/* Period selector */}
          <div className="flex gap-0.5 bg-surface2 border border-border rounded p-0.5">
            {CHART_PERIODS.map(p => (
              <button
                key={p}
                onClick={() => setChartPeriod(p)}
                className={`text-xs px-2.5 py-0.5 rounded transition-colors capitalize ${
                  chartPeriod === p
                    ? 'bg-surface text-ink font-medium border border-border'
                    : 'text-muted hover:text-ink'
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
              className="text-xs px-2 py-1 border border-notion-border rounded bg-notion-bg text-notion-text"
            >
              {availableMonths.map(m => (
                <option key={m} value={m}>{formatMonthLabel(m)}</option>
              ))}
            </select>
          )}
          {/* Metric toggle */}
          <div className="flex gap-1 p-0.5 bg-notion-sidebar rounded-lg border border-notion-border">
            {[['hours', 'Hours'], ['amount', 'Earnings']].map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setChartMetric(val)}
                className={`text-xs px-3 py-1 rounded-md transition-colors ${
                  chartMetric === val
                    ? 'bg-notion-bg text-notion-text shadow-sm font-medium'
                    : 'text-notion-secondary hover:text-notion-text'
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
            <div className="text-xs text-notion-secondary mb-0.5">Hours · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text tabular-nums">
              {formatHours(periodHours)}
            </div>
          </div>
          <div className="w-px bg-notion-border" />
          <div>
            <div className="text-xs text-notion-secondary mb-0.5">Entries · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text tabular-nums">
              {periodEntries.length}
            </div>
          </div>
          <div className="w-px bg-notion-border" />
          <div>
            <div className="text-xs text-notion-secondary mb-0.5">Earned · {periodLabel}</div>
            <div className="text-2xl font-semibold text-notion-text tabular-nums">
              {formatCurrency(periodAmount)}
            </div>
          </div>
        </div>

        {/* Bars */}
        {loading
          ? <div className="h-28 flex items-center justify-center text-sm text-notion-secondary">Loading…</div>
          : <BarChart data={chartBuckets} metric={chartMetric} />
        }
      </div>

      {/* Table */}
      <div className="border border-border rounded-lg overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              {!isViewer && (
                <th className="py-2 px-3 border-b border-notion-border bg-notion-sidebar w-8">
                  <input type="checkbox"
                    checked={selected.size === periodEntries.length && periodEntries.length > 0}
                    onChange={e => setSelected(e.target.checked ? new Set(periodEntries.map(x => x.id)) : new Set())}
                    className="rounded" />
                </th>
              )}
              <SortTh k="date" label="Date" />
              <SortTh k="client_name" label="Client" />
              <SortTh k="project" label="Project" />
              <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary uppercase tracking-wider border-b border-notion-border bg-notion-sidebar">Task</th>
              <th className="py-2 px-3 text-left text-xs font-medium text-notion-secondary uppercase tracking-wider border-b border-notion-border bg-notion-sidebar">Start / End</th>
              <SortTh k="hours" label="Hours" />
              <SortTh k="amount" label="Amount" />
              <SortTh k="status" label="Status" />
              {!isViewer && <th className="py-2 px-3 border-b border-notion-border bg-notion-sidebar w-16"></th>}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={isViewer ? 8 : 10} className="text-center py-8 text-notion-secondary">Loading…</td></tr>
            )}
            {!loading && sorted.length === 0 && (
              <tr><td colSpan={isViewer ? 8 : 10} className="text-center py-8 text-notion-secondary">No entries found.</td></tr>
            )}
            {sorted.map(entry => (
              <tr key={entry.id} className="group">
                {!isViewer && (
                  <td className="py-2 px-3 border-b border-notion-border">
                    <input type="checkbox"
                      checked={selected.has(entry.id)}
                      onChange={e => setSelected(s => { const n = new Set(s); e.target.checked ? n.add(entry.id) : n.delete(entry.id); return n; })}
                      className="rounded" />
                  </td>
                )}
                <td className="py-2 px-3 border-b border-notion-border whitespace-nowrap text-sm">
                  {isViewer
                    ? entry.date
                    : <InlineEdit value={entry.date} type="date" onChange={v => handleInlineUpdate(entry.id, 'date', v)} />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm">
                  {entry.client_name || <span className="text-notion-secondary">—</span>}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm">
                  {isViewer
                    ? (entry.project || <span className="text-notion-secondary">—</span>)
                    : <InlineEdit value={entry.project} onChange={v => handleInlineUpdate(entry.id, 'project', v)} placeholder="—" />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm max-w-[180px]">
                  {isViewer
                    ? (entry.task || <span className="text-notion-secondary">—</span>)
                    : <InlineEdit value={entry.task} onChange={v => handleInlineUpdate(entry.id, 'task', v)} placeholder="—" />}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-xs text-notion-secondary whitespace-nowrap">
                  {entry.start_time || '—'} {entry.end_time ? `→ ${entry.end_time}` : ''}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm font-medium">
                  {formatHours(entry.hours)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm font-medium">
                  {formatCurrency(entry.amount)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isViewer
                      ? <span className="text-xs">{entry.status}</span>
                      : <InlineEdit
                          value={entry.status}
                          onChange={v => handleInlineUpdate(entry.id, 'status', v)}
                          options={STATUS_OPTIONS.map(s => ({ value: s, label: s }))}
                          className="text-xs"
                        />}
                    {entry.approval_status === 'pending' && (
                      <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 whitespace-nowrap">
                        Pending
                      </span>
                    )}
                    {entry.approval_status === 'rejected' && (
                      <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 whitespace-nowrap" title={entry.rejection_reason || 'Rejected'}>
                        Rejected{entry.rejection_reason ? ` – ${entry.rejection_reason}` : ''}
                      </span>
                    )}
                  </div>
                </td>
                {!isViewer && (
                  <td className="py-2 px-3 border-b border-notion-border">
                    <div className="row-actions flex gap-1">
                      <button onClick={() => { setEditing(entry); setShowModal(true); }}
                        className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Edit"><Pencil size={14} /></button>
                      <button onClick={() => handleDelete(entry.id)}
                        className="p-1 text-xs text-notion-secondary hover:text-red-500" title="Delete"><X size={14} /></button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {!loading && periodEntries.length > 0 && (
            <tfoot>
              <tr className="bg-notion-sidebar">
                <td colSpan={isViewer ? 5 : 6} className="py-2 px-3 text-xs font-medium text-notion-secondary text-right border-t border-notion-border">Totals · {periodLabel}</td>
                <td className="py-2 px-3 text-sm font-semibold border-t border-notion-border">{formatHours(periodHours)}</td>
                <td className="py-2 px-3 text-sm font-semibold border-t border-notion-border">{formatCurrency(periodAmount)}</td>
                <td colSpan={isViewer ? 1 : 2} className="border-t border-notion-border"></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      </>
      )}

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
