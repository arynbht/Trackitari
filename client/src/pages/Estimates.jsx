import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Pencil, X, Link2, FileCheck, Copy, Check, AlertCircle } from 'lucide-react';
import { estimates as estimatesApi, clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatDate, todayISO } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';
import { Input, Label, Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { Badge } from '../components/ui/Badge.jsx';

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="p-1 text-muted hover:text-ink" title="Copy link">
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
    </button>
  );
}

const EMPTY_ITEM = { description: '', hours: 0, rate: '', amount: 0 };

function EstimateBuilder({ initial, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    client_id: '', estimate_number: '', date: todayISO(), valid_until: '', notes: '', status: 'Draft',
    ...initial,
    items: initial?.items?.length ? initial.items.map(it => ({ ...it, rate: it.rate / 100, amount: it.amount / 100 })) : [{ ...EMPTY_ITEM }],
    tax_rate: initial?.tax_rate ?? 0,
  });

  useEffect(() => {
    if (!initial?.estimate_number) {
      estimatesApi.nextNumber().then(r => setForm(f => ({ ...f, estimate_number: r.number }))).catch(() => {});
    }
  }, []);

  function setItem(i, k, v) {
    setForm(f => {
      const items = [...f.items];
      items[i] = { ...items[i], [k]: v };
      if (k === 'hours' || k === 'rate') {
        const h = parseFloat(k === 'hours' ? v : items[i].hours) || 0;
        const r = parseFloat(k === 'rate' ? v : items[i].rate) || 0;
        items[i].amount = Math.round(h * r * 100) / 100;
      }
      return { ...f, items };
    });
  }

  function addItem() { setForm(f => ({ ...f, items: [...f.items, { ...EMPTY_ITEM }] })); }
  function removeItem(i) { setForm(f => ({ ...f, items: f.items.filter((_, idx) => idx !== i) })); }

  const subtotal = form.items.reduce((s, it) => s + (parseFloat(it.amount) || 0), 0);
  const taxAmount = Math.round(subtotal * (parseFloat(form.tax_rate) || 0)) / 100;
  const total = subtotal + taxAmount;

  function handleSubmit(e) {
    e.preventDefault();
    onSave({
      ...form,
      client_id: form.client_id ? Number(form.client_id) : null,
      subtotal,
      tax_rate: parseFloat(form.tax_rate) || 0,
      tax_amount: taxAmount,
      total,
      items: form.items.map(it => ({
        description: it.description,
        hours: parseFloat(it.hours) || 0,
        rate: parseFloat(it.rate) || 0,
        amount: parseFloat(it.amount) || 0,
      })),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Estimate #</Label>
          <Input value={form.estimate_number} onChange={e => setForm(f => ({ ...f, estimate_number: e.target.value }))} required />
        </div>
        <div>
          <Label>Client</Label>
          <Select value={form.client_id} onChange={e => setForm(f => ({ ...f, client_id: e.target.value }))}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label>Date</Label>
          <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </div>
        <div>
          <Label>Valid until</Label>
          <Input type="date" value={form.valid_until} onChange={e => setForm(f => ({ ...f, valid_until: e.target.value }))} />
        </div>
        <div>
          <Label>Status</Label>
          <Select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
            {['Draft', 'Sent', 'Approved', 'Declined'].map(s => <option key={s}>{s}</option>)}
          </Select>
        </div>
      </div>

      {/* Line items */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-muted uppercase tracking-wider">Line items</span>
          <button type="button" onClick={addItem} className="text-xs text-accent hover:underline flex items-center gap-1"><Plus size={11} /> Add row</button>
        </div>
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface2 border-b border-border text-xs text-muted">
                <th className="px-3 py-2 text-left font-medium">Description</th>
                <th className="px-3 py-2 text-right font-medium w-20">Hours</th>
                <th className="px-3 py-2 text-right font-medium w-24">Rate ($)</th>
                <th className="px-3 py-2 text-right font-medium w-24">Amount</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {form.items.map((item, i) => (
                <tr key={i} className="border-b border-border last:border-0">
                  <td className="px-3 py-1.5">
                    <input value={item.description} onChange={e => setItem(i, 'description', e.target.value)} className="w-full text-sm bg-transparent focus:outline-none text-ink" placeholder="Service description" />
                  </td>
                  <td className="px-3 py-1.5">
                    <input type="number" step="0.25" min="0" value={item.hours} onChange={e => setItem(i, 'hours', e.target.value)} className="w-full text-sm bg-transparent focus:outline-none text-ink text-right" />
                  </td>
                  <td className="px-3 py-1.5">
                    <input type="number" step="0.01" min="0" value={item.rate} onChange={e => setItem(i, 'rate', e.target.value)} className="w-full text-sm bg-transparent focus:outline-none text-ink text-right" />
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-ink text-sm">{formatCurrency(Math.round(parseFloat(item.amount || 0) * 100))}</td>
                  <td className="px-1">
                    {form.items.length > 1 && (
                      <button type="button" onClick={() => removeItem(i)} className="p-1 text-muted hover:text-danger"><X size={12} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex justify-end">
        <div className="w-64 space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Subtotal</span>
            <span className="font-mono">{formatCurrency(Math.round(subtotal * 100))}</span>
          </div>
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
              <span className="text-muted">Tax</span>
              <input type="number" step="0.1" min="0" max="100" value={form.tax_rate} onChange={e => setForm(f => ({ ...f, tax_rate: e.target.value }))} className="w-16 text-xs px-1 py-0.5 border border-border rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent" />
              <span className="text-muted text-xs">%</span>
            </div>
            <span className="font-mono">{formatCurrency(Math.round(taxAmount * 100))}</span>
          </div>
          <div className="flex justify-between border-t border-border pt-1 font-semibold">
            <span>Total</span>
            <span className="font-mono">{formatCurrency(Math.round(total * 100))}</span>
          </div>
        </div>
      </div>

      <div>
        <Label>Notes</Label>
        <Textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} className="resize-none" placeholder="Optional notes for the client…" />
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
        <button type="submit" className="btn btn-primary">Save estimate</button>
      </div>
    </form>
  );
}

export default function Estimates() {
  const [list, setList] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [shareTokens, setShareTokens] = useState({});
  const toast = useToast();

  async function load() {
    const [ests, cls] = await Promise.all([estimatesApi.list(), clientsApi.list()]);
    setList(ests);
    setClients(cls);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleSave(data) {
    try {
      if (editing?.id) {
        const updated = await estimatesApi.update(editing.id, data);
        setList(prev => prev.map(e => e.id === updated.id ? updated : e));
        toast('Estimate updated');
      } else {
        const created = await estimatesApi.create(data);
        setList(prev => [created, ...prev]);
        toast('Estimate created');
      }
      setShowModal(false);
      setEditing(null);
    } catch (err) { toast(err.error || 'Error saving', 'error'); }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this estimate?')) return;
    await estimatesApi.delete(id);
    setList(prev => prev.filter(e => e.id !== id));
    toast('Estimate deleted');
  }

  async function handleShareLink(id) {
    try {
      const { token } = await estimatesApi.generateShareLink(id);
      const url = `${window.location.origin}/estimate/${token}`;
      setShareTokens(prev => ({ ...prev, [id]: url }));
      toast('Share link generated');
    } catch (err) { toast(err.error || 'Failed to generate link', 'error'); }
  }

  async function handleConvert(est) {
    if (!confirm(`Convert "${est.estimate_number}" to an invoice?`)) return;
    try {
      const result = await estimatesApi.convert(est.id);
      toast(`Invoice ${result.invoice_number} created`);
      load();
    } catch (err) { toast(err.error || 'Failed to convert', 'error'); }
  }

  async function openEditor(est) {
    try {
      const full = await estimatesApi.get(est.id);
      setEditing(full);
      setShowModal(true);
    } catch { toast('Failed to load estimate', 'error'); }
  }

  const stats = {
    total: list.length,
    draft: list.filter(e => e.status === 'Draft').length,
    approved: list.filter(e => e.status === 'Approved').length,
    value: list.filter(e => e.status !== 'Declined').reduce((s, e) => s + Number(e.total), 0),
  };

  return (
    <motion.div initial="hidden" animate="visible" variants={staggerContainer}>
      <Breadcrumb items={[{ label: 'Estimates' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Estimates</h1>
        <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn btn-primary"><Plus size={14} /> New estimate</button>
      </div>

      {/* Stats */}
      <motion.div variants={fadeUp} className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {[
          { label: 'Total', value: stats.total },
          { label: 'Draft', value: stats.draft },
          { label: 'Approved', value: stats.approved },
          { label: 'Pipeline value', value: formatCurrency(stats.value) },
        ].map(({ label, value }) => (
          <div key={label} className="notion-card">
            <p className="text-xs text-muted mb-1">{label}</p>
            <p className="text-xl font-semibold text-ink">{value}</p>
          </div>
        ))}
      </motion.div>

      {/* Table */}
      <motion.div variants={fadeUp} className="border border-border rounded-lg overflow-hidden overflow-x-auto">
        {loading ? (
          <div className="py-12 text-center text-muted animate-pulse">Loading…</div>
        ) : list.length === 0 ? (
          <div className="py-12 text-center text-muted">
            <AlertCircle size={32} className="mx-auto mb-3 opacity-20" />
            <p className="text-sm">No estimates yet. Create one to get started.</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface2 text-left">
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Estimate #</th>
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Client</th>
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Date</th>
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Valid until</th>
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Total</th>
                <th className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {list.map(est => (
                <tr key={est.id} className="border-b last:border-0 border-border hover:bg-surface2 transition-colors group">
                  <td className="px-4 py-3 font-mono text-accent font-medium">{est.estimate_number}</td>
                  <td className="px-4 py-3">{est.client_name || <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3 text-muted">{formatDate(est.date)}</td>
                  <td className="px-4 py-3 text-muted">{est.valid_until ? formatDate(est.valid_until) : '—'}</td>
                  <td className="px-4 py-3 font-mono font-medium">{formatCurrency(Number(est.total))}</td>
                  <td className="px-4 py-3">
                    <Badge variant={
                      est.status === 'Approved' ? 'paid' :
                      est.status === 'Sent' ? 'sent' :
                      est.status === 'Declined' ? 'overdue' : 'draft'
                    }>{est.status}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                      {shareTokens[est.id] ? (
                        <CopyButton text={shareTokens[est.id]} />
                      ) : (
                        <button onClick={() => handleShareLink(est.id)} title="Generate share link" className="p-1.5 rounded-sm hover:bg-surface2 text-muted hover:text-ink">
                          <Link2 size={14} />
                        </button>
                      )}
                      {est.status === 'Approved' && !est.converted_invoice_id && (
                        <button onClick={() => handleConvert(est)} title="Convert to invoice" className="p-1.5 rounded-sm hover:bg-surface2 text-success hover:text-success">
                          <FileCheck size={14} />
                        </button>
                      )}
                      <button onClick={() => openEditor(est)} className="p-1.5 rounded-sm hover:bg-surface2 text-muted hover:text-ink" title="Edit">
                        <Pencil size={14} />
                      </button>
                      <button onClick={() => handleDelete(est.id)} className="p-1.5 rounded-sm hover:bg-surface2 text-muted hover:text-danger" title="Delete">
                        <X size={14} />
                      </button>
                    </div>
                    {shareTokens[est.id] && (
                      <div className="text-xs text-muted mt-1 max-w-[200px] truncate">
                        {shareTokens[est.id]}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </motion.div>

      <Modal open={showModal} onClose={() => { setShowModal(false); setEditing(null); }} title={editing?.id ? 'Edit Estimate' : 'New Estimate'} size="xl">
        <EstimateBuilder initial={editing || null} clients={clients} onSave={handleSave} onClose={() => { setShowModal(false); setEditing(null); }} />
      </Modal>
    </motion.div>
  );
}
