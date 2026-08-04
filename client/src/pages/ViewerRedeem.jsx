import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext.jsx';
import { fadeIn, fadeUp, staggerContainer } from '../utils/motion.js';
import { ShieldCheck, ArrowRight, HelpCircle, Lock, Eye, EyeOff } from 'lucide-react';

export default function ViewerRedeem() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { login, auth } = useAuth();

  // If already logged in as admin, don't let a viewer link overwrite the session.
  if (auth?.role === 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-notion-bg p-4">
        <div className="max-w-sm text-center px-6">
          <ShieldCheck size={40} className="mx-auto mb-4 text-notion-accent opacity-80" />
          <h1 className="text-lg font-serif font-semibold text-notion-text mb-2">You're already signed in</h1>
          <p className="text-sm text-notion-secondary mb-4">
            You're logged in as an admin. Opening this viewer link in the same browser would overwrite your session.
            Open it in a private/incognito window instead.
          </p>
          <button onClick={() => navigate('/dashboard')} className="btn-primary">Back to Dashboard</button>
        </div>
      </div>
    );
  }

  const [state, setState] = useState('loading'); // loading | open | password | error
  const [redeemData, setRedeemData] = useState(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch(`/api/auth/viewer-login/${token}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid link');
        setRedeemData(data);
        setState(data.requiresPassword ? 'password' : 'open');
      })
      .catch(err => { setError(err.message); setState('error'); });
  }, [token]);

  function handleEnter() {
    login(redeemData.token, redeemData.role);
    navigate('/dashboard', { replace: true });
  }

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/auth/viewer-login/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Incorrect password');
      setRedeemData(data);
      setState('open');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const workspaceName = redeemData
    ? (redeemData.businessName || redeemData.ownerName || redeemData.linkName || 'this')
    : 'this';

  const inputCls = 'w-full px-3 py-2.5 text-sm border border-notion-border rounded-xl bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent placeholder:text-notion-secondary/50';

  return (
    <div className="min-h-screen flex items-center justify-center bg-notion-bg p-4">
      {state === 'loading' && (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center">
          <p className="text-sm text-notion-secondary animate-pulse">Verifying workspace link…</p>
        </motion.div>
      )}

      {state === 'error' && (
        <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center px-6 max-w-sm">
          <HelpCircle size={40} className="mx-auto mb-4 text-red-500 opacity-80" />
          <p className="text-sm font-semibold text-red-500 mb-2">{error}</p>
          <p className="text-xs text-notion-secondary">
            This link may have been revoked or is malformed. Ask the workspace owner for a new one.
          </p>
        </motion.div>
      )}

      {(state === 'open' || state === 'password') && (
        <motion.div
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="max-w-md w-full bg-white dark:bg-notion-sidebar border border-notion-border rounded-2xl p-8 shadow-xl relative overflow-hidden"
        >
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-orange-500/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -left-8 -bottom-8 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

          <motion.div variants={fadeUp} className="flex justify-center mb-6">
            <div className={`p-3 rounded-2xl ${state === 'password' ? 'bg-amber-500/10 dark:bg-amber-500/20 text-amber-500 dark:text-amber-400' : 'bg-orange-500/10 dark:bg-orange-500/20 text-orange-500 dark:text-orange-400'}`}>
              {state === 'password' ? <Lock size={36} strokeWidth={1.5} /> : <ShieldCheck size={36} strokeWidth={1.5} />}
            </div>
          </motion.div>

          <motion.div variants={fadeUp} className="text-center mb-6 relative z-10">
            <h1 className="text-2xl font-serif font-bold text-notion-text mb-2">
              {state === 'password' ? 'Password Required' : 'Welcome to the Workspace Portal'}
            </h1>
            <p className="text-sm text-notion-secondary">
              {state === 'password'
                ? `This workspace link is password-protected. Enter the password provided by the workspace owner.`
                : `You've been invited to view ${workspaceName}'s workspace.`}
            </p>
          </motion.div>

          {state === 'password' && (
            <motion.form variants={fadeUp} onSubmit={handlePasswordSubmit} className="space-y-4 mb-6 relative z-10">
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter password…"
                  required
                  autoFocus
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(s => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-notion-secondary hover:text-notion-text"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {error && <p className="text-xs text-red-500 text-center">{error}</p>}
              <button
                type="submit"
                disabled={submitting || !password}
                className="w-full btn-primary py-3 px-4 rounded-xl flex items-center justify-center gap-2 group hover:scale-[1.02] transition-transform duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? 'Verifying…' : <>Unlock Workspace <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" /></>}
              </button>
            </motion.form>
          )}

          {state === 'open' && (
            <>
              <motion.div variants={fadeUp} className="space-y-4 mb-8 bg-notion-bg/50 dark:bg-black/10 border border-notion-border p-4 rounded-xl relative z-10">
                <div className="flex gap-3">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2 flex-shrink-0" />
                  <p className="text-xs text-notion-secondary">Secure, guest-only read access to browse time logs and daily updates.</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2 flex-shrink-0" />
                  <p className="text-xs text-notion-secondary">No registered account required to view this workspace.</p>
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
            </>
          )}
        </motion.div>
      )}
    </div>
  );
}
