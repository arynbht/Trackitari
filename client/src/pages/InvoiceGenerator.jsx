import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { invoices as invoicesApi, clients as clientsApi, timeEntries as timeEntriesApi } from '../utils/api.js';
import { formatCurrency, formatDate, todayISO } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';

const emptyItem = () => ({ description: '', hours: '', rate: '', amount: 0 });

export default function InvoiceGenerator() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const isEdit = !!id;

  const [clients, setClients] = useState([]);
  const [uninvoicedEntries, setUninvoicedEntries] = useState([]);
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
    if (!form.client_id) { setUninvoicedEntries([]); return; }
    timeEntriesApi.list({
      client_id: form.client_id,
      status: 'Uninvoiced',
      ...(entryRange.from ? { date_from: entryRange.from } : {}),
      ...(entryRange.to ? { date_to: entryRange.to } : {}),
    }).then(res => setUninvoicedEntries(res.entries));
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
    set('items', [...form.items.filter(i => i.description || i.hours), newItem]);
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

  const inputCls = 'w-full px-2 py-1.5 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-md bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent';

  if (loading) return <div className="text-notion-secondary dark:text-[#888886] animate-pulse">Loading…</div>;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Invoices', to: '/invoices' }, { label: isEdit ? 'Edit Invoice' : 'New Invoice' }]} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">{isEdit ? 'Edit Invoice' : 'New Invoice'}</h1>
        <div className="flex gap-2">
          <button onClick={() => navigate('/invoices')} className="btn-ghost">Cancel</button>
          <button onClick={() => handleSave(false)} disabled={saving} className="btn-ghost">
            {saving ? 'Saving…' : 'Save draft'}
          </button>
          <button onClick={() => handleSave(true)} disabled={saving} className="btn-primary">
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
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Client</label>
                <select value={form.client_id} onChange={e => set('client_id', e.target.value)} className={inputCls}>
                  <option value="">Select client…</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Invoice number</label>
                <input value={form.invoice_number} onChange={e => set('invoice_number', e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Date sent</label>
                <input type="date" value={form.date_sent} onChange={e => set('date_sent', e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Due date</label>
                <input type="date" value={form.due_date} onChange={e => set('due_date', e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Status</label>
                <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
                  {['Draft', 'Sent', 'Paid', 'Overdue'].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Tax rate (%)</label>
                <input type="number" step="0.1" min="0" value={form.tax_rate} onChange={e => set('tax_rate', e.target.value)} className={inputCls} placeholder="0" />
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="notion-card">
            <h2 className="font-medium text-sm mb-3">Line items</h2>

            {/* Pull from uninvoiced entries, optionally scoped to a date range */}
            {form.client_id && (
              <div className="mb-4 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    Uninvoiced entries for this client
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={entryRange.from}
                      onChange={e => setEntryRange(r => ({ ...r, from: e.target.value }))}
                      className="text-xs px-2 py-1 border border-blue-200 dark:border-blue-800 rounded bg-white dark:bg-[#1e1e1e] text-notion-text dark:text-[#e6e6e4]"
                    />
                    <span className="text-xs text-blue-700 dark:text-blue-400">to</span>
                    <input
                      type="date"
                      value={entryRange.to}
                      onChange={e => setEntryRange(r => ({ ...r, to: e.target.value }))}
                      className="text-xs px-2 py-1 border border-blue-200 dark:border-blue-800 rounded bg-white dark:bg-[#1e1e1e] text-notion-text dark:text-[#e6e6e4]"
                    />
                    {(entryRange.from || entryRange.to) && (
                      <button onClick={() => setEntryRange({ from: '', to: '' })} className="text-xs text-blue-700 dark:text-blue-400 hover:underline">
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
                          className="w-full text-left text-xs px-2 py-1 rounded hover:bg-blue-100 dark:hover:bg-blue-900/30 flex items-center justify-between text-blue-700 dark:text-blue-400">
                          <span>{formatDate(e.date)} — {e.task || e.project || 'Work'}</span>
                          <span>{e.hours} hrs · {formatCurrency(e.amount)}</span>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => uninvoicedEntries.forEach(pullTimeEntry)}
                      className="mt-2 text-xs text-blue-700 dark:text-blue-400 hover:underline">
                      + Add all {uninvoicedEntries.length} entries
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-blue-700/70 dark:text-blue-400/70">
                    No uninvoiced entries {(entryRange.from || entryRange.to) ? 'in this range.' : 'for this client.'}
                  </p>
                )}
              </div>
            )}

            {/* Items table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-notion-border dark:border-[#2f2f2f]">
                    <th className="text-left text-xs font-medium text-notion-secondary py-1 pb-2">Description</th>
                    <th className="text-right text-xs font-medium text-notion-secondary py-1 pb-2 w-20">Hours</th>
                    <th className="text-right text-xs font-medium text-notion-secondary py-1 pb-2 w-24">Rate</th>
                    <th className="text-right text-xs font-medium text-notion-secondary py-1 pb-2 w-24">Amount</th>
                    <th className="w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {form.items.map((item, i) => (
                    <tr key={i} className="border-b border-notion-border dark:border-[#2f2f2f]">
                      <td className="py-1.5 pr-2">
                        <input value={item.description} onChange={e => updateItem(i, 'description', e.target.value)}
                          placeholder="Task or service description"
                          className="w-full text-sm bg-transparent border-0 outline-none focus:ring-0 text-notion-text dark:text-[#e6e6e4] placeholder-notion-secondary" />
                      </td>
                      <td className="py-1.5 px-1">
                        <input type="number" step="0.25" min="0" value={item.hours}
                          onChange={e => updateItem(i, 'hours', e.target.value)}
                          className="w-full text-sm text-right bg-transparent border-0 outline-none focus:ring-0 text-notion-text dark:text-[#e6e6e4]" />
                      </td>
                      <td className="py-1.5 px-1">
                        <input type="number" step="0.01" min="0" value={item.rate}
                          onChange={e => updateItem(i, 'rate', e.target.value)}
                          placeholder="0.00"
                          className="w-full text-sm text-right bg-transparent border-0 outline-none focus:ring-0 text-notion-text dark:text-[#e6e6e4]" />
                      </td>
                      <td className="py-1.5 pl-1 text-right text-sm font-medium">{formatCurrency(item.amount)}</td>
                      <td className="py-1.5 pl-2">
                        <button onClick={() => removeItem(i)} className="text-notion-secondary hover:text-red-500 text-xs">✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={addItem} className="mt-3 text-xs text-notion-accent hover:underline">+ Add line item</button>
          </div>

          {/* Notes */}
          <div className="notion-card">
            <h2 className="font-medium text-sm mb-2">Notes / Payment terms</h2>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3}
              className={inputCls + ' resize-none'}
              placeholder="Payment due within 30 days. Thank you for your business!" />
          </div>
        </div>

        {/* Summary sidebar */}
        <div>
          <div className="notion-card sticky top-4">
            <h2 className="font-medium text-sm mb-4">Summary</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-notion-secondary dark:text-[#888886]">Total hours</span>
                <span className="font-medium">{hoursTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-notion-secondary dark:text-[#888886]">Subtotal</span>
                <span className="font-medium">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-notion-secondary dark:text-[#888886]">Tax ({form.tax_rate || 0}%)</span>
                <span className="font-medium">{formatCurrency(taxAmount)}</span>
              </div>
              <div className="border-t border-notion-border dark:border-[#2f2f2f] pt-2 flex justify-between">
                <span className="font-semibold">Total</span>
                <span className="font-bold text-lg">{formatCurrency(total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
