import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { clients as clientsApi, projects as projectsApi, tasks as tasksApi, assignments as assignmentsApi, team as teamApi } from '../utils/api.js';
import { formatCurrency, formatHours, formatDate, statusColor, contractTypeColor } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer, VIEWPORT } from '../utils/motion.js';
import { Pencil, X, Plus, ChevronDown, ChevronRight, UserPlus, UserMinus } from 'lucide-react';

const BILLING_METHODS = ['Hourly', 'Fixed', 'Non-billable'];

function BudgetBar({ usage }) {
  if (!usage) return null;
  const cls = usage.over ? 'bg-red-500' : usage.at_risk ? 'bg-amber-400' : 'bg-emerald-500';
  return (
    <div className="mt-1">
      <div className="flex items-center justify-between text-xs text-notion-secondary mb-0.5">
        <span>{usage.pct}%</span>
        <span className={usage.over ? 'text-red-500 font-medium' : usage.at_risk ? 'text-amber-500' : ''}>{usage.over ? 'Over budget' : usage.at_risk ? 'At risk' : ''}</span>
      </div>
      <div className="h-1.5 bg-notion-border rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${cls} transition-all`} style={{ width: `${Math.min(usage.pct, 100)}%` }} />
      </div>
    </div>
  );
}

function ProjectForm({ initial = {}, clientId, onSave, onClose }) {
  const [form, setForm] = useState({
    name: '', billing_method: 'Hourly', budget_type: '', budget_amount: '', budget_threshold: 80, color: '',
    ...initial,
    rate: initial.rate !== undefined ? (initial.rate / 100 || '') : '',
    retainer_amount: initial.retainer_amount !== undefined && initial.retainer_amount !== null ? (initial.retainer_amount / 100) : '',
  });
  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded-xl bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent transition-colors shadow-sm';
  return (
    <form onSubmit={e => {
      e.preventDefault();
      onSave({
        ...form,
        client_id: clientId,
        rate: form.rate ? Math.round(parseFloat(form.rate) * 100) : null,
        budget_amount: form.budget_amount ? parseFloat(form.budget_amount) : null,
        budget_type: form.budget_type || null,
        retainer_amount: form.retainer_amount ? Math.round(parseFloat(form.retainer_amount) * 100) : null,
      });
    }} className="space-y-3">
      <div>
        <label className="block text-xs text-notion-secondary mb-1">Project name *</label>
        <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required className={inputCls} placeholder="Website redesign" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Billing method</label>
          <select value={form.billing_method} onChange={e => setForm(f => ({ ...f, billing_method: e.target.value }))} className={inputCls}>
            {BILLING_METHODS.map(m => <option key={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Rate ($/hr override)</label>
          <input type="number" step="0.01" min="0" value={form.rate} onChange={e => setForm(f => ({ ...f, rate: e.target.value }))} className={inputCls} placeholder="Client default" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Budget type</label>
          <select value={form.budget_type || ''} onChange={e => setForm(f => ({ ...f, budget_type: e.target.value }))} className={inputCls}>
            <option value="">No budget</option>
            <option value="hours">Hours</option>
            <option value="amount">Amount ($)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Budget amount</label>
          <input type="number" step="0.01" min="0" value={form.budget_amount} onChange={e => setForm(f => ({ ...f, budget_amount: e.target.value }))} disabled={!form.budget_type} className={inputCls} placeholder="—" />
        </div>
      </div>
      {form.budget_type && (
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Alert threshold ({form.budget_threshold}%)</label>
          <input type="range" min="50" max="100" value={form.budget_threshold} onChange={e => setForm(f => ({ ...f, budget_threshold: Number(e.target.value) }))} className="w-full" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Retainer amount ($)</label>
          <input type="number" step="0.01" min="0" value={form.retainer_amount} onChange={e => setForm(f => ({ ...f, retainer_amount: e.target.value }))} className={inputCls} placeholder="—" />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Color</label>
          <div className="flex items-center gap-2">
            <input type="color" value={form.color || '#6366f1'} onChange={e => setForm(f => ({ ...f, color: e.target.value }))} className="h-8 w-12 rounded cursor-pointer border border-notion-border p-0.5 bg-notion-bg" />
            <input type="text" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))} className={`${inputCls} flex-1`} placeholder="#6366f1" />
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
        <button type="submit" className="btn-primary">Save</button>
      </div>
    </form>
  );
}

function TasksPanel({ projectId, accountId }) {
  const [tasks, setTasks] = useState([]);
  const [adding, setAdding] = useState(false);
  const [newTask, setNewTask] = useState({ name: '', rate: '', billable: 1 });
  const toast = useToast();
  const inputCls = 'px-2 py-1 text-xs border border-notion-border rounded bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent';

  useEffect(() => {
    tasksApi.list(projectId).then(setTasks).catch(() => setTasks([]));
  }, [projectId]);

  async function handleAdd(e) {
    e.preventDefault();
    try {
      const t = await tasksApi.create({ project_id: Number(projectId), name: newTask.name, rate: newTask.rate ? parseFloat(newTask.rate) : null, billable: newTask.billable });
      setTasks(prev => [...prev, t]);
      setNewTask({ name: '', rate: '', billable: 1 });
      setAdding(false);
    } catch (err) { toast(err.error || 'Failed to add task', 'error'); }
  }

  async function handleDelete(id) {
    await tasksApi.delete(id);
    setTasks(prev => prev.filter(t => t.id !== id));
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-notion-secondary uppercase tracking-wider">Tasks</span>
        <button onClick={() => setAdding(a => !a)} className="text-xs text-notion-accent hover:underline flex items-center gap-1"><Plus size={11} /> Add</button>
      </div>
      {adding && (
        <form onSubmit={handleAdd} className="flex items-center gap-2 mb-2">
          <input placeholder="Task name" required value={newTask.name} onChange={e => setNewTask(f => ({ ...f, name: e.target.value }))} className={`${inputCls} flex-1`} />
          <input type="number" step="0.01" placeholder="$/hr" value={newTask.rate} onChange={e => setNewTask(f => ({ ...f, rate: e.target.value }))} className={`${inputCls} w-16`} />
          <button type="submit" className="px-2 py-1 text-xs bg-notion-accent text-white rounded hover:opacity-90">Add</button>
          <button type="button" onClick={() => setAdding(false)} className="text-xs text-notion-secondary hover:text-red-500"><X size={12} /></button>
        </form>
      )}
      <div className="space-y-1">
        {tasks.length === 0 && !adding && <p className="text-xs text-notion-secondary">No tasks. Add one above.</p>}
        {tasks.map(t => (
          <div key={t.id} className="flex items-center justify-between text-xs">
            <span className="text-notion-text">{t.name}</span>
            <div className="flex items-center gap-2">
              {t.rate != null && <span className="text-notion-secondary font-mono">${(t.rate / 100).toFixed(2)}/hr</span>}
              <button onClick={() => handleDelete(t.id)} className="text-notion-secondary hover:text-red-500"><X size={11} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AssignmentsPanel({ projectId, teamMembers }) {
  const [assigned, setAssigned] = useState([]);
  const toast = useToast();

  useEffect(() => {
    assignmentsApi.list(projectId).then(setAssigned).catch(() => setAssigned([]));
  }, [projectId]);

  const assignedIds = new Set(assigned.map(a => a.user_id));
  const unassigned = teamMembers.filter(m => m.role !== 'admin' && !assignedIds.has(m.id));

  async function handleAssign(userId) {
    try {
      const row = await assignmentsApi.create({ project_id: Number(projectId), user_id: userId });
      setAssigned(prev => [...prev, row]);
    } catch (err) { toast(err.error || 'Failed', 'error'); }
  }

  async function handleRemove(assignmentId) {
    await assignmentsApi.delete(assignmentId);
    setAssigned(prev => prev.filter(a => a.id !== assignmentId));
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-notion-secondary uppercase tracking-wider">Assigned members</span>
      </div>
      <div className="space-y-1">
        {assigned.map(a => (
          <div key={a.id} className="flex items-center justify-between text-xs">
            <span className="text-notion-text">{a.user_name}</span>
            <button onClick={() => handleRemove(a.id)} title="Remove" className="text-notion-secondary hover:text-red-500"><UserMinus size={12} /></button>
          </div>
        ))}
        {assigned.length === 0 && <p className="text-xs text-notion-secondary">No members assigned (all can see).</p>}
      </div>
      {unassigned.length > 0 && (
        <select onChange={e => { if (e.target.value) handleAssign(Number(e.target.value)); e.target.value = ''; }} className="mt-2 w-full px-2 py-1 text-xs border border-notion-border rounded bg-notion-bg text-notion-text focus:outline-none">
          <option value="">+ Assign member…</option>
          {unassigned.map(m => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
        </select>
      )}
    </div>
  );
}

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [projectModal, setProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [expandedProject, setExpandedProject] = useState(null);
  const [teamMembers, setTeamMembers] = useState([]);
  const [editingColor, setEditingColor] = useState(false);
  const [clientColor, setClientColor] = useState('');
  const toast = useToast();

  async function load() {
    clientsApi.get(id).then(d => { setData(d); setClientColor(d.color || ''); }).catch(() => navigate('/clients')).finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    teamApi.list().then(setTeamMembers).catch(() => setTeamMembers([]));
  }, []);

  async function handleClientColorSave() {
    try {
      await clientsApi.update(id, { color: clientColor });
      setData(d => ({ ...d, color: clientColor }));
      setEditingColor(false);
      toast('Color updated');
    } catch { toast('Failed to update color', 'error'); }
  }

  async function handleProjectSave(formData) {
    try {
      if (editingProject) {
        await projectsApi.update(editingProject.id, formData);
        toast('Project updated');
      } else {
        await projectsApi.create(formData);
        toast('Project added');
      }
      setProjectModal(false);
      setEditingProject(null);
      load();
    } catch (err) { toast(err.error || 'Error', 'error'); }
  }

  async function handleProjectDelete(pid) {
    if (!confirm('Delete this project? Time entries linked to it will be unlinked.')) return;
    await projectsApi.delete(pid);
    toast('Project deleted');
    load();
  }

  if (loading) return <div className="text-notion-secondary animate-pulse">Loading…</div>;
  if (!data) return null;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Clients', to: '/clients' }, { label: data.name }]} />
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3">
            {data.color && <span className="w-4 h-4 rounded-full flex-shrink-0 border border-notion-border" style={{ backgroundColor: data.color }} />}
            <h1 className="page-title">{data.name}</h1>
            <button onClick={() => setEditingColor(v => !v)} className="p-1 text-notion-secondary hover:text-notion-text" title="Edit color"><Pencil size={13} /></button>
          </div>
          {editingColor && (
            <div className="flex items-center gap-2 mt-2">
              <input type="color" value={clientColor || '#6366f1'} onChange={e => setClientColor(e.target.value)} className="h-7 w-10 rounded border border-notion-border p-0.5 cursor-pointer" />
              <input type="text" value={clientColor} onChange={e => setClientColor(e.target.value)} className="px-2 py-1 text-xs border border-notion-border rounded bg-notion-bg text-notion-text w-24 focus:outline-none" placeholder="#6366f1" />
              <button onClick={handleClientColorSave} className="px-2 py-1 text-xs bg-notion-accent text-white rounded hover:opacity-90">Save</button>
              <button onClick={() => setEditingColor(false)} className="text-xs text-notion-secondary hover:text-red-500"><X size={12} /></button>
            </div>
          )}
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
      <motion.div className="grid grid-cols-3 gap-3 mb-8" initial="hidden" animate="visible" variants={staggerContainer}>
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

      {/* Projects */}
      <section className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-notion-text">Projects</h2>
          <button onClick={() => { setEditingProject(null); setProjectModal(true); }} className="btn-ghost text-xs"><Plus size={12} className="inline mr-1" />Add project</button>
        </div>
        {(data.projects || []).length === 0 ? (
          <p className="text-sm text-notion-secondary">No projects yet.</p>
        ) : (
          <div className="space-y-3">
            {(data.projects || []).map(p => {
              const usage = p.budget_type && p.budget_amount ? (() => {
                const used = p.budget_type === 'hours' ? (p.used_hours || 0) : (p.used_amount || 0) / 100;
                const pct = p.budget_amount > 0 ? Math.round((used / p.budget_amount) * 100) : 0;
                return { used, pct, at_risk: pct >= (p.budget_threshold || 80), over: pct >= 100 };
              })() : null;
              const isExpanded = expandedProject === p.id;
              return (
                <div key={p.id} className="notion-card text-sm border border-notion-border rounded-xl p-4">
                  <div className="flex items-center gap-3 group">
                    {p.color && <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />}
                    <button onClick={() => setExpandedProject(isExpanded ? null : p.id)} className="flex-1 flex items-center gap-2 text-left">
                      <span className="font-medium text-notion-text">{p.name}</span>
                      <span className="text-xs text-notion-secondary">{p.billing_method}</span>
                      {isExpanded ? <ChevronDown size={13} className="ml-auto text-notion-secondary" /> : <ChevronRight size={13} className="ml-auto text-notion-secondary" />}
                    </button>
                    <div className="hidden group-hover:flex gap-1 flex-shrink-0">
                      <button onClick={() => { setEditingProject(p); setProjectModal(true); }} className="p-1 text-notion-secondary hover:text-notion-accent"><Pencil size={12} /></button>
                      <button onClick={() => handleProjectDelete(p.id)} className="p-1 text-notion-secondary hover:text-red-500"><X size={12} /></button>
                    </div>
                  </div>
                  {usage && (
                    <div className="mt-2">
                      <p className="text-xs text-notion-secondary">
                        {p.budget_type === 'hours' ? `${(usage.used || 0).toFixed(1)} / ${p.budget_amount} hrs` : `${formatCurrency(p.used_amount || 0)} / ${formatCurrency(p.budget_amount * 100)}`}
                      </p>
                      <BudgetBar usage={usage} />
                    </div>
                  )}
                  {!usage && <p className="text-xs text-notion-secondary mt-1">{formatHours(p.used_hours)} logged</p>}
                  {p.retainer_amount != null && (
                    <p className="text-xs text-notion-secondary mt-1">Retainer: {formatCurrency(p.retainer_amount)} · Balance: {formatCurrency(p.retainer_amount - (p.used_amount || 0))}</p>
                  )}
                  {isExpanded && (
                    <div className="mt-3 border-t border-notion-border pt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <TasksPanel projectId={p.id} />
                      <AssignmentsPanel projectId={p.id} teamMembers={teamMembers} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Time entries */}
      <section className="mb-8">
        <h2 className="font-semibold text-notion-text mb-3">Time Entries</h2>
        <div className="border border-notion-border rounded-lg overflow-x-auto">
          <table className="notion-table">
            <thead>
              <tr><th>Date</th><th>Project</th><th>Task</th><th>Hours</th><th>Amount</th><th>Status</th></tr>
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
              <tr><th>Invoice #</th><th>Date sent</th><th>Due date</th><th>Total</th><th>Balance</th><th>Status</th></tr>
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
        <motion.div className="grid grid-cols-1 sm:grid-cols-3 gap-2" initial="hidden" whileInView="visible" viewport={VIEWPORT} variants={staggerContainer}>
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

      <Modal open={projectModal} onClose={() => { setProjectModal(false); setEditingProject(null); }} title={editingProject ? 'Edit Project' : 'New Project'}>
        <ProjectForm initial={editingProject || {}} clientId={id} onSave={handleProjectSave} onClose={() => { setProjectModal(false); setEditingProject(null); }} />
      </Modal>
    </div>
  );
}
