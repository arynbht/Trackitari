import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Printer } from 'lucide-react';
import { publicInvoice } from '../utils/api.js';
import InvoiceView from '../components/invoice/InvoiceView.jsx';
import { fadeIn } from '../utils/motion.js';

export default function PublicInvoice() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    publicInvoice.get(token).then(setData).catch(err => setError(err.message));
  }, [token]);

  return (
    <div className="min-h-screen bg-notion-sidebar px-4 py-10">
      {error ? (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center mt-20">
          <p className="text-sm text-red-500">{error}</p>
        </motion.div>
      ) : !data ? (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center mt-20">
          <p className="text-sm text-notion-secondary">Loading…</p>
        </motion.div>
      ) : (
        <motion.div initial="hidden" animate="visible" variants={fadeIn}>
          <div className="max-w-3xl mx-auto mb-4 flex justify-end print:hidden">
            <button onClick={() => window.print()} className="btn-ghost text-sm flex items-center gap-1.5">
              <Printer size={16} /> Print / Save PDF
            </button>
          </div>
          <InvoiceView invoice={data.invoice} items={data.items} settings={data.settings} />
        </motion.div>
      )}
    </div>
  );
}
