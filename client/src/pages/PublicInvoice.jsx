import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { publicInvoice } from '../utils/api.js';
import InvoiceView from '../components/invoice/InvoiceView.jsx';

export default function PublicInvoice() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    publicInvoice.get(token).then(setData).catch(err => setError(err.message));
  }, [token]);

  return (
    <div className="min-h-screen bg-notion-sidebar dark:bg-[#191919] px-4 py-10">
      {error ? (
        <div className="text-center mt-20">
          <p className="text-sm text-red-500">{error}</p>
        </div>
      ) : !data ? (
        <div className="text-center mt-20">
          <p className="text-sm text-notion-secondary dark:text-[#888886]">Loading…</p>
        </div>
      ) : (
        <>
          <div className="max-w-3xl mx-auto mb-4 flex justify-end print:hidden">
            <button onClick={() => window.print()} className="btn-ghost text-sm">🖨 Print / Save PDF</button>
          </div>
          <InvoiceView invoice={data.invoice} items={data.items} settings={data.settings} />
        </>
      )}
    </div>
  );
}
