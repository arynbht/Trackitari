import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext.jsx';
import { fadeIn, fadeUp, staggerContainer } from '../utils/motion.js';
import { ShieldCheck, ArrowRight, HelpCircle } from 'lucide-react';

export default function ViewerRedeem() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [redeemData, setRedeemData] = useState(null);

  useEffect(() => {
    fetch(`/api/auth/viewer-login/${token}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid link');
        setRedeemData(data);
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  function handleEnter() {
    if (redeemData) {
      login(redeemData.token, redeemData.role);
      navigate('/dashboard', { replace: true });
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-notion-bg p-4">
      {loading ? (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center">
          <p className="text-sm text-notion-secondary animate-pulse">Verifying workspace link…</p>
        </motion.div>
      ) : error ? (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center px-6 max-w-sm">
          <HelpCircle size={40} className="mx-auto mb-4 text-red-500 opacity-80" />
          <p className="text-sm font-semibold text-red-500 mb-2">{error}</p>
          <p className="text-xs text-notion-secondary">
            This link may have been revoked or is malformed. Ask the workspace owner for a new one.
          </p>
        </motion.div>
      ) : (
        <motion.div
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="max-w-md w-full bg-white dark:bg-notion-sidebar border border-notion-border rounded-2xl p-8 shadow-xl relative overflow-hidden"
        >
          {/* Decorative background glow */}
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-orange-500/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -left-8 -bottom-8 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

          <motion.div variants={fadeUp} className="flex justify-center mb-6">
            <div className="p-3 bg-orange-500/10 dark:bg-orange-500/20 text-orange-500 dark:text-orange-400 rounded-2xl">
              <ShieldCheck size={36} strokeWidth={1.5} />
            </div>
          </motion.div>

          <motion.div variants={fadeUp} className="text-center mb-8 relative z-10">
            <h1 className="text-2xl font-serif font-bold text-notion-text mb-2">
              Welcome to the Workspace Portal
            </h1>
            <p className="text-sm text-notion-secondary">
              You've been invited to view {redeemData.businessName || redeemData.ownerName || "our"} workspace.
            </p>
          </motion.div>

          <motion.div variants={fadeUp} className="space-y-4 mb-8 bg-notion-bg/50 dark:bg-black/10 border border-notion-border p-4 rounded-xl relative z-10">
            <div className="flex gap-3">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2 flex-shrink-0" />
              <p className="text-xs text-notion-secondary">
                Secure, guest-only read access to browse time logs and daily updates.
              </p>
            </div>
            <div className="flex gap-3">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2 flex-shrink-0" />
              <p className="text-xs text-notion-secondary">
                No password or registered user account required.
              </p>
            </div>
          </motion.div>

          <motion.div variants={fadeUp} className="relative z-10">
            <button
              onClick={handleEnter}
              className="w-full btn-primary py-3 px-4 rounded-xl flex items-center justify-center gap-2 group hover:scale-[1.02] transition-transform duration-200"
            >
              Enter Workspace <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}
