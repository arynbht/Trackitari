import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { publicEstimate as publicEstimateApi } from '../utils/api.js';
import { formatCurrency, formatDate } from '../utils/formatters.js';
import { CheckCircle2, XCircle, Loader2, AlertCircle } from 'lucide-react';

export default function PublicEstimate() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, estimate: null, items: [], settings: null, error: null });
  const [acting, setActing] = useState(null);

  useEffect(() => {
    publicEstimateApi.get(token)
      .then(({ estimate, items, settings }) => setState({ loading: false, estimate, items, settings, error: null }))
      .catch(err => setState({ loading: false, estimate: null, items: [], settings: null, error: err.message || 'Estimate not found' }));
  }, [token]);

  async function handleAction(action) {
    setActing(action);
    try {
      const result = action === 'approve'
        ? await publicEstimateApi.approve(token)
        : await publicEstimateApi.decline(token);
      setState(s => ({ ...s, estimate: { ...s.estimate, status: result.status } }));
    } catch (err) {
      alert(err.error || err.message || 'Something went wrong');
    } finally {
      setActing(null);
    }
  }

  if (state.loading) return (
    <div className="min-h-screen flex items-center justify-center bg-notion-sidebar">
      <Loader2 size={24} className="animate-spin text-notion-secondary" />
    </div>
  );

  if (state.error) return (
    <div className="min-h-screen flex items-center justify-center bg-notion-sidebar p-4">
      <div className="bg-notion-bg border border-notion-border rounded-2xl p-8 max-w-md w-full text-center shadow-xl">
        <AlertCircle size={40} className="mx-auto mb-3 text-red-400" />
        <h1 className="text-xl font-serif font-bold text-notion-text mb-2">Estimate not found</h1>
        <p className="text-sm text-notion-secondary">{state.error}</p>
      </div>
    </div>
  );

  const { estimate, items, settings } = state;
  const businessName = settings?.business_name || 'InvoiceOS';
  const currency = settings?.currency || 'USD';
  const alreadyActed = estimate.status === 'Approved' || estimate.status === 'Declined';

  return (
    <div className="min-h-screen bg-notion-sidebar py-12 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="bg-notion-bg border border-notion-border rounded-2xl p-8 shadow-xl mb-6">
          <div className="flex items-start justify-between mb-6">
            <div>
              <p className="text-xs text-notion-secondary uppercase tracking-wider mb-1">Estimate from</p>
              <h1 className="text-2xl font-serif font-bold text-notion-text">{businessName}</h1>
            </div>
            <div className="text-right">
              <p className="text-xs text-notion-secondary mb-0.5">Estimate #</p>
              <p className="text-lg font-mono font-bold text-notion-text">{estimate.estimate_number}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-6 text-sm">
            {estimate.client_name && (
              <div>
                <p className="text-xs text-notion-secondary mb-0.5">For</p>
                <p className="font-medium text-notion-text">{estimate.client_name}</p>
                {estimate.client_address && <p className="text-xs text-notion-secondary whitespace-pre-line">{estimate.client_address}</p>}
              </div>
            )}
            <div>
              <p className="text-xs text-notion-secondary mb-0.5">Date</p>
              <p className="text-notion-text">{formatDate(estimate.date)}</p>
            </div>
            {estimate.valid_until && (
              <div>
                <p className="text-xs text-notion-secondary mb-0.5">Valid until</p>
                <p className="text-notion-text">{formatDate(estimate.valid_until)}</p>
              </div>
            )}
          </div>

          {/* Line items */}
          <div className="border border-notion-border rounded-xl overflow-hidden mb-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-notion-sidebar border-b border-notion-border">
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-notion-secondary uppercase tracking-wider">Description</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-notion-secondary uppercase tracking-wider">Hours</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-notion-secondary uppercase tracking-wider">Rate</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-notion-secondary uppercase tracking-wider">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i} className="border-b last:border-0 border-notion-border">
                    <td className="px-4 py-3 text-notion-text">{item.description || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono text-notion-secondary">{item.hours || 0}</td>
                    <td className="px-4 py-3 text-right font-mono text-notion-secondary">{formatCurrency(Number(item.rate))}</td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-notion-text">{formatCurrency(Number(item.amount))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-56 space-y-1.5 text-sm">
              <div className="flex justify-between text-notion-secondary">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(Number(estimate.subtotal))}</span>
              </div>
              {Number(estimate.tax_rate) > 0 && (
                <div className="flex justify-between text-notion-secondary">
                  <span>Tax ({estimate.tax_rate}%)</span>
                  <span className="font-mono">{formatCurrency(Number(estimate.tax_amount))}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-notion-text border-t border-notion-border pt-1.5">
                <span>Total</span>
                <span className="font-mono">{formatCurrency(Number(estimate.total))}</span>
              </div>
            </div>
          </div>

          {estimate.notes && (
            <div className="mt-6 p-4 bg-notion-sidebar border border-notion-border rounded-xl">
              <p className="text-xs text-notion-secondary mb-1">Notes</p>
              <p className="text-sm text-notion-text whitespace-pre-line">{estimate.notes}</p>
            </div>
          )}
        </div>

        {/* Action area */}
        <div className="bg-notion-bg border border-notion-border rounded-2xl p-6 shadow-xl text-center">
          {estimate.status === 'Approved' && (
            <div className="flex flex-col items-center gap-2">
              <CheckCircle2 size={36} className="text-emerald-500" />
              <p className="text-lg font-semibold text-notion-text">Estimate approved</p>
              <p className="text-sm text-notion-secondary">Thank you for your response. We'll be in touch soon.</p>
            </div>
          )}
          {estimate.status === 'Declined' && (
            <div className="flex flex-col items-center gap-2">
              <XCircle size={36} className="text-red-400" />
              <p className="text-lg font-semibold text-notion-text">Estimate declined</p>
              <p className="text-sm text-notion-secondary">We've received your response.</p>
            </div>
          )}
          {!alreadyActed && (
            <>
              <p className="text-sm text-notion-secondary mb-5">Please review the estimate above and let us know how you'd like to proceed.</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={() => handleAction('approve')}
                  disabled={!!acting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {acting === 'approve' ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  Approve estimate
                </button>
                <button
                  onClick={() => handleAction('decline')}
                  disabled={!!acting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 border border-red-300 text-red-600 hover:bg-red-50 text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {acting === 'decline' ? <Loader2 size={15} className="animate-spin" /> : <XCircle size={15} />}
                  Decline
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
