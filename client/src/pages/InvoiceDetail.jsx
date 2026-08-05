import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Printer, Link2, CreditCard, Plus, Trash2 } from 'lucide-react';
import { invoices as invoicesApi, settings as settingsApi, payments as paymentsApi, stripe as stripeApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import InvoiceView from '../components/invoice/InvoiceView.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp } from '../utils/motion.js';
import { formatCurrency, formatDate } from '../utils/formatters.js';
import { Input, Label } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';

function PaymentRow({ payment, onDelete }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border last:border-0">
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted">{formatDate(payment.payment_date)}</span>
        <span className="font-medium text-ink font-mono">{formatCurrency(payment.amount)}</span>
        <span className="text-xs text-muted px-1.5 py-0.5 rounded-sm bg-surface2">{payment.method}</span>
        {payment.notes && <span className="text-muted hidden sm:block">{payment.notes}</span>}
      </div>
      <button onClick={() => onDelete(payment.id)} className="p-1 text-muted hover:text-danger rounded-sm"><Trash2 size={13} /></button>
    </div>
  );
}

function AddPaymentForm({ invoiceId, balance, onSaved }) {
  const [form, setForm] = useState({
    amount: (balance / 100).toFixed(2),
    payment_date: new Date().toISOString().split('T')[0],
    method: 'Manual',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await paymentsApi.create({ invoice_id: invoiceId, ...form, amount: parseFloat(form.amount) });
      toast('Payment recorded');
      onSaved();
    } catch (err) {
      toast(err.error || 'Error recording payment', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 items-end mt-3 p-3 rounded-md bg-surface2">
      <div>
        <Label>Amount</Label>
        <Input size="sm" type="number" step="0.01" min="0.01" value={form.amount}
          onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
          className="w-28" required />
      </div>
      <div>
        <Label>Date</Label>
        <Input size="sm" type="date" value={form.payment_date}
          onChange={e => setForm(f => ({ ...f, payment_date: e.target.value }))}
          required />
      </div>
      <div>
        <Label>Method</Label>
        <Select size="sm" value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))}>
          {['Manual', 'Bank transfer', 'Check', 'Cash', 'Stripe', 'PayPal', 'Other'].map(m => <option key={m}>{m}</option>)}
        </Select>
      </div>
      <div className="flex-1 min-w-32">
        <Label>Notes</Label>
        <Input size="sm" type="text" value={form.notes}
          onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
          className="w-full" placeholder="Optional" />
      </div>
      <button type="submit" disabled={saving} className="btn btn-primary text-sm py-1.5">{saving ? 'Saving…' : 'Record'}</button>
    </form>
  );
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();

  const [invoice, setInvoice] = useState(null);
  const [settings, setSettings] = useState({});
  const [invoicePayments, setInvoicePayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [stripeLoading, setStripeLoading] = useState(false);

  useEffect(() => {
    if (searchParams.get('payment') === 'success') toast('Payment received — thank you!');
    if (searchParams.get('payment') === 'cancelled') toast('Payment cancelled', 'error');
  }, []);

  async function reload() {
    const [inv, s, pmts] = await Promise.all([
      invoicesApi.get(id),
      settingsApi.get(),
      paymentsApi.list(id),
    ]);
    setInvoice(inv);
    setSettings(s);
    setInvoicePayments(pmts);
    setLoading(false);
  }

  useEffect(() => { reload(); }, [id]);

  async function handleGenerateLink() {
    setBusy(true);
    try {
      const { token } = await invoicesApi.generateShareLink(id);
      setInvoice(i => ({ ...i, share_token: token }));
      await navigator.clipboard.writeText(`${window.location.origin}/invoice/${token}`);
      toast('Share link copied to clipboard');
    } catch {
      toast('Error creating share link', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyLink() {
    await navigator.clipboard.writeText(`${window.location.origin}/invoice/${invoice.share_token}`);
    toast('Share link copied to clipboard');
  }

  async function handleRevokeLink() {
    setBusy(true);
    try {
      await invoicesApi.revokeShareLink(id);
      setInvoice(i => ({ ...i, share_token: null }));
      toast('Share link revoked');
    } catch {
      toast('Error revoking share link', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePayment(paymentId) {
    if (!confirm('Remove this payment?')) return;
    await paymentsApi.delete(paymentId);
    await reload();
    toast('Payment removed');
  }

  async function handleStripeCheckout() {
    setStripeLoading(true);
    try {
      const { url } = await stripeApi.createCheckout(id);
      window.location.href = url;
    } catch (err) {
      toast(err.error || 'Stripe not configured — add STRIPE_SECRET_KEY to your environment', 'error');
      setStripeLoading(false);
    }
  }

  if (loading) return <div className="text-muted animate-pulse">Loading…</div>;

  const balance = Number(invoice.balance);
  const isPaid = invoice.status === 'Paid' || balance <= 0;

  return (
    <div>
      <div className="print:hidden">
        <Breadcrumb items={[{ label: 'Invoices', to: '/invoices' }, { label: invoice.invoice_number }]} />
        <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
          <h1 className="page-title">{invoice.invoice_number}</h1>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => window.print()} className="btn btn-ghost text-sm"><Printer size={14} /> Print / Save PDF</button>
            {invoice.share_token ? (
              <>
                <button onClick={handleCopyLink} className="btn btn-ghost text-sm"><Link2 size={14} /> Copy link</button>
                <button onClick={handleRevokeLink} disabled={busy} className="text-sm text-danger hover:text-danger px-3">Revoke link</button>
              </>
            ) : (
              <button onClick={handleGenerateLink} disabled={busy} className="btn btn-ghost text-sm">
                {busy ? 'Generating…' : <><Link2 size={14} /> Create share link</>}
              </button>
            )}
            {!isPaid && (
              <button onClick={handleStripeCheckout} disabled={stripeLoading} className="btn btn-primary text-sm">
                <CreditCard size={14} /> {stripeLoading ? 'Redirecting…' : 'Pay with Stripe'}
              </button>
            )}
            <Link to={`/invoices/${id}/edit`} className="btn btn-ghost text-sm">Edit</Link>
          </div>
        </div>
      </div>

      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="space-y-6">
        <InvoiceView invoice={invoice} items={invoice.items} settings={settings} />

        {/* Payments panel */}
        <div className="notion-card print:hidden">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-serif font-semibold text-ink">Payments</h2>
            {!isPaid && (
              <button onClick={() => setShowPaymentForm(v => !v)} className="btn btn-ghost text-xs">
                <Plus size={13} /> Record payment
              </button>
            )}
          </div>

          {invoicePayments.length === 0 && !showPaymentForm && (
            <p className="text-sm text-muted">No payments recorded yet.</p>
          )}

          {invoicePayments.map(p => (
            <PaymentRow key={p.id} payment={p} onDelete={handleDeletePayment} />
          ))}

          {invoicePayments.length > 0 && (
            <div className="flex justify-between text-sm font-medium mt-2 pt-2 border-t border-border">
              <span className="text-muted">Total paid</span>
              <span className="text-success font-mono">{formatCurrency(Number(invoice.paid))}</span>
            </div>
          )}

          {showPaymentForm && (
            <AddPaymentForm
              invoiceId={Number(id)}
              balance={balance}
              onSaved={() => { setShowPaymentForm(false); reload(); }}
            />
          )}
        </div>
      </motion.div>
    </div>
  );
}
