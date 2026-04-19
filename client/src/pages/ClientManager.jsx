import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatHours, statusColor, contractTypeColor } from '../utils/formatters.js';
import Modal from '../components/ui/Modal.jsx';
import InlineEdit from '../components/ui/InlineEdit.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';

const CONTRACT_TYPES = ['Hourly', 'Fixed', 'Retainer', 'Project-based'];
const STATUSES = ['Active', 'Archived'];

function ClientForm({ initial = {}, onSave, onClose }) {
  const [form, setForm] = useState({
    name: '', contract_type: 'Hourly', rate: '', status: 'Active', address: '', notes: '',
    ...initial,
    rate: initial.rate !== undefined ? (initial.rate / 100) : '',
  });

  const inputCls = 'w-full px-2 py-1.5 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-md bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent';

  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ ...form, rate: parseFloat(form.rate) || 0 }); }} className="space-y-3">
      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Client name *</label>
        <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required className={inputCls} placeholder="Acme Corp" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Contract type</label>
          <select value={form.contract_type} onChange={e => setForm(f => ({ ...f, contract_type: e.target.value }))} className={inputCls}>
            {CONTRACT_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Rate ($/hr)</label>
          <input type="number" step="0.01" min="0" value={form.rate} onChange={e => setForm(f => ({ ...f, rate: e.target.value }))} className={inputCls} placeholder="0.00" />
        </div>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Status</label>
        <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className={inputCls}>
          {STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Address</label>
        <textarea value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} rows={2} className={inputCls + ' resize-none'} placeholder="123 Main St, City, State" />
      </div>
      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Notes</label>
        <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} className={inputCls + ' resize-none'} placeholder="Any notes…" />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
        <button type="submit" className="btn-primary">Save</button>
      </div>
    </form>
  );
}

export default function ClientManager() {
  const [clientList, setClientList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const toast = useToast();

  async function load() {
    const data = await clientsApi.list();
    setClientList(data);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleSave(data) {
    try {
      if (editing) {
        const updated = await clientsApi.update(editing.id, data);
        setClientList(c => c.map(x => x.id === updated.id ? updated : x));
        toast('Client updated');
      } else {
        const created = await clientsApi.create(data);
        setClientList(c => [created, ...c]);
        toast('Client added');
      }
      setShowModal(false);
      setEditing(null);
      load();
    } catch (err) {
      toast(err.error || 'Error', 'error');
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this client? This will not delete their time entries or invoices.')) return;
    await clientsApi.delete(id);
    setClientList(c => c.filter(x => x.id !== id));
    toast('Client deleted');
  }

  async function handleInlineUpdate(id, field, value) {
    const updated = await clientsApi.update(id, { [field]: value });
    setClientList(c => c.map(x => x.id === updated.id ? updated : x));
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Clients' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Clients</h1>
        <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn-primary">+ Add client</button>
      </div>

      <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-x-auto">
        <table className="notion-table">
          <thead>
            <tr>
              <th>Client name</th>
              <th>Contract type</th>
              <th>Rate</th>
              <th>Total hours</th>
              <th>Invoiced</th>
              <th>Paid</th>
              <th>Outstanding</th>
              <th>Status</th>
              <th className="w-16"></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={9} className="text-center py-8 text-notion-secondary dark:text-[#888886]">Loading…</td></tr>}
            {!loading && clientList.length === 0 && (
              <tr><td colSpan={9} className="text-center py-8 text-notion-secondary dark:text-[#888886]">No clients yet. Add your first client above.</td></tr>
            )}
            {clientList.map(client => (
              <tr key={client.id} className="group">
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <Link to={`/clients/${client.id}`} className="font-medium text-notion-text dark:text-[#e6e6e4] hover:text-notion-accent">
                    {client.name}
                  </Link>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <span className={`status-badge ${contractTypeColor(client.contract_type)}`}>{client.contract_type}</span>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">
                  {formatCurrency(client.rate)}/hr
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{formatHours(client.total_hours)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{formatCurrency(client.total_invoiced)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{formatCurrency(client.total_paid)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm font-medium">
                  {client.outstanding > 0 ? <span className="text-amber-600">{formatCurrency(client.outstanding)}</span> : formatCurrency(0)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <span className={`status-badge ${statusColor(client.status)}`}>{client.status}</span>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <div className="row-actions flex gap-1">
                    <button onClick={() => { setEditing(client); setShowModal(true); }}
                      className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Edit">✏</button>
                    <button onClick={() => handleDelete(client.id)}
                      className="p-1 text-xs text-notion-secondary hover:text-red-500" title="Delete">✕</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={showModal} onClose={() => { setShowModal(false); setEditing(null); }} title={editing ? 'Edit Client' : 'New Client'}>
        <ClientForm initial={editing || {}} onSave={handleSave} onClose={() => { setShowModal(false); setEditing(null); }} />
      </Modal>
    </div>
  );
}
