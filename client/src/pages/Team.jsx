import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { team as teamApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { fadeUp } from '../utils/motion.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  UserPlus, Users, CheckCircle2, XCircle, Key,
  Copy, Check, Mail, AlertCircle, Shield, Upload, Pencil
} from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';

function initials(name, email) {
  const n = (name || email || '?').trim();
  const parts = n.split(' ').filter(Boolean);
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : n.slice(0, 2).toUpperCase();
}

function StatusBadge({ active }) {
  return (
    <Badge variant={active ? 'active' : 'inactive'}>
      {active
        ? <><CheckCircle2 size={11} className="inline mr-1" />Active</>
        : <><XCircle size={11} className="inline mr-1" />Inactive</>}
    </Badge>
  );
}

function RoleBadge({ role }) {
  const badges = {
    admin: 'bg-accent/10 text-accent border-accent/20',
    manager: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
    accountant: 'bg-success/10 text-success border-success/20',
    member: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  };
  const labels = { admin: 'Admin', manager: 'Manager', accountant: 'Accountant', member: 'Member' };
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border capitalize ${badges[role] || badges.member}`}>
      {role === 'admin' && <Shield size={11} />}
      {labels[role] || role}
    </span>
  );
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
    <button onClick={copy} className="ml-2 p-1 rounded-sm hover:bg-surface2 text-muted hover:text-ink transition-colors" title="Copy">
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
    </button>
  );
}

const EMPTY_FORM = { name: '', email: '', role: 'member', employee_type: 'employee', weekly_capacity_hours: 40, timezone: 'UTC' };

export default function Team() {
  const { auth } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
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
      if (editingMember) {
        await teamApi.update(editingMember.id, {
          name: inviteForm.name,
          role: inviteForm.role,
          employee_type: inviteForm.employee_type,
          weekly_capacity_hours: Number(inviteForm.weekly_capacity_hours),
          timezone: inviteForm.timezone,
        });
        setMembers(prev => prev.map(m => m.id === editingMember.id ? { ...m, ...inviteForm } : m));
        setShowInvite(false);
        setEditingMember(null);
      } else {
        const result = await teamApi.invite({
          ...inviteForm,
          weekly_capacity_hours: Number(inviteForm.weekly_capacity_hours),
        });
        setMembers(prev => [...prev, result]);
        setInviteResult(result);
      }
      setInviteForm(EMPTY_FORM);
    } catch (err) {
      setError(err.error || 'Failed to save member');
    } finally {
      setInviting(false);
    }
  }

  function handleEditClick(member) {
    setEditingMember(member);
    setInviteForm({
      name: member.name || '',
      email: member.email || '',
      role: member.role || 'member',
      employee_type: member.employee_type || 'employee',
      weekly_capacity_hours: member.weekly_capacity_hours ?? 40,
      timezone: member.timezone || 'UTC',
    });
    setInviteResult(null);
    setError('');
    setShowInvite(true);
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
        email: r.email, name: r.name, role: r.role || 'member', is_active: 1, employee_type: 'employee',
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

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-muted animate-pulse">
      Loading team…
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto pb-10">
      <Breadcrumb items={[{ label: 'Team' }]} />

      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="flex items-end justify-between mb-8 mt-2 gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-serif font-bold text-ink">Team & Permissions</h1>
          <p className="text-sm text-muted mt-1">Manage team members, roles (Admin, Manager, Accountant, Member), and capacity.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className={`btn btn-ghost flex items-center gap-2 cursor-pointer ${bulkImporting ? 'opacity-50 pointer-events-none' : ''}`} title="Bulk invite via CSV (columns: name, email, role?, employee_type?, weekly_capacity_hours?, timezone?)">
            <Upload size={15} /> {bulkImporting ? 'Importing…' : 'Bulk CSV'}
            <input ref={csvRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleBulkCSV} disabled={bulkImporting} />
          </label>
          <button onClick={() => { setEditingMember(null); setInviteForm(EMPTY_FORM); setShowInvite(true); setInviteResult(null); setError(''); }} className="btn btn-primary">
            <UserPlus size={16} /> Invite Member
          </button>
        </div>
      </motion.div>

      {error && (
        <motion.div initial="hidden" animate="visible" variants={fadeUp} className="mb-4 p-3 bg-danger/5 border border-danger/30 rounded-lg flex items-center gap-2 text-sm text-danger">
          <AlertCircle size={16} /> {error}
        </motion.div>
      )}

      {/* Bulk import results */}
      <AnimatePresence>
        {bulkResults && (
          <motion.div initial="hidden" animate="visible" variants={fadeUp} className="mb-6 p-4 bg-surface border border-border rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-ink text-sm">Bulk import results</h3>
              <button onClick={() => setBulkResults(null)} className="text-xs text-muted hover:text-ink">Dismiss</button>
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {bulkResults.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  {r.status === 'invited' ? <CheckCircle2 size={12} className="text-success flex-shrink-0" /> : <AlertCircle size={12} className="text-warning flex-shrink-0" />}
                  <span className="font-mono text-muted">{r.email}</span>
                  <span className={r.status === 'invited' ? 'text-success' : 'text-warning'}>{r.status === 'invited' ? `invited (${r.role || 'member'})` : `skipped – ${r.reason}`}</span>
                  {r.tempPassword && <span className="ml-auto font-mono text-ink">{r.tempPassword} <CopyButton text={r.tempPassword} /></span>}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Invite/Edit Modal */}
      <AnimatePresence>
        {showInvite && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={e => { if (e.target === e.currentTarget) { setShowInvite(false); setInviteResult(null); setEditingMember(null); } }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-surface border border-border rounded-lg p-6 w-full max-w-md shadow-modal"
            >
              {inviteResult ? (
                <div>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-success/10 text-success rounded-md">
                      <CheckCircle2 size={22} />
                    </div>
                    <div>
                      <h2 className="font-serif font-bold text-ink">Member invited</h2>
                      <p className="text-xs text-muted">{inviteResult.name} · {inviteResult.email}</p>
                    </div>
                  </div>
                  <div className="p-4 bg-warning/10 border border-warning/20 rounded-lg mb-5">
                    <p className="text-xs font-semibold text-warning mb-2 flex items-center gap-1.5">
                      <Key size={13} /> Temporary password — share this with {inviteResult.name.split(' ')[0]}
                    </p>
                    <div className="flex items-center gap-2 bg-canvas border border-warning/30 rounded-md px-3 py-2">
                      <code className="text-sm font-mono text-ink flex-1 select-all">{inviteResult.tempPassword}</code>
                      <CopyButton text={inviteResult.tempPassword} />
                    </div>
                    <p className="text-xs text-warning mt-2">Shown once. They can change it after logging in.</p>
                  </div>
                  <button onClick={() => { setShowInvite(false); setInviteResult(null); setEditingMember(null); }} className="w-full btn btn-primary">Done</button>
                </div>
              ) : (
                <form onSubmit={handleInvite}>
                  <h2 className="font-serif font-bold text-ink text-lg mb-4">{editingMember ? 'Edit Member Permissions' : 'Invite a team member'}</h2>
                  <div className="space-y-3 mb-5">
                    <Input type="text" placeholder="Full name" required value={inviteForm.name} onChange={e => setInviteForm(f => ({ ...f, name: e.target.value }))} />
                    <Input type="email" placeholder="Email address" required disabled={!!editingMember} value={inviteForm.email} onChange={e => setInviteForm(f => ({ ...f, email: e.target.value }))} className={editingMember ? 'opacity-60 cursor-not-allowed' : ''} />
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-semibold text-muted mb-1 block">Role & Permissions</label>
                        <Select value={inviteForm.role} onChange={e => setInviteForm(f => ({ ...f, role: e.target.value }))}>
                          <option value="member">Member (Time & Reports)</option>
                          <option value="manager">Manager (Approve & Projects)</option>
                          <option value="accountant">Accountant (Invoices & Billing)</option>
                          <option value="admin">Admin (Full Control)</option>
                        </Select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-muted mb-1 block">Type</label>
                        <Select value={inviteForm.employee_type} onChange={e => setInviteForm(f => ({ ...f, employee_type: e.target.value }))}>
                          <option value="employee">Employee</option>
                          <option value="contractor">Contractor</option>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-semibold text-muted mb-1 block">Weekly hours capacity</label>
                        <Input type="number" min="0" max="168" step="0.5" value={inviteForm.weekly_capacity_hours} onChange={e => setInviteForm(f => ({ ...f, weekly_capacity_hours: e.target.value }))} />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-muted mb-1 block">Timezone</label>
                        <Input type="text" placeholder="UTC" value={inviteForm.timezone} onChange={e => setInviteForm(f => ({ ...f, timezone: e.target.value }))} />
                      </div>
                    </div>
                  </div>
                  {error && <p className="text-xs text-danger mb-3">{error}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setShowInvite(false); setEditingMember(null); }} className="btn btn-ghost flex-1">Cancel</button>
                    <button type="submit" disabled={inviting} className="btn btn-primary flex-1 disabled:opacity-50">
                      {inviting ? 'Saving…' : editingMember ? 'Save Changes' : 'Send Invite'}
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
              className="bg-surface border border-border rounded-lg p-6 w-full max-w-sm shadow-modal"
            >
              <h2 className="font-serif font-bold text-ink mb-3">New temporary password</h2>
              <div className="flex items-center gap-2 bg-canvas border border-border rounded-md px-3 py-2 mb-4">
                <code className="text-sm font-mono text-ink flex-1 select-all">{resetResult.tempPassword}</code>
                <CopyButton text={resetResult.tempPassword} />
              </div>
              <button onClick={() => setResetResult(null)} className="w-full btn btn-primary">Done</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Team table */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="bg-surface border border-border rounded-lg overflow-hidden shadow-card overflow-x-auto">
        {members.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted">
            <Users size={40} className="mb-3 opacity-20" />
            <p className="text-sm font-medium">No team members yet.</p>
            <p className="text-xs mt-1">Invite someone to get started.</p>
          </div>
        ) : (
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-border bg-canvas/40 text-left">
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Member</th>
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Role & Permissions</th>
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Type</th>
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Capacity</th>
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Timezone</th>
                <th className="px-4 py-3 text-xs font-bold text-muted uppercase tracking-wider">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const isMe = m.id === auth?.user_id;
                return (
                  <tr key={m.id} className={`border-b last:border-0 border-border hover:bg-surface2 transition-colors ${!m.is_active ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-accent/10 text-accent font-bold text-xs flex items-center justify-center flex-shrink-0 border border-accent/20">
                          {initials(m.name, m.email)}
                        </div>
                        <div>
                          <p className="font-bold text-ink">{m.name || '—'} {isMe && <span className="text-xs text-muted font-normal">(you)</span>}</p>
                          <p className="text-xs text-muted flex items-center gap-1"><Mail size={11} /> {m.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><RoleBadge role={m.role || 'member'} /></td>
                    <td className="px-4 py-3 text-xs text-muted capitalize font-medium">{m.employee_type || 'employee'}</td>
                    <td className="px-4 py-3 text-xs text-muted font-mono">{m.weekly_capacity_hours ?? 40}h/wk</td>
                    <td className="px-4 py-3 text-xs text-muted">{m.timezone || 'UTC'}</td>
                    <td className="px-4 py-3"><StatusBadge active={m.is_active} /></td>
                    <td className="px-4 py-3">
                      {!isMe && (
                        <div className="flex items-center gap-1 justify-end">
                          <button onClick={() => handleEditClick(m)} className="p-1.5 rounded-md hover:bg-surface2 text-muted hover:text-ink transition-colors" title="Edit permissions">
                            <Pencil size={14} />
                          </button>
                          <button onClick={() => handleResetPassword(m.id)} className="p-1.5 rounded-md hover:bg-surface2 text-muted hover:text-ink transition-colors" title="Reset password">
                            <Key size={14} />
                          </button>
                          <button
                            onClick={() => handleToggle(m.id, m.is_active)}
                            className={`p-1.5 rounded-md hover:bg-surface2 transition-colors ${m.is_active ? 'text-danger hover:text-danger' : 'text-success hover:text-success'}`}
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
    </div>
  );
}
