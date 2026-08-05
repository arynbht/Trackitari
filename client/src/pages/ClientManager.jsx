import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, X } from 'lucide-react';
import { clients as clientsApi } from '../utils/api.js';
import { formatCurrency, formatHours, statusColor, contractTypeColor } from '../utils/formatters.js';
import Modal from '../components/ui/Modal.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { Input, Label, Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';

const CONTRACT_TYPES = ['Hourly', 'Fixed', 'Retainer', 'Project-based'];
const STATUSES = ['Active', 'Archived'];

function ClientForm({ initial = {}, onSave, onClose }) {
  const [form, setForm] = useState({
    name: '', contract_type: 'Hourly', status: 'Active', address: '', notes: '', require_time_notes: 0,
    ...initial,
    rate: initial.rate !== undefined ? (initial.rate / 100) : '',
  });

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ ...form, rate: parseFloat(form.rate) || 0 }); }} className="space-y-3">
      <div>
        <Label htmlFor="client-name">Client name *</Label>
        <Input id="client-name" value={form.name} onChange={e => set('name', e.target.value)} required placeholder="Acme Corp" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="client-contract-type">Contract type</Label>
          <Select id="client-contract-type" value={form.contract_type} onChange={e => set('contract_type', e.target.value)}>
            {CONTRACT_TYPES.map(t => <option key={t}>{t}</option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor="client-rate">Rate ($/hr)</Label>
          <Input id="client-rate" type="number" step="0.01" min="0" value={form.rate} onChange={e => set('rate', e.target.value)} placeholder="0.00" />
        </div>
      </div>
      <div>
        <Label htmlFor="client-status">Status</Label>
        <Select id="client-status" value={form.status} onChange={e => set('status', e.target.value)}>
          {STATUSES.map(s => <option key={s}>{s}</option>)}
        </Select>
      </div>
      <div>
        <Label htmlFor="client-address">Address</Label>
        <Textarea id="client-address" value={form.address} onChange={e => set('address', e.target.value)} rows={2} placeholder="123 Main St, City, State" />
      </div>
      <div>
        <Label htmlFor="client-notes">Notes</Label>
        <Textarea id="client-notes" value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Any notes…" />
      </div>
      <div className="flex items-center justify-between py-1">
        <div>
          <p className="text-sm font-medium text-ink">Require notes on time entries</p>
          <p className="text-xs text-muted">Time entries for this client must include a notes field</p>
        </div>
        <button
          type="button"
          onClick={() => set('require_time_notes', form.require_time_notes ? 0 : 1)}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors flex-shrink-0 ${form.require_time_notes ? 'bg-accent' : 'bg-border'}`}
        >
          <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.require_time_notes ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
        <button type="submit" className="btn btn-primary">Save</button>
      </div>
    </form>
  );
}

export default function ClientManager() {
  const [clientList, setClientList] = useState([]);
  const [loading, setLoading]       = useState(true);
  const [showModal, setShowModal]   = useState(false);
  const [editing, setEditing]       = useState(null);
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

  return (
    <div>
      <Breadcrumb items={[{ label: 'Clients' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Clients</h1>
        <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn btn-primary">
          + Add client
        </button>
      </div>

      <div className="border border-border rounded-lg overflow-x-auto">
        <table className="data-table">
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
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={9} className="text-center py-8 text-muted">Loading…</td></tr>
            )}
            {!loading && clientList.length === 0 && (
              <tr><td colSpan={9} className="text-center py-8 text-muted">No clients yet. Add your first client above.</td></tr>
            )}
            {clientList.map(client => (
              <tr key={client.id} className="group">
                <td>
                  <Link to={`/clients/${client.id}`} className="font-medium text-ink hover:text-accent transition-colors">
                    {client.name}
                  </Link>
                </td>
                <td>
                  <span className={`badge ${contractTypeColor(client.contract_type)}`}>{client.contract_type}</span>
                </td>
                <td className="font-mono text-sm">{formatCurrency(client.rate)}/hr</td>
                <td className="text-sm">{formatHours(client.total_hours)}</td>
                <td className="text-sm">{formatCurrency(client.total_invoiced)}</td>
                <td className="text-sm">{formatCurrency(client.total_paid)}</td>
                <td className="text-sm font-medium">
                  {client.outstanding > 0
                    ? <span className="text-warning">{formatCurrency(client.outstanding)}</span>
                    : formatCurrency(0)}
                </td>
                <td>
                  <span className={`badge ${statusColor(client.status)}`}>{client.status}</span>
                </td>
                <td>
                  <div className="row-actions flex gap-1">
                    <button onClick={() => { setEditing(client); setShowModal(true); }}
                      className="p-1 text-muted hover:text-accent transition-colors" title="Edit">
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => handleDelete(client.id)}
                      className="p-1 text-muted hover:text-danger transition-colors" title="Delete">
                      <X size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={showModal}
        onClose={() => { setShowModal(false); setEditing(null); }}
        title={editing ? 'Edit Client' : 'New Client'}
      >
        <ClientForm
          initial={editing || {}}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditing(null); }}
        />
      </Modal>
    </div>
  );
}
