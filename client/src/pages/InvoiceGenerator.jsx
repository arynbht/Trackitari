import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { invoices as invoicesApi, clients as clientsApi, timeEntries as timeEntriesApi, expenses as expensesApi } from '../utils/api.js';
import { formatCurrency, formatDate, todayISO } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { Input, Label, Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';

const emptyItem = () => ({ description: '', hours: '', rate: '', amount: 0 });

export default function InvoiceGenerator() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const isEdit = !!id;

  const [clients, setClients] = useState([]);
  const [uninvoicedEntries, setUninvoicedEntries] = useState([]);
  const [uninvoicedExpenses, setUninvoicedExpenses] = useState([]);
  const [entryRange, setEntryRange] = useState({ from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    client_id: searchParams.get('client') || '',
    invoice_number: '',
    date_sent: todayISO(),
    due_date: '',
    tax_rate: 0,
    notes: '',
    status: 'Draft',
    items: [emptyItem()],
  });

  useEffect(() => {
    async function init() {
      const [cls] = await Promise.all([clientsApi.list()]);
      setClients(cls);

      if (isEdit) {
        const inv = await invoicesApi.get(id);
        setForm({
          client_id: inv.client_id || '',
          invoice_number: inv.invoice_number,
          date_sent: inv.date_sent || todayISO(),
          due_date: inv.due_date || '',
          tax_rate: inv.tax_rate || 0,
          notes: inv.notes || '',
          status: inv.status || 'Draft',
          items: inv.items?.length ? inv.items.map(item => ({
            ...item,
            rate: (item.rate / 100).toFixed(2),
            amount: item.amount,
            time_entry_id: item.time_entry_id,
          })) : [emptyItem()],
        });
      } else {
        const { number } = await invoicesApi.nextNumber();
        setForm(f => ({ ...f, invoice_number: number }));
      }
      setLoading(false);
    }
    init();
  }, [id]);

  useEffect(() => {
    if (!form.client_id) { setUninvoicedEntries([]); setUninvoicedExpenses([]); return; }
    timeEntriesApi.list({
      client_id: form.client_id,
      status: 'Uninvoiced',
      approval_status: 'approved',
      ...(entryRange.from ? { date_from: entryRange.from } : {}),
      ...(entryRange.to ? { date_to: entryRange.to } : {}),
    }).then(res => setUninvoicedEntries(res.entries));
    expensesApi.list({
      client_id: form.client_id,
      billable: 1,
      ...(entryRange.from ? { date_from: entryRange.from } : {}),
      ...(entryRange.to ? { date_to: entryRange.to } : {}),
    }).then(res => setUninvoicedExpenses((res.expenses || []).filter(e => !e.invoice_id)));
  }, [form.client_id, entryRange.from, entryRange.to]);

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  function addItem() { set('items', [...form.items, emptyItem()]); }
  function removeItem(i) { set('items', form.items.filter((_, j) => j !== i)); }

  function updateItem(i, k, v) {
    const items = [...form.items];
    items[i] = { ...items[i], [k]: v };
    if (k === 'hours' || k === 'rate') {
      const hours = parseFloat(k === 'hours' ? v : items[i].hours) || 0;
      const rate = parseFloat(k === 'rate' ? v : items[i].rate) || 0;
      items[i].amount = Math.round(hours * rate * 100);
    }
    set('items', items);
  }

  function pullTimeEntry(entry) {
    const newItem = {
      time_entry_id: entry.id,
      description: `${entry.task || entry.project || 'Work'}`,
      hours: entry.hours,
      rate: (entry.rate / 100).toFixed(2),
      amount: entry.amount,
    };
    // Functional update is required here: "Add all" calls this in a tight synchronous loop,
    // and reading `form.items` from the render closure would make every call overwrite the
    // previous one with the same stale array, leaving only the last entry added.
    setForm(f => ({ ...f, items: [...f.items.filter(i => i.description || i.hours), newItem] }));
  }

  function pullExpense(expense) {
    const newItem = {
      expense_id: expense.id,
      description: `${expense.category}: ${expense.notes || formatDate(expense.date)}`,
      hours: 0,
      rate: '0',
      amount: expense.amount,
    };
    setForm(f => ({ ...f, items: [...f.items.filter(i => i.description || i.hours), newItem] }));
  }

  const subtotal = form.items.reduce((s, i) => s + (i.amount || 0), 0);
  const taxAmount = Math.round(subtotal * (parseFloat(form.tax_rate) || 0) / 100);
  const total = subtotal + taxAmount;
  const hoursTotal = form.items.reduce((s, i) => s + (parseFloat(i.hours) || 0), 0);

  async function handleSave(andView = false) {
    setSaving(true);
    try {
      const payload = {
        ...form,
        client_id: form.client_id || null,
        tax_rate: parseFloat(form.tax_rate) || 0,
        hours_billed: hoursTotal,
        subtotal: subtotal / 100,
        tax_amount: taxAmount / 100,
        total: total / 100,
        paid: 0,
        items: form.items.filter(i => i.description).map(item => ({
          ...item,
          rate: parseFloat(item.rate) || 0,
          amount: (item.amount || 0) / 100,
        })),
      };

      let saved;
      if (isEdit) {
        saved = await invoicesApi.update(id, payload);
      } else {
        saved = await invoicesApi.create(payload);
      }
      toast(isEdit ? 'Invoice updated' : 'Invoice created');

      navigate(andView ? `/invoices/${saved.id}/view` : '/invoices');
    } catch (err) {
      toast(err.error || 'Error saving invoice', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="text-muted animate-pulse">Loading…</div>;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Invoices', to: '/invoices' }, { label: isEdit ? 'Edit Invoice' : 'New Invoice' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">{isEdit ? 'Edit Invoice' : 'New Invoice'}</h1>
        <div className="flex gap-2">
          <button onClick={() => navigate('/invoices')} className="btn btn-ghost">Cancel</button>
          <button onClick={() => handleSave(false)} disabled={saving} className="btn btn-ghost">
            {saving ? 'Saving…' : 'Save draft'}
          </button>
          <button onClick={() => handleSave(true)} disabled={saving} className="btn btn-primary">
            {saving ? 'Saving…' : 'Save & View'}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Main form */}
        <div className="lg:col-span-2 space-y-4">
          {/* Header fields */}
          <div className="notion-card space-y-3">
            <h2 className="font-medium text-sm">Invoice details</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Client</Label>
                <Select value={form.client_id} onChange={e => set('client_id', e.target.value)}>
                  <option value="">Select client…</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div>
                <Label>Invoice number</Label>
                <Input value={form.invoice_number} onChange={e => set('invoice_number', e.target.value)} />
              </div>
              <div>
                <Label>Date sent</Label>
                <Input type="date" value={form.date_sent} onChange={e => set('date_sent', e.target.value)} />
              </div>
              <div>
                <Label>Due date</Label>
                <Input type="date" value={form.due_date} onChange={e => set('due_date', e.target.value)} />
              </div>
              <div>
                <Label>Status</Label>
                <Select value={form.status} onChange={e => set('status', e.target.value)}>
                  {['Draft', 'Sent', 'Paid', 'Overdue'].map(s => <option key={s}>{s}</option>)}
                </Select>
              </div>
              <div>
                <Label>Tax rate (%)</Label>
                <Input type="number" step="0.1" min="0" value={form.tax_rate} onChange={e => set('tax_rate', e.target.value)} placeholder="0" />
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="notion-card">
            <h2 className="font-medium text-sm mb-3">Line items</h2>

            {/* Pull from uninvoiced entries, optionally scoped to a date range */}
            {form.client_id && (
              <div className="mb-4 p-3 bg-accent/10 rounded-lg">
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                  <p className="text-xs font-medium text-accent">
                    Uninvoiced entries for this client
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={entryRange.from}
                      onChange={e => setEntryRange(r => ({ ...r, from: e.target.value }))}
                      className="text-xs px-2 py-1 border border-accent/30 rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent"
                    />
                    <span className="text-xs text-accent">to</span>
                    <input
                      type="date"
                      value={entryRange.to}
                      onChange={e => setEntryRange(r => ({ ...r, to: e.target.value }))}
                      className="text-xs px-2 py-1 border border-accent/30 rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent"
                    />
                    {(entryRange.from || entryRange.to) && (
                      <button onClick={() => setEntryRange({ from: '', to: '' })} className="text-xs text-accent hover:underline">
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {uninvoicedEntries.length > 0 ? (
                  <>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {uninvoicedEntries.map(e => (
                        <button key={e.id} onClick={() => pullTimeEntry(e)}
                          className="w-full text-left text-xs px-2 py-1 rounded-sm hover:bg-accent/15 flex items-center justify-between text-accent">
                          <span>{formatDate(e.date)} — {e.task || e.project || 'Work'}</span>
                          <span>{e.hours} hrs · {formatCurrency(e.amount)}</span>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => uninvoicedEntries.forEach(pullTimeEntry)}
                      className="mt-2 text-xs text-accent hover:underline">
                      + Add all {uninvoicedEntries.length} entries
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-accent/70">
                    No uninvoiced entries {(entryRange.from || entryRange.to) ? 'in this range.' : 'for this client.'}
                  </p>
                )}

                {uninvoicedExpenses.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-accent/20">
                    <p className="text-xs font-medium text-accent mb-1">Billable expenses</p>
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {uninvoicedExpenses.map(e => (
                        <button key={e.id} onClick={() => pullExpense(e)}
                          className="w-full text-left text-xs px-2 py-1 rounded-sm hover:bg-accent/15 flex items-center justify-between text-accent">
                          <span>{formatDate(e.date)} — {e.category}{e.notes ? `: ${e.notes}` : ''}</span>
                          <span>{formatCurrency(e.amount)}</span>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => uninvoicedExpenses.forEach(pullExpense)}
                      className="mt-1 text-xs text-accent hover:underline">
                      + Add all {uninvoicedExpenses.length} expenses
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Items table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left text-xs font-medium text-muted py-1 pb-2">Description</th>
                    <th className="text-right text-xs font-medium text-muted py-1 pb-2 w-20">Hours</th>
                    <th className="text-right text-xs font-medium text-muted py-1 pb-2 w-24">Rate</th>
                    <th className="text-right text-xs font-medium text-muted py-1 pb-2 w-24">Amount</th>
                    <th className="w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {form.items.map((item, i) => (
                    <tr key={i} className="border-b border-border">
                      <td className="py-1.5 pr-2">
                        <input value={item.description} onChange={e => updateItem(i, 'description', e.target.value)}
                          placeholder="Task or service description"
                          className="w-full text-sm bg-transparent border-0 outline-none focus:ring-0 text-ink placeholder:text-muted" />
                      </td>
                      <td className="py-1.5 px-1">
                        <input type="number" step="0.25" min="0" value={item.hours}
                          onChange={e => updateItem(i, 'hours', e.target.value)}
                          className="w-full text-sm text-right bg-transparent border-0 outline-none focus:ring-0 text-ink font-mono" />
                      </td>
                      <td className="py-1.5 px-1">
                        <input type="number" step="0.01" min="0" value={item.rate}
                          onChange={e => updateItem(i, 'rate', e.target.value)}
                          placeholder="0.00"
                          className="w-full text-sm text-right bg-transparent border-0 outline-none focus:ring-0 text-ink font-mono" />
                      </td>
                      <td className="py-1.5 pl-1 text-right text-sm font-medium font-mono">{formatCurrency(item.amount)}</td>
                      <td className="py-1.5 pl-2">
                        <button onClick={() => removeItem(i)} className="text-muted hover:text-danger"><X size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={addItem} className="mt-3 text-xs text-accent hover:underline">+ Add line item</button>
          </div>

          {/* Notes */}
          <div className="notion-card">
            <h2 className="font-medium text-sm mb-2">Notes / Payment terms</h2>
            <Textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3}
              className="resize-none"
              placeholder="Payment due within 30 days. Thank you for your business!" />
          </div>
        </div>

        {/* Summary sidebar */}
        <div>
          <div className="notion-card sticky top-4">
            <h2 className="font-medium text-sm mb-4">Summary</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted">Total hours</span>
                <span className="font-medium font-mono">{hoursTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Subtotal</span>
                <span className="font-medium font-mono">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Tax ({form.tax_rate || 0}%)</span>
                <span className="font-medium font-mono">{formatCurrency(taxAmount)}</span>
              </div>
              <div className="border-t border-border pt-2 flex justify-between">
                <span className="font-semibold">Total</span>
                <span className="font-bold text-lg font-mono">{formatCurrency(total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
