import { formatCurrency, formatDate } from '../../utils/formatters.js';

export default function InvoiceView({ invoice, items, settings }) {
  const currency = settings.currency_symbol || '$';
  const money = (c) => formatCurrency(c, currency);

  return (
    <div className="bg-white dark:bg-[#1e1e1e] border border-notion-border dark:border-[#2f2f2f] rounded-xl p-8 max-w-3xl mx-auto print:border-0 print:p-0 print:max-w-none">
      <div className="flex justify-between items-start mb-8 flex-wrap gap-4">
        <div>
          <h1 className="text-xl font-bold text-notion-text dark:text-[#e6e6e4]">
            {settings.your_name || settings.business_name || 'Your Business'}
          </h1>
          <div className="text-xs text-notion-secondary dark:text-[#888886] mt-1 space-y-0.5">
            {settings.address && <p>{settings.address}</p>}
            {settings.email && <p>{settings.email}</p>}
            {settings.phone && <p>{settings.phone}</p>}
          </div>
        </div>
        <div className="text-right">
          <h2 className="text-2xl font-bold text-notion-text dark:text-[#e6e6e4]">INVOICE</h2>
          <div className="text-xs text-notion-secondary dark:text-[#888886] mt-1 space-y-0.5">
            <p># {invoice.invoice_number}</p>
            <p>Date: {invoice.date_sent ? formatDate(invoice.date_sent) : 'Draft'}</p>
            <p>Due: {invoice.due_date ? formatDate(invoice.due_date) : '—'}</p>
            <p className="font-medium text-notion-text dark:text-[#e6e6e4]">{invoice.status}</p>
          </div>
        </div>
      </div>

      {invoice.client_name && (
        <div className="mb-6">
          <p className="text-xs font-semibold text-notion-secondary dark:text-[#888886] uppercase tracking-wide mb-1">Bill To</p>
          <p className="text-sm font-medium text-notion-text dark:text-[#e6e6e4]">{invoice.client_name}</p>
          {invoice.client_address && <p className="text-xs text-notion-secondary dark:text-[#888886]">{invoice.client_address}</p>}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm mb-6">
          <thead>
            <tr className="border-b border-notion-border dark:border-[#2f2f2f] text-xs text-notion-secondary dark:text-[#888886] uppercase">
              <th className="text-left py-2 pr-2">Date</th>
              <th className="text-left py-2 pr-2">Description</th>
              <th className="text-right py-2 pl-2 whitespace-nowrap">Hours</th>
              <th className="text-right py-2 pl-2 whitespace-nowrap">Rate</th>
              <th className="text-right py-2 pl-2 whitespace-nowrap">Amount</th>
            </tr>
          </thead>
          <tbody>
            {(items || []).map(item => (
              <tr key={item.id} className="border-b border-notion-border dark:border-[#2f2f2f]">
                <td className="py-2 pr-2 text-xs text-notion-secondary dark:text-[#888886] whitespace-nowrap">
                  {item.entry_date ? formatDate(item.entry_date) : '—'}
                </td>
                <td className="py-2 pr-2 text-notion-text dark:text-[#e6e6e4]">{item.description}</td>
                <td className="py-2 pl-2 text-right whitespace-nowrap">{parseFloat(item.hours || 0).toFixed(2)}</td>
                <td className="py-2 pl-2 text-right whitespace-nowrap">{money(item.rate)}</td>
                <td className="py-2 pl-2 text-right font-medium whitespace-nowrap">{money(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <div className="w-56 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-notion-secondary dark:text-[#888886]">Subtotal</span>
            <span>{money(invoice.subtotal)}</span>
          </div>
          {invoice.tax_rate > 0 && (
            <div className="flex justify-between">
              <span className="text-notion-secondary dark:text-[#888886]">Tax ({invoice.tax_rate}%)</span>
              <span>{money(invoice.tax_amount)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-notion-border dark:border-[#2f2f2f] pt-1.5 font-semibold text-base text-notion-text dark:text-[#e6e6e4]">
            <span>Total</span>
            <span>{money(invoice.total)}</span>
          </div>
          {invoice.paid > 0 && (
            <>
              <div className="flex justify-between text-green-600">
                <span>Paid</span>
                <span>{money(invoice.paid)}</span>
              </div>
              <div className="flex justify-between font-medium text-notion-text dark:text-[#e6e6e4]">
                <span>Balance</span>
                <span>{money(invoice.balance)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {invoice.notes && (
        <div className="mt-8 pt-4 border-t border-notion-border dark:border-[#2f2f2f] text-xs text-notion-secondary dark:text-[#888886] whitespace-pre-wrap">
          {invoice.notes}
        </div>
      )}
    </div>
  );
}
