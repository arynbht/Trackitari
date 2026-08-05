import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { publicEstimate as publicEstimateApi } from '../utils/api.js';
import { formatCurrency, formatDate } from '../utils/formatters.js';
import { CheckCircle2, XCircle, Loader2, AlertCircle, FileCheck, ShieldCheck, PenTool } from 'lucide-react';
import { Input } from '../components/ui/Input.jsx';

export default function PublicEstimate() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, estimate: null, items: [], settings: null, error: null });
  const [acting, setActing] = useState(null);
  const [showSignModal, setShowSignModal] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('');
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    publicEstimateApi.get(token)
      .then(({ estimate, items, settings }) => setState({ loading: false, estimate, items, settings, error: null }))
      .catch(err => setState({ loading: false, estimate: null, items: [], settings: null, error: err.message || 'Estimate not found' }));
  }, [token]);

  async function handleApprove(e) {
    e.preventDefault();
    if (!signerName.trim() || !agreed) return;
    setActing('approve');
    try {
      const formattedSigner = signerTitle.trim() ? `${signerName.trim()} (${signerTitle.trim()})` : signerName.trim();
      const result = await publicEstimateApi.approve(token, formattedSigner);
      setState(s => ({
        ...s,
        estimate: {
          ...s.estimate,
          status: result.status,
          signer_name: result.signer_name || formattedSigner,
          signed_at: result.signed_at || new Date().toISOString(),
        },
      }));
      setShowSignModal(false);
    } catch (err) {
      alert(err.error || err.message || 'Something went wrong');
    } finally {
      setActing(null);
    }
  }

  async function handleDecline() {
    if (!confirm('Are you sure you want to decline this estimate?')) return;
    setActing('decline');
    try {
      const result = await publicEstimateApi.decline(token);
      setState(s => ({ ...s, estimate: { ...s.estimate, status: result.status } }));
    } catch (err) {
      alert(err.error || err.message || 'Something went wrong');
    } finally {
      setActing(null);
    }
  }

  if (state.loading) return (
    <div className="min-h-screen flex items-center justify-center bg-surface2">
      <Loader2 size={24} className="animate-spin text-muted" />
    </div>
  );

  if (state.error) return (
    <div className="min-h-screen flex items-center justify-center bg-surface2 p-4">
      <div className="bg-canvas border border-border rounded-lg p-8 max-w-md w-full text-center shadow-modal">
        <AlertCircle size={40} className="mx-auto mb-3 text-danger" />
        <h1 className="text-xl font-serif font-bold text-ink mb-2">Estimate not found</h1>
        <p className="text-sm text-muted">{state.error}</p>
      </div>
    </div>
  );

  const { estimate, items, settings } = state;
  const businessName = settings?.business_name || 'InvoiceOS';
  const alreadyActed = estimate.status === 'Approved' || estimate.status === 'Declined';

  return (
    <div className="min-h-screen bg-surface2 py-12 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="bg-canvas border border-border rounded-lg p-8 shadow-modal mb-6">
          <div className="flex items-start justify-between mb-6">
            <div>
              <p className="text-xs text-muted uppercase tracking-wider mb-1">Estimate from</p>
              <h1 className="text-2xl font-serif font-bold text-ink">{businessName}</h1>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted mb-0.5">Estimate #</p>
              <p className="text-lg font-mono font-bold text-ink">{estimate.estimate_number}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-6 text-sm">
            {estimate.client_name && (
              <div>
                <p className="text-xs text-muted mb-0.5">For</p>
                <p className="font-medium text-ink">{estimate.client_name}</p>
                {estimate.client_address && <p className="text-xs text-muted whitespace-pre-line">{estimate.client_address}</p>}
              </div>
            )}
            <div>
              <p className="text-xs text-muted mb-0.5">Date</p>
              <p className="text-ink">{formatDate(estimate.date)}</p>
            </div>
            {estimate.valid_until && (
              <div>
                <p className="text-xs text-muted mb-0.5">Valid until</p>
                <p className="text-ink">{formatDate(estimate.valid_until)}</p>
              </div>
            )}
          </div>

          {/* Line items */}
          <div className="border border-border rounded-lg overflow-hidden mb-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-surface2 border-b border-border">
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted uppercase tracking-wider">Description</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted uppercase tracking-wider">Hours</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted uppercase tracking-wider">Rate</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted uppercase tracking-wider">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i} className="border-b last:border-0 border-border">
                    <td className="px-4 py-3 text-ink">{item.description || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono text-muted">{item.hours || 0}</td>
                    <td className="px-4 py-3 text-right font-mono text-muted">{formatCurrency(Number(item.rate))}</td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-ink">{formatCurrency(Number(item.amount))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-56 space-y-1.5 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(Number(estimate.subtotal))}</span>
              </div>
              {Number(estimate.tax_rate) > 0 && (
                <div className="flex justify-between text-muted">
                  <span>Tax ({estimate.tax_rate}%)</span>
                  <span className="font-mono">{formatCurrency(Number(estimate.tax_amount))}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-ink border-t border-border pt-1.5">
                <span>Total</span>
                <span className="font-mono">{formatCurrency(Number(estimate.total))}</span>
              </div>
            </div>
          </div>

          {estimate.notes && (
            <div className="mt-6 p-4 bg-surface2 border border-border rounded-md">
              <p className="text-xs text-muted mb-1">Notes</p>
              <p className="text-sm text-ink whitespace-pre-line">{estimate.notes}</p>
            </div>
          )}
        </div>

        {/* Action & E-Signature Area */}
        <div className="bg-canvas border border-border rounded-lg p-6 shadow-modal text-center">
          {estimate.status === 'Approved' && (
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-success/10 text-success flex items-center justify-center">
                <ShieldCheck size={28} />
              </div>
              <div>
                <p className="text-lg font-serif font-bold text-ink">Digitally Signed &amp; Approved</p>
                <p className="text-xs text-muted mt-0.5">This proposal has been accepted and verified.</p>
              </div>

              {estimate.signer_name && (
                <div className="mt-3 p-4 bg-success/5 border border-success/20 rounded-lg text-left w-full max-w-md">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-success flex items-center gap-1">
                      <FileCheck size={13} /> Verified Digital Signature
                    </span>
                    <span className="text-[10px] font-mono text-muted">E-SIGN ACT COMPLIANT</span>
                  </div>
                  <p className="font-serif italic text-xl text-ink border-b border-success/20 pb-2 mb-2 select-all">
                    {estimate.signer_name}
                  </p>
                  <div className="flex justify-between text-xs text-muted">
                    <span>Signer: {estimate.signer_name}</span>
                    <span>Date: {estimate.signed_at ? new Date(estimate.signed_at).toLocaleString() : 'Just now'}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {estimate.status === 'Declined' && (
            <div className="flex flex-col items-center gap-2">
              <XCircle size={36} className="text-danger" />
              <p className="text-lg font-semibold text-ink">Estimate declined</p>
              <p className="text-sm text-muted">We've received your response.</p>
            </div>
          )}

          {!alreadyActed && (
            <>
              <p className="text-sm text-muted mb-5">Please review the estimate above and click below to digitally sign and accept this proposal.</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={() => setShowSignModal(true)}
                  disabled={!!acting}
                  className="btn btn-primary px-6 py-2.5"
                >
                  <PenTool size={15} />
                  Sign &amp; Accept Estimate
                </button>
                <button
                  onClick={handleDecline}
                  disabled={!!acting}
                  className="btn btn-ghost px-5 py-2.5 text-danger hover:text-danger"
                >
                  {acting === 'decline' ? <Loader2 size={15} className="animate-spin" /> : <XCircle size={15} />}
                  Decline
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Digital E-Signature Modal */}
      {showSignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-surface border border-border rounded-lg p-6 w-full max-w-md shadow-modal">
            <h2 className="text-lg font-serif font-bold text-ink mb-1 flex items-center gap-2">
              <PenTool size={18} className="text-accent" /> Digital E-Signature
            </h2>
            <p className="text-xs text-muted mb-4">
              Enter your name below to generate a binding digital signature accepting estimate #{estimate.estimate_number} ({formatCurrency(Number(estimate.total))}).
            </p>

            <form onSubmit={handleApprove} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Full Legal Name *</label>
                <Input
                  type="text"
                  required
                  placeholder="e.g. Sarah Jenkins"
                  value={signerName}
                  onChange={e => setSignerName(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Title / Role (Optional)</label>
                <Input
                  type="text"
                  placeholder="e.g. Managing Director"
                  value={signerTitle}
                  onChange={e => setSignerTitle(e.target.value)}
                />
              </div>

              {signerName.trim() && (
                <div className="p-3 bg-canvas border border-border rounded-md">
                  <p className="text-[10px] uppercase font-bold text-muted mb-1">Signature Preview</p>
                  <p className="font-serif italic text-2xl text-accent">
                    {signerName.trim()}
                  </p>
                </div>
              )}

              <label className="flex items-start gap-2 text-xs text-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  required
                  checked={agreed}
                  onChange={e => setAgreed(e.target.checked)}
                  className="mt-0.5 rounded-sm"
                />
                <span>I confirm that I am authorized to sign and accept this estimate of {formatCurrency(Number(estimate.total))}.</span>
              </label>

              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowSignModal(false)} className="btn btn-ghost flex-1">Cancel</button>
                <button type="submit" disabled={!signerName.trim() || !agreed || !!acting} className="btn btn-primary flex-1 disabled:opacity-50">
                  {acting === 'approve' ? <Loader2 size={15} className="animate-spin" /> : 'Confirm & Sign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
