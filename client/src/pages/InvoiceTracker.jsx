import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, Link2, Pencil, X, Plus, RefreshCw, Pause, Play } from 'lucide-react';
import { invoices as invoicesApi, recurring as recurringApi, clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatDate, statusColor } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';

// — Recurring invoice form —
function RecurringForm({ initial, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    client_id: '', frequency: 'monthly',
    next_run_date: new Date().toISOString().split('T')[0],
    template_items: [{ description: '', hours: 0, rate: 0, amount: 0 }],
    notes: '', tax_rate: 0, status: 'active',
    ...initial,
  });
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  function setItem(i, key, val) {
    setForm(f => {
      const items = [...f.template_items];
      items[i] = { ...items[i], [key]: val };
      if (key === 'hours' || key === 'rate') {
        const h = key === 'hours' ? parseFloat(val) || 0 : parseFloat(items[i].hours) || 0;
        const r = key === 'rate' ? parseFloat(val) || 0 : parseFloat(items[i].rate) || 0;
        items[i].amount = parseFloat((h * r).toFixed(2));
      }
      return { ...f, template_items: items };
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        client_id: form.client_id ? Number(form.client_id) : null,
        tax_rate: parseFloat(form.tax_rate) || 0,
        template_items: form.template_items.filter(i => i.description),
      };
      await onSave(payload);
    } catch (err) {
      toast(err.error || 'Error saving', 'error');
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded-xl bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent transition-colors shadow-sm';

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Client</label>
          <select value={form.client_id} onChange={e => setForm(f => ({ ...f, client_id: e.target.value }))} className={inputCls}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Frequency</label>
          <select value={form.frequency} onChange={e => setForm(f => ({ ...f, frequency: e.target.value }))} className={inputCls}>
            {['weekly', 'monthly', 'quarterly', 'yearly'].map(f => <option key={f}>{f}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Next run date</label>
          <input type="date" value={form.next_run_date} onChange={e => setForm(f => ({ ...f, next_run_date: e.target.value }))} className={inputCls} required />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Tax rate (%)</label>
          <input type="number" step="0.1" min="0" value={form.tax_rate} onChange={e => setForm(f => ({ ...f, tax_rate: e.target.value }))} className={inputCls} />
        </div>
      </div>

      <div>
        <label className="block text-xs text-notion-secondary mb-1">Line items</label>
        <div className="space-y-1">
          {form.template_items.map((item, i) => (
            <div key={i} className="flex gap-1.5">
              <input value={item.description} onChange={e => setItem(i, 'description', e.target.value)} className={inputCls + ' flex-1'} placeholder="Description" />
              <input type="number" step="0.5" min="0" value={item.hours || ''} onChange={e => setItem(i, 'hours', e.target.value)} className={inputCls + ' w-16'} placeholder="Hrs" />
              <input type="number" step="0.01" min="0" value={item.rate || ''} onChange={e => setItem(i, 'rate', e.target.value)} className={inputCls + ' w-20'} placeholder="Rate" />
              <input type="number" step="0.01" min="0" value={item.amount || ''} onChange={e => setItem(i, 'amount', e.target.value)} className={inputCls + ' w-20'} placeholder="Amount" />
              <button type="button" onClick={() => setForm(f => ({ ...f, template_items: f.template_items.filter((_, j) => j !== i) }))} className="p-1.5 text-notion-secondary hover:text-red-500"><X size={13} /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setForm(f => ({ ...f, template_items: [...f.template_items, { description: '', hours: 0, rate: 0, amount: 0 }] }))} className="mt-1 text-xs text-notion-accent hover:underline">+ Add line</button>
      </div>

      <div>
        <label className="block text-xs text-notion-secondary mb-1">Notes</label>
        <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} className={inputCls + ' resize-none'} />
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost text-sm">Cancel</button>
        <button type="submit" disabled={saving} className="btn-primary text-sm">{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}

// — Recurring list tab —
function RecurringTab() {
  const [list, setList] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const toast = useToast();

  useEffect(() => {
    Promise.all([recurringApi.list(), clientsApi.list()]).then(([r, c]) => {
      setList(r); setClients(c); setLoading(false);
    });
  }, []);

  async function handleSave(payload) {
    if (editing) {
      const updated = await recurringApi.update(editing.id, payload);
      setList(l => l.map(r => r.id === updated.id ? updated : r));
      toast('Updated');
    } else {
      const created = await recurringApi.create(payload);
      setList(l => [created, ...l]);
      toast('Created');
    }
    setModal(false);
    setEditing(null);
  }

  async function handleToggle(rec) {
    const newStatus = rec.status === 'active' ? 'paused' : 'active';
    const updated = await recurringApi.update(rec.id, { status: newStatus });
    setList(l => l.map(r => r.id === updated.id ? updated : r));
    toast(`${newStatus === 'active' ? 'Resumed' : 'Paused'}`);
  }

  async function handleDelete(id) {
    if (!confirm('Delete this recurring invoice?')) return;
    await recurringApi.delete(id);
    setList(l => l.filter(r => r.id !== id));
    toast('Deleted');
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button onClick={() => { setEditing(null); setModal(true); }} className="btn-primary text-sm"><Plus size={14} /> New recurring invoice</button>
      </div>

      {loading && <p className="text-sm text-notion-secondary animate-pulse">Loading…</p>}
      {!loading && list.length === 0 && <p className="text-sm text-notion-secondary py-4">No recurring invoices yet.</p>}

      <div className="border border-notion-border rounded-lg overflow-x-auto">
        {list.length > 0 && (
          <table className="notion-table">
            <thead>
              <tr><th>Client</th><th>Frequency</th><th>Next run</th><th>Last run</th><th>Status</th><th className="w-24"></th></tr>
            </thead>
            <tbody>
              {list.map(r => (
                <tr key={r.id}>
                  <td className="py-2 px-3 border-b border-notion-border text-sm font-medium">{r.client_name || '—'}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm capitalize">{r.frequency}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm">{formatDate(r.next_run_date)}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm text-notion-secondary">{r.last_run_date ? formatDate(r.last_run_date) : '—'}</td>
                  <td className="py-2 px-3 border-b border-notion-border">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${r.status === 'active' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-notion-hover text-notion-secondary'}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="py-2 px-3 border-b border-notion-border">
                    <div className="flex gap-1">
                      <button onClick={() => handleToggle(r)} className="p-1 text-notion-secondary hover:text-notion-accent" title={r.status === 'active' ? 'Pause' : 'Resume'}>
                        {r.status === 'active' ? <Pause size={13} /> : <Play size={13} />}
                      </button>
                      <button onClick={() => { setEditing(r); setModal(true); }} className="p-1 text-notion-secondary hover:text-notion-accent"><Pencil size={13} /></button>
                      <button onClick={() => handleDelete(r.id)} className="p-1 text-notion-secondary hover:text-red-500"><X size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modal && (
        <Modal title={editing ? 'Edit recurring invoice' : 'New recurring invoice'} onClose={() => { setModal(false); setEditing(null); }}>
          <RecurringForm initial={editing} clients={clients} onSave={handleSave} onClose={() => { setModal(false); setEditing(null); }} />
        </Modal>
      )}
    </div>
  );
}

// — Main component —
export default function InvoiceTracker() {
  const [tab, setTab] = useState('invoices');
  const [invoiceList, setInvoiceList] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    invoicesApi.list().then(setInvoiceList).finally(() => setLoading(false));
  }, []);

  async function handleDelete(id) {
    if (!confirm('Delete this invoice? This cannot be undone.')) return;
    await invoicesApi.delete(id);
    setInvoiceList(l => l.filter(x => x.id !== id));
    toast('Invoice deleted');
  }

  async function handleCopyLink(inv) {
    try {
      let token = inv.share_token;
      if (!token) {
        const res = await invoicesApi.generateShareLink(inv.id);
        token = res.token;
        setInvoiceList(l => l.map(x => x.id === inv.id ? { ...x, share_token: token } : x));
      }
      await navigator.clipboard.writeText(`${window.location.origin}/invoice/${token}`);
      toast('Share link copied to clipboard');
    } catch {
      toast('Error creating share link', 'error');
    }
  }

  async function handleStatusChange(id, status) {
    const updated = await invoicesApi.update(id, { status });
    setInvoiceList(l => l.map(x => x.id === updated.id ? updated : x));
    toast(`Status updated to ${status}`);
  }

  const totals = invoiceList.reduce((acc, inv) => ({
    total: acc.total + (inv.total || 0),
    paid: acc.paid + (inv.paid || 0),
    balance: acc.balance + (inv.balance || 0),
  }), { total: 0, paid: 0, balance: 0 });

  return (
    <div>
      <Breadcrumb items={[{ label: 'Invoices' }]} />
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-6 gap-2">
        <h1 className="page-title">Invoices</h1>
        <Link to="/invoices/new" className="btn-primary">+ Generate invoice</Link>
      </div>

      {/* Summary */}
      <motion.div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6" initial="hidden" animate="visible" variants={staggerContainer}>
        <motion.div custom={0} variants={fadeUp} className="notion-card card-lift">
          <p className="text-xs text-notion-secondary mb-1">Total billed</p>
          <p className="text-xl font-bold font-mono">{formatCurrency(totals.total)}</p>
        </motion.div>
        <motion.div custom={1} variants={fadeUp} className="notion-card card-lift">
          <p className="text-xs text-notion-secondary mb-1">Total paid</p>
          <p className="text-xl font-bold text-green-600 font-mono">{formatCurrency(totals.paid)}</p>
        </motion.div>
        <motion.div custom={2} variants={fadeUp} className="notion-card card-lift">
          <p className="text-xs text-notion-secondary mb-1">Outstanding</p>
          <p className="text-xl font-bold text-amber-600 font-mono">{formatCurrency(totals.balance)}</p>
        </motion.div>
      </motion.div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-notion-border mb-4">
        {[{ id: 'invoices', label: 'All invoices' }, { id: 'recurring', label: 'Recurring' }].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-medium rounded-t-md border-b-2 transition-colors ${tab === t.id
              ? 'border-notion-accent text-notion-accent bg-notion-accent/5'
              : 'border-transparent text-notion-secondary hover:text-notion-text'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'recurring' && <RecurringTab />}

      {tab === 'invoices' && (
        <div className="border border-notion-border rounded-lg overflow-x-auto">
          <table className="notion-table">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Client</th>
                <th>Date sent</th>
                <th>Due date</th>
                <th>Hours</th>
                <th>Amount</th>
                <th>Paid</th>
                <th>Balance</th>
                <th>Status</th>
                <th className="w-24"></th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={10} className="text-center py-8 text-notion-secondary">Loading…</td></tr>}
              {!loading && invoiceList.length === 0 && (
                <tr><td colSpan={10} className="text-center py-8 text-notion-secondary">No invoices yet.</td></tr>
              )}
              {invoiceList.map(inv => (
                <tr key={inv.id} className={`group ${inv.status === 'Overdue' ? 'bg-amber-50/50 dark:bg-amber-900/10' : ''}`}>
                  <td className="py-2 px-3 border-b border-notion-border">
                    <Link to={`/invoices/${inv.id}/view`} className="font-medium text-notion-accent hover:underline">
                      {inv.invoice_number}
                    </Link>
                  </td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm">{inv.client_name || '—'}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm">{formatDate(inv.date_sent)}</td>
                  <td className={`py-2 px-3 border-b border-notion-border text-sm ${inv.status === 'Overdue' ? 'text-amber-600 font-medium' : ''}`}>
                    {formatDate(inv.due_date)}
                  </td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm font-mono">{inv.hours_billed?.toFixed(2)}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm font-medium font-mono">{formatCurrency(inv.total)}</td>
                  <td className="py-2 px-3 border-b border-notion-border text-sm text-green-600 font-mono">{formatCurrency(inv.paid)}</td>
                  <td className={`py-2 px-3 border-b border-notion-border text-sm font-mono ${inv.balance > 0 ? 'text-amber-600 font-medium' : ''}`}>
                    {formatCurrency(inv.balance)}
                  </td>
                  <td className="py-2 px-3 border-b border-notion-border">
                    <select
                      value={inv.status}
                      onChange={e => handleStatusChange(inv.id, e.target.value)}
                      className={`text-xs px-1.5 py-0.5 rounded border-0 font-medium cursor-pointer ${statusColor(inv.status)} bg-transparent`}
                    >
                      {['Draft', 'Sent', 'Paid', 'Overdue'].map(s => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="py-2 px-3 border-b border-notion-border">
                    <div className="row-actions flex gap-1">
                      <Link to={`/invoices/${inv.id}/view`}
                        className="p-1 text-notion-secondary hover:text-notion-accent" title="View"><Eye size={14} /></Link>
                      <button onClick={() => handleCopyLink(inv)}
                        className="p-1 text-notion-secondary hover:text-notion-accent" title="Copy share link"><Link2 size={14} /></button>
                      <Link to={`/invoices/${inv.id}/edit`}
                        className="p-1 text-notion-secondary hover:text-notion-accent" title="Edit"><Pencil size={14} /></Link>
                      <button onClick={() => handleDelete(inv.id)}
                        className="p-1 text-notion-secondary hover:text-red-500" title="Delete"><X size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
