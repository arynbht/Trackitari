import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { team as teamApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  UserPlus, Users, CheckCircle2, XCircle, Key,
  Copy, Check, Mail, AlertCircle, Shield, Upload,
} from 'lucide-react';

function initials(name, email) {
  const n = (name || email || '?').trim();
  const parts = n.split(' ').filter(Boolean);
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : n.slice(0, 2).toUpperCase();
}

function StatusBadge({ active }) {
  return active
    ? <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={11} /> Active</span>
    : <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"><XCircle size={11} /> Inactive</span>;
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <button onClick={copy} className="ml-2 p-1 rounded hover:bg-notion-hover text-notion-secondary hover:text-notion-text transition-colors" title="Copy">
      {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
    </button>
  );
}

const EMPTY_FORM = { name: '', email: '', employee_type: 'employee', weekly_capacity_hours: 40, timezone: 'UTC' };

export default function Team() {
  const { auth } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState(EMPTY_FORM);
  const [inviteResult, setInviteResult] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState('');
  const [resetResult, setResetResult] = useState(null);
  const [bulkResults, setBulkResults] = useState(null);
  const [bulkImporting, setBulkImporting] = useState(false);
  const csvRef = useRef(null);

  useEffect(() => {
    teamApi.list()
      .then(rows => setMembers(rows))
      .catch(() => setError('Failed to load team'))
      .finally(() => setLoading(false));
  }, []);

  async function handleInvite(e) {
    e.preventDefault();
    setInviting(true);
    setError('');
    try {
      const result = await teamApi.invite({
        ...inviteForm,
        weekly_capacity_hours: Number(inviteForm.weekly_capacity_hours),
      });
      setMembers(prev => [...prev, result]);
      setInviteResult(result);
      setInviteForm(EMPTY_FORM);
    } catch (err) {
      setError(err.error || 'Failed to invite member');
    } finally {
      setInviting(false);
    }
  }

  async function handleBulkCSV(e) {
    const file = e.target.files[0];
    if (!file) return;
    setBulkImporting(true);
    setError('');
    try {
      const text = await file.text();
      const { results } = await teamApi.inviteBulk(text);
      setBulkResults(results);
      const invited = results.filter(r => r.status === 'invited').map(r => ({
        email: r.email, name: r.name, role: 'member', is_active: 1, employee_type: 'employee',
        weekly_capacity_hours: 40, timezone: 'UTC',
      }));
      if (invited.length) setMembers(prev => [...prev, ...invited]);
    } catch (err) {
      setError(err.error || 'Bulk import failed');
    } finally {
      setBulkImporting(false);
      if (csvRef.current) csvRef.current.value = '';
    }
  }

  async function handleToggle(id, currentlyActive) {
    try {
      const fn = currentlyActive ? teamApi.deactivate : teamApi.reactivate;
      await fn(id);
      setMembers(prev => prev.map(m => m.id === id ? { ...m, is_active: currentlyActive ? 0 : 1 } : m));
    } catch (err) {
      setError(err.error || 'Failed to update member');
    }
  }

  async function handleResetPassword(id) {
    try {
      const result = await teamApi.update(id, { resetPassword: true });
      setResetResult({ id, tempPassword: result.tempPassword });
    } catch (err) {
      setError(err.error || 'Failed to reset password');
    }
  }

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded-xl bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent placeholder:text-notion-secondary/50';

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-notion-secondary animate-pulse">
      Loading team…
    </div>
  );

  return (
    <motion.div className="max-w-5xl mx-auto pb-10" initial="hidden" animate="visible" variants={staggerContainer}>
      <Breadcrumb items={[{ label: 'Team' }]} />

      <motion.div variants={fadeUp} className="flex items-end justify-between mb-8 mt-2 gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-serif font-semibold text-notion-text">Team</h1>
          <p className="text-sm text-notion-secondary mt-1">Invite employees and manage their access.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className={`btn-ghost flex items-center gap-2 cursor-pointer ${bulkImporting ? 'opacity-50 pointer-events-none' : ''}`} title="Bulk invite via CSV (columns: name, email, employee_type?, weekly_capacity_hours?, timezone?)">
            <Upload size={15} /> {bulkImporting ? 'Importing…' : 'Bulk CSV'}
            <input ref={csvRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleBulkCSV} disabled={bulkImporting} />
          </label>
          <button onClick={() => { setShowInvite(true); setInviteResult(null); setError(''); }} className="btn-primary">
            <UserPlus size={16} /> Invite Member
          </button>
        </div>
      </motion.div>

      {error && (
        <motion.div variants={fadeUp} className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
          <AlertCircle size={16} /> {error}
        </motion.div>
      )}

      {/* Bulk import results */}
      <AnimatePresence>
        {bulkResults && (
          <motion.div variants={fadeUp} className="mb-6 p-4 bg-notion-sidebar border border-notion-border rounded-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-notion-text text-sm">Bulk import results</h3>
              <button onClick={() => setBulkResults(null)} className="text-xs text-notion-secondary hover:text-notion-text">Dismiss</button>
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {bulkResults.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  {r.status === 'invited' ? <CheckCircle2 size={12} className="text-emerald-500 flex-shrink-0" /> : <AlertCircle size={12} className="text-amber-500 flex-shrink-0" />}
                  <span className="font-mono text-notion-secondary">{r.email}</span>
                  <span className={r.status === 'invited' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>{r.status === 'invited' ? 'invited' : `skipped – ${r.reason}`}</span>
                  {r.tempPassword && <span className="ml-auto font-mono text-notion-text">{r.tempPassword} <CopyButton text={r.tempPassword} /></span>}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Invite modal */}
      <AnimatePresence>
        {showInvite && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={e => { if (e.target === e.currentTarget) { setShowInvite(false); setInviteResult(null); } }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-notion-bg border border-notion-border rounded-2xl p-6 w-full max-w-md shadow-2xl"
            >
              {inviteResult ? (
                <div>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
                      <CheckCircle2 size={22} />
                    </div>
                    <div>
                      <h2 className="font-serif font-bold text-notion-text">Member invited</h2>
                      <p className="text-xs text-notion-secondary">{inviteResult.name} · {inviteResult.email}</p>
                    </div>
                  </div>
                  <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl mb-5">
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-2 flex items-center gap-1.5">
                      <Key size={13} /> Temporary password — share this with {inviteResult.name.split(' ')[0]}
                    </p>
                    <div className="flex items-center gap-2 bg-white dark:bg-black/20 border border-amber-200 dark:border-amber-800/30 rounded-lg px-3 py-2">
                      <code className="text-sm font-mono text-notion-text flex-1 select-all">{inviteResult.tempPassword}</code>
                      <CopyButton text={inviteResult.tempPassword} />
                    </div>
                    <p className="text-xs text-amber-600 dark:text-amber-500 mt-2">Shown once. They can change it after logging in.</p>
                  </div>
                  <button onClick={() => { setShowInvite(false); setInviteResult(null); }} className="w-full btn-primary">Done</button>
                </div>
              ) : (
                <form onSubmit={handleInvite}>
                  <h2 className="font-serif font-bold text-notion-text text-lg mb-4">Invite a team member</h2>
                  <div className="space-y-3 mb-5">
                    <input type="text" placeholder="Full name" required value={inviteForm.name} onChange={e => setInviteForm(f => ({ ...f, name: e.target.value }))} className={inputCls} />
                    <input type="email" placeholder="Email address" required value={inviteForm.email} onChange={e => setInviteForm(f => ({ ...f, email: e.target.value }))} className={inputCls} />
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-notion-secondary mb-1 block">Type</label>
                        <select value={inviteForm.employee_type} onChange={e => setInviteForm(f => ({ ...f, employee_type: e.target.value }))} className={inputCls}>
                          <option value="employee">Employee</option>
                          <option value="contractor">Contractor</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-notion-secondary mb-1 block">Weekly hours</label>
                        <input type="number" min="0" max="168" step="0.5" value={inviteForm.weekly_capacity_hours} onChange={e => setInviteForm(f => ({ ...f, weekly_capacity_hours: e.target.value }))} className={inputCls} />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-notion-secondary mb-1 block">Timezone</label>
                      <input type="text" placeholder="UTC" value={inviteForm.timezone} onChange={e => setInviteForm(f => ({ ...f, timezone: e.target.value }))} className={inputCls} />
                    </div>
                  </div>
                  {error && <p className="text-xs text-red-500 mb-3">{error}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setShowInvite(false)} className="btn-ghost flex-1">Cancel</button>
                    <button type="submit" disabled={inviting} className="btn-primary flex-1 disabled:opacity-50">
                      {inviting ? 'Inviting…' : 'Send invite'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Password reset result */}
      <AnimatePresence>
        {resetResult && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={e => { if (e.target === e.currentTarget) setResetResult(null); }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-notion-bg border border-notion-border rounded-2xl p-6 w-full max-w-sm shadow-2xl"
            >
              <h2 className="font-serif font-bold text-notion-text mb-3">New temporary password</h2>
              <div className="flex items-center gap-2 bg-notion-sidebar border border-notion-border rounded-lg px-3 py-2 mb-4">
                <code className="text-sm font-mono text-notion-text flex-1 select-all">{resetResult.tempPassword}</code>
                <CopyButton text={resetResult.tempPassword} />
              </div>
              <button onClick={() => setResetResult(null)} className="w-full btn-primary">Done</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Team table */}
      <motion.div variants={fadeUp} className="bg-notion-bg border border-notion-border rounded-2xl overflow-hidden shadow-sm overflow-x-auto">
        {members.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-notion-secondary">
            <Users size={40} className="mb-3 opacity-20" />
            <p className="text-sm font-medium">No team members yet.</p>
            <p className="text-xs mt-1">Invite someone to get started.</p>
          </div>
        ) : (
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-notion-border bg-notion-sidebar text-left">
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Member</th>
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Role</th>
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Type</th>
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Capacity</th>
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Timezone</th>
                <th className="px-4 py-3 text-xs font-semibold text-notion-secondary uppercase tracking-wider">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const isMe = m.id === auth?.user_id;
                return (
                  <tr key={m.id} className={`border-b last:border-0 border-notion-border hover:bg-notion-hover transition-colors ${!m.is_active ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-notion-accent/20 text-notion-accent font-bold text-xs flex items-center justify-center flex-shrink-0">
                          {initials(m.name, m.email)}
                        </div>
                        <div>
                          <p className="font-semibold text-notion-text">{m.name || '—'} {isMe && <span className="text-xs text-notion-secondary font-normal">(you)</span>}</p>
                          <p className="text-xs text-notion-secondary flex items-center gap-1"><Mail size={10} /> {m.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full ${m.role === 'admin' ? 'bg-notion-accent/10 text-notion-accent' : 'bg-notion-hover text-notion-secondary'}`}>
                        {m.role === 'admin' && <Shield size={11} />}
                        {m.role === 'admin' ? 'Admin' : 'Member'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-notion-secondary capitalize">{m.employee_type || 'employee'}</td>
                    <td className="px-4 py-3 text-xs text-notion-secondary">{m.weekly_capacity_hours ?? 40}h/wk</td>
                    <td className="px-4 py-3 text-xs text-notion-secondary">{m.timezone || 'UTC'}</td>
                    <td className="px-4 py-3"><StatusBadge active={m.is_active} /></td>
                    <td className="px-4 py-3">
                      {!isMe && m.role !== 'admin' && (
                        <div className="flex items-center gap-1 justify-end">
                          <button onClick={() => handleResetPassword(m.id)} className="p-1.5 rounded-lg hover:bg-notion-hover text-notion-secondary hover:text-notion-text transition-colors" title="Reset password">
                            <Key size={14} />
                          </button>
                          <button
                            onClick={() => handleToggle(m.id, m.is_active)}
                            className={`p-1.5 rounded-lg hover:bg-notion-hover transition-colors ${m.is_active ? 'text-red-500 hover:text-red-600' : 'text-emerald-500 hover:text-emerald-600'}`}
                            title={m.is_active ? 'Deactivate' : 'Reactivate'}
                          >
                            {m.is_active ? <XCircle size={14} /> : <CheckCircle2 size={14} />}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </motion.div>
    </motion.div>
  );
}
