import { useState, useEffect, useRef } from 'react';
import { Plus, Pencil, X, Paperclip, ExternalLink } from 'lucide-react';
import { expenses as expensesApi, clients as clientsApi, projects as projectsApi } from '../utils/api.js';
import { formatCurrency, formatDate, todayISO } from '../utils/formatters.js';
import Modal from '../components/ui/Modal.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Input, Label, Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';

const CATEGORIES = ['Travel', 'Meals', 'Software', 'Hardware', 'Office', 'Marketing', 'Utilities', 'Mileage', 'Other'];

function ExpenseForm({ initial = {}, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    client_id: '', project_id: '', category: 'Other', date: todayISO(),
    billable: 0, notes: '', ...initial,
    amount:            initial.amount            !== undefined ? (initial.amount / 100).toFixed(2) : '',
    mileage_distance:  initial.mileage_distance  || '',
    mileage_rate:      initial.mileage_rate !== undefined && initial.mileage_rate !== null
      ? (initial.mileage_rate / 100).toFixed(2) : '0.67',
  });
  const [clientProjects, setClientProjects] = useState([]);
  const [receipt, setReceipt]               = useState(null);
  const fileRef = useRef(null);

  const isMileage = form.category === 'Mileage';
  const computedMileageAmount = isMileage && form.mileage_distance && form.mileage_rate
    ? (parseFloat(form.mileage_distance) * parseFloat(form.mileage_rate)).toFixed(2)
    : null;

  useEffect(() => {
    if (form.client_id) {
      projectsApi.list({ client_id: form.client_id }).then(setClientProjects).catch(() => setClientProjects([]));
    } else {
      setClientProjects([]);
    }
  }, [form.client_id]);

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  function handleClientChange(v) { setForm(f => ({ ...f, client_id: v, project_id: '' })); }

  function handleSubmit(e) {
    e.preventDefault();
    const fd = new FormData();
    fd.append('client_id',  form.client_id  || '');
    fd.append('project_id', form.project_id || '');
    fd.append('category',   form.category);
    if (isMileage) {
      fd.append('mileage_distance', parseFloat(form.mileage_distance) || 0);
      fd.append('mileage_rate',     Math.round(parseFloat(form.mileage_rate || 0) * 100));
      fd.append('amount',           Math.round(parseFloat(computedMileageAmount || 0) * 100));
    } else {
      fd.append('amount', Math.round(parseFloat(form.amount || 0) * 100));
    }
    fd.append('date',     form.date);
    fd.append('billable', form.billable ? 1 : 0);
    fd.append('notes',    form.notes || '');
    if (receipt) fd.append('receipt', receipt);
    onSave(fd);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Date *</Label>
          <Input type="date" value={form.date} onChange={e => set('date', e.target.value)} required />
        </div>
        {!isMileage && (
          <div>
            <Label>Amount ($) *</Label>
            <Input type="number" step="0.01" min="0" value={form.amount} onChange={e => set('amount', e.target.value)} required placeholder="0.00" />
          </div>
        )}
      </div>
      {isMileage && (
        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label>Miles *</Label>
            <Input type="number" step="0.1" min="0" value={form.mileage_distance} onChange={e => set('mileage_distance', e.target.value)} required placeholder="0.0" />
          </div>
          <div>
            <Label>Rate ($/mi)</Label>
            <Input type="number" step="0.001" min="0" value={form.mileage_rate} onChange={e => set('mileage_rate', e.target.value)} placeholder="0.67" />
          </div>
          <div>
            <Label>Total</Label>
            <div className="input bg-surface2 text-ink font-mono">${computedMileageAmount ?? '—'}</div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Client</Label>
          <Select value={form.client_id} onChange={e => handleClientChange(e.target.value)}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        <div>
          <Label>Project</Label>
          <Select value={form.project_id} onChange={e => set('project_id', e.target.value)} disabled={clientProjects.length === 0}>
            <option value="">No project</option>
            {clientProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Category</Label>
          <Select value={form.category} onChange={e => set('category', e.target.value)}>
            {CATEGORIES.map(c => <option key={c}>{c}</option>)}
          </Select>
        </div>
        <div className="flex items-end pb-1.5">
          <label className="flex items-center gap-2 cursor-pointer text-sm text-ink select-none">
            <input type="checkbox" checked={!!form.billable} onChange={e => set('billable', e.target.checked ? 1 : 0)} className="rounded-sm" />
            Billable to client
          </label>
        </div>
      </div>
      <div>
        <Label>Notes</Label>
        <Textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Optional description…" />
      </div>
      <div>
        <Label>Receipt</Label>
        {initial.receipt_filename && !receipt && (
          <p className="text-xs text-muted mb-1 flex items-center gap-1"><Paperclip size={11} /> {initial.receipt_filename}</p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={e => setReceipt(e.target.files[0] || null)}
          className="text-xs text-muted"
        />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
        <button type="submit" className="btn btn-primary">Save</button>
      </div>
    </form>
  );
}

export default function Expenses() {
  const [list, setList]       = useState([]);
  const [totals, setTotals]   = useState({ total_amount: 0 });
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [filters, setFilters] = useState({ client_id: '', billable: '' });
  const toast    = useToast();
  const { auth } = useAuth();

  async function load() {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));
    const [res, cls] = await Promise.all([expensesApi.list(params), clientsApi.list()]);
    setList(res.expenses);
    setTotals(res.totals);
    setClients(cls);
    setLoading(false);
  }

  useEffect(() => { load(); }, [filters]);

  async function handleSave(formData) {
    try {
      if (editing) {
        await expensesApi.update(editing.id, formData);
        toast('Expense updated');
      } else {
        await expensesApi.create(formData);
        toast('Expense added');
      }
      setShowModal(false);
      setEditing(null);
      load();
    } catch (err) { toast(err.error || 'Error', 'error'); }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this expense?')) return;
    await expensesApi.delete(id);
    toast('Expense deleted');
    load();
  }

  const totalBillable   = list.filter(e => e.billable).reduce((s, e)  => s + (e.amount || 0), 0);
  const totalUnbillable = list.filter(e => !e.billable).reduce((s, e) => s + (e.amount || 0), 0);

  return (
    <div>
      <Breadcrumb items={[{ label: 'Expenses' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Expenses</h1>
        <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn btn-primary">
          <Plus size={14} /> New expense
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-0 border border-border rounded-lg bg-surface overflow-hidden mb-6">
        {[
          { label: 'Total',        value: formatCurrency(totals.total_amount) },
          { label: 'Billable',     value: formatCurrency(totalBillable) },
          { label: 'Non-billable', value: formatCurrency(totalUnbillable) },
        ].map(({ label, value }, i) => (
          <div key={label} className={`px-5 py-4 ${i < 2 ? 'border-r border-border' : ''}`}>
            <p className="metric-label mb-1">{label}</p>
            <p className="font-mono text-xl font-semibold text-ink">{value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="filter-bar mb-4">
        <select value={filters.client_id} onChange={e => setFilters(f => ({ ...f, client_id: e.target.value }))}
          className="input input-sm" style={{ width: 'auto', minWidth: '140px' }}>
          <option value="">All clients</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filters.billable} onChange={e => setFilters(f => ({ ...f, billable: e.target.value }))}
          className="input input-sm" style={{ width: 'auto' }}>
          <option value="">All types</option>
          <option value="1">Billable only</option>
          <option value="0">Non-billable only</option>
        </select>
        {Object.values(filters).some(Boolean) && (
          <button onClick={() => setFilters({ client_id: '', billable: '' })}
            className="btn btn-ghost btn-sm flex items-center gap-1">
            <X size={12} /> Clear
          </button>
        )}
      </div>

      <div className="border border-border rounded-lg overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th><th>Category</th><th>Client</th><th>Project</th><th>Notes</th>
              <th>Amount</th><th>Type</th><th>Receipt</th><th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={9} className="text-center py-8 text-muted">Loading…</td></tr>}
            {!loading && list.length === 0 && (
              <tr><td colSpan={9} className="text-center py-8 text-muted">No expenses yet.</td></tr>
            )}
            {list.map(e => (
              <tr key={e.id} className="group">
                <td className="whitespace-nowrap text-sm">{formatDate(e.date)}</td>
                <td><span className="badge badge-draft text-[11px]">{e.category}</span></td>
                <td className="text-sm">{e.client_name || <span className="text-muted">—</span>}</td>
                <td className="text-sm">{e.project_name || <span className="text-muted">—</span>}</td>
                <td className="text-sm max-w-[180px] truncate">{e.notes || <span className="text-muted">—</span>}</td>
                <td className="col-num font-mono text-sm">{formatCurrency(e.amount)}</td>
                <td>
                  <span className={`badge ${e.billable ? 'badge-active' : 'badge-draft'}`}>
                    {e.billable ? 'Billable' : 'Internal'}
                  </span>
                </td>
                <td>
                  {e.receipt_url ? (
                    <a href={e.receipt_url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
                      <ExternalLink size={11} /> View
                    </a>
                  ) : e.receipt_filename ? (
                    <span className="text-xs text-muted flex items-center gap-1">
                      <Paperclip size={11} /> {e.receipt_filename}
                    </span>
                  ) : <span className="text-muted text-sm">—</span>}
                </td>
                <td>
                  <div className="row-actions flex gap-1">
                    <button onClick={() => { setEditing(e); setShowModal(true); }}
                      className="p-1 text-muted hover:text-accent transition-colors" title="Edit">
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => handleDelete(e.id)}
                      className="p-1 text-muted hover:text-danger transition-colors" title="Delete">
                      <X size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          {!loading && list.length > 0 && (
            <tfoot>
              <tr className="bg-surface2">
                <td colSpan={5} className="py-2 px-3 text-xs font-medium text-muted text-right border-t border-border">Total</td>
                <td className="py-2 px-3 text-sm font-semibold border-t border-border font-mono">{formatCurrency(totals.total_amount)}</td>
                <td colSpan={3} className="border-t border-border" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <Modal
        open={showModal}
        onClose={() => { setShowModal(false); setEditing(null); }}
        title={editing ? 'Edit Expense' : 'New Expense'}
        size="lg"
      >
        <ExpenseForm
          initial={editing || {}}
          clients={clients}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditing(null); }}
        />
      </Modal>
    </div>
  );
}
