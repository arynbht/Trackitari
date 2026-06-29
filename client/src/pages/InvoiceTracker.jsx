import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { invoices as invoicesApi } from '../utils/api.js';
import { formatCurrency, formatDate, statusColor } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';

export default function InvoiceTracker() {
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
      <div className="flex items-center justify-between mb-6">
        <h1 className="page-title">Invoices</h1>
        <Link to="/invoices/new" className="btn-primary">+ Generate invoice</Link>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="notion-card">
          <p className="text-xs text-notion-secondary dark:text-[#888886] mb-1">Total billed</p>
          <p className="text-xl font-bold">{formatCurrency(totals.total)}</p>
        </div>
        <div className="notion-card">
          <p className="text-xs text-notion-secondary dark:text-[#888886] mb-1">Total paid</p>
          <p className="text-xl font-bold text-green-600">{formatCurrency(totals.paid)}</p>
        </div>
        <div className="notion-card">
          <p className="text-xs text-notion-secondary dark:text-[#888886] mb-1">Outstanding</p>
          <p className="text-xl font-bold text-amber-600">{formatCurrency(totals.balance)}</p>
        </div>
      </div>

      <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-x-auto">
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
            {loading && <tr><td colSpan={10} className="text-center py-8 text-notion-secondary dark:text-[#888886]">Loading…</td></tr>}
            {!loading && invoiceList.length === 0 && (
              <tr><td colSpan={10} className="text-center py-8 text-notion-secondary dark:text-[#888886]">No invoices yet.</td></tr>
            )}
            {invoiceList.map(inv => (
              <tr key={inv.id} className={`group ${inv.status === 'Overdue' ? 'bg-amber-50/50 dark:bg-amber-900/10' : ''}`}>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <Link to={`/invoices/${inv.id}/view`} className="font-medium text-notion-accent hover:underline">
                    {inv.invoice_number}
                  </Link>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{inv.client_name || '—'}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{formatDate(inv.date_sent)}</td>
                <td className={`py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm ${inv.status === 'Overdue' ? 'text-amber-600 font-medium' : ''}`}>
                  {formatDate(inv.due_date)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm">{inv.hours_billed?.toFixed(2)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm font-medium">{formatCurrency(inv.total)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm text-green-600">{formatCurrency(inv.paid)}</td>
                <td className={`py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm ${inv.balance > 0 ? 'text-amber-600 font-medium' : ''}`}>
                  {formatCurrency(inv.balance)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <select
                    value={inv.status}
                    onChange={e => handleStatusChange(inv.id, e.target.value)}
                    className={`text-xs px-1.5 py-0.5 rounded border-0 font-medium cursor-pointer ${statusColor(inv.status)} bg-transparent`}
                  >
                    {['Draft', 'Sent', 'Paid', 'Overdue'].map(s => <option key={s}>{s}</option>)}
                  </select>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <div className="row-actions flex gap-1">
                    <Link to={`/invoices/${inv.id}/view`}
                      className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="View">👁</Link>
                    <button onClick={() => handleCopyLink(inv)}
                      className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Copy share link">🔗</button>
                    <Link to={`/invoices/${inv.id}/edit`}
                      className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Edit">✏</Link>
                    <button onClick={() => handleDelete(inv.id)}
                      className="p-1 text-xs text-notion-secondary hover:text-red-500" title="Delete">✕</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
