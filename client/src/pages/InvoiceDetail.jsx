import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Printer, Link2 } from 'lucide-react';
import { invoices as invoicesApi, settings as settingsApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import InvoiceView from '../components/invoice/InvoiceView.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp } from '../utils/motion.js';

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [invoice, setInvoice] = useState(null);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([invoicesApi.get(id), settingsApi.get()]).then(([inv, s]) => {
      setInvoice(inv);
      setSettings(s);
      setLoading(false);
    });
  }, [id]);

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

  if (loading) return <div className="text-notion-secondary animate-pulse">Loading…</div>;

  return (
    <div>
      <div className="print:hidden">
        <Breadcrumb items={[{ label: 'Invoices', to: '/invoices' }, { label: invoice.invoice_number }]} />
        <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
          <h1 className="page-title">{invoice.invoice_number}</h1>
          <div className="flex items-center gap-2">
            <button onClick={() => window.print()} className="btn-ghost text-sm"><Printer size={14} /> Print / Save PDF</button>
            {invoice.share_token ? (
              <>
                <button onClick={handleCopyLink} className="btn-ghost text-sm"><Link2 size={14} /> Copy link</button>
                <button onClick={handleRevokeLink} disabled={busy} className="text-sm text-red-500 hover:text-red-600 px-3">Revoke link</button>
              </>
            ) : (
              <button onClick={handleGenerateLink} disabled={busy} className="btn-ghost text-sm">
                {busy ? 'Generating…' : <><Link2 size={14} /> Create share link</>}
              </button>
            )}
            <Link to={`/invoices/${id}/edit`} className="btn-primary text-sm">Edit</Link>
          </div>
        </div>
      </div>

      <motion.div initial="hidden" animate="visible" variants={fadeUp}>
        <InvoiceView invoice={invoice} items={invoice.items} settings={settings} />
      </motion.div>
    </div>
  );
}
