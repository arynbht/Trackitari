import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Link2, Trash2, Activity, Copy, SlidersHorizontal, Users, Clock, Search, Lock, Eye, EyeOff,
} from 'lucide-react';
import { viewerLinks as viewerLinksApi, clients as clientsApi, timeEntries as timeEntriesApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';
import { Input } from '../components/ui/Input.jsx';

function PasswordCell({ linkId, hasPassword, pwState, onOpen, onUpdate, onSave, onRemove, onClose }) {
  if (pwState?.open) {
    return (
      <div className="flex items-center gap-1 flex-wrap">
        <div className="relative">
          <input
            type={pwState.show ? 'text' : 'password'}
            value={pwState.value}
            onChange={e => onUpdate('value', e.target.value)}
            placeholder={hasPassword ? 'New password…' : 'Set password…'}
            className="w-28 px-2 py-1 text-[11px] border border-border rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent"
            autoFocus
          />
          <button type="button" onClick={() => onUpdate('show', !pwState.show)}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted">
            {pwState.show ? <EyeOff size={11} /> : <Eye size={11} />}
          </button>
        </div>
        <button type="button" disabled={pwState.saving} onClick={onSave}
          className="px-2 py-1 text-[11px] rounded-sm bg-accent text-white hover:bg-caramel disabled:opacity-50">
          {pwState.saving ? '…' : 'Save'}
        </button>
        {hasPassword && (
          <button type="button" onClick={onRemove}
            className="px-2 py-1 text-[11px] rounded-sm text-danger hover:bg-danger/10">
            Remove
          </button>
        )}
        <button type="button" onClick={onClose}
          className="px-1.5 py-1 text-[11px] rounded-sm text-muted hover:bg-surface2">✕</button>
      </div>
    );
  }

  return (
    <button type="button" onClick={onOpen}
      className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded-sm border transition-colors ${
        hasPassword
          ? 'border-warning/40 bg-warning/10 text-warning hover:bg-warning/20'
          : 'border-border text-muted hover:bg-surface2 hover:text-ink'
      }`}>
      <Lock size={11} className={hasPassword ? '' : 'opacity-40'} />
      {hasPassword ? 'Protected' : 'Add password'}
    </button>
  );
}

export default function ViewerLinks() {
  const [links, setLinks] = useState([]);
  const [clients, setClients] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [passwordState, setPasswordState] = useState({});

  const [name, setName] = useState('');
  const [project, setProject] = useState('');
  const [selectedClients, setSelectedClients] = useState(new Set());
  const [selectedEntries, setSelectedEntries] = useState(new Set());
  const [entrySearch, setEntrySearch] = useState('');

  const toast = useToast();

  useEffect(() => {
    Promise.all([
      viewerLinksApi.list(),
      clientsApi.list(),
      timeEntriesApi.list()
    ]).then(([linksData, clientsData, entriesData]) => {
      setLinks(linksData);
      setClients(clientsData);
      setEntries(entriesData.entries || []);
      setLoading(false);
    }).catch(() => {
      toast('Error loading page data', 'error');
      setLoading(false);
    });
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    if (!name.trim()) { toast('Please enter a descriptive link name', 'error'); return; }
    setCreating(true);
    try {
      const newLink = await viewerLinksApi.create({
        name: name.trim(),
        project: project.trim(),
        client_ids: Array.from(selectedClients),
        time_entry_ids: Array.from(selectedEntries)
      });
      setLinks(prev => [newLink, ...prev]);
      setName(''); setProject(''); setSelectedClients(new Set()); setSelectedEntries(new Set());
      toast('Viewer link created successfully');
    } catch {
      toast('Failed to create viewer link', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id) {
    if (!confirm('Are you sure you want to revoke this viewer link? Anyone using it will immediately lose access.')) return;
    try {
      await viewerLinksApi.delete(id);
      setLinks(prev => prev.filter(l => l.id !== id));
      toast('Viewer link revoked');
    } catch { toast('Failed to revoke viewer link', 'error'); }
  }

  function handleCopy(token) {
    navigator.clipboard.writeText(`${window.location.origin}/viewer/${token}`);
    toast('Link copied to clipboard');
  }

  function openPasswordForm(id) {
    setPasswordState(prev => ({ ...prev, [id]: { open: true, value: '', show: false, saving: false } }));
  }

  function updatePwField(id, key, val) {
    setPasswordState(prev => ({ ...prev, [id]: { ...prev[id], [key]: val } }));
  }

  async function handleSetPassword(id) {
    const pw = passwordState[id]?.value || '';
    updatePwField(id, 'saving', true);
    try {
      await viewerLinksApi.setPassword(id, pw || null);
      setLinks(prev => prev.map(l => l.id === id ? { ...l, has_password: !!pw } : l));
      setPasswordState(prev => ({ ...prev, [id]: { open: false, value: '', show: false, saving: false } }));
      toast(pw ? 'Password set on link' : 'Password removed');
    } catch {
      toast('Failed to update password', 'error');
      updatePwField(id, 'saving', false);
    }
  }

  async function handleRemovePassword(id) {
    try {
      await viewerLinksApi.setPassword(id, null);
      setLinks(prev => prev.map(l => l.id === id ? { ...l, has_password: false } : l));
      setPasswordState(prev => ({ ...prev, [id]: { open: false } }));
      toast('Password removed');
    } catch { toast('Failed to remove password', 'error'); }
  }

  function toggleClient(id) {
    setSelectedClients(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleEntry(id) {
    setSelectedEntries(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  const filteredEntries = entries.filter(e => {
    const q = entrySearch.toLowerCase();
    return (e.project || '').toLowerCase().includes(q) || (e.task || '').toLowerCase().includes(q) || (e.client_name || '').toLowerCase().includes(q);
  });

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-muted animate-pulse gap-2">
      <Activity size={20} className="animate-spin" /> Loading viewer access links panel...
    </div>
  );

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: 'Viewer Links' }]} />

      <div>
        <h1 className="page-title">Viewer Access Links</h1>
        <p className="text-sm text-muted mt-1">
          Generate secure, read-only dashboard links to share with stakeholders. Tailor access by choosing specific clients or whitelist individual time log entries.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Creation panel */}
        <div className="lg:col-span-1 space-y-4">
          <form onSubmit={handleCreate} className="notion-card space-y-4">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5 border-b border-border pb-2">
              <SlidersHorizontal size={14} className="text-accent" /> Configure Link Access
            </h2>

            <div>
              <label htmlFor="vl-name" className="block text-[10px] text-muted uppercase font-semibold mb-1">Link Name *</label>
              <Input id="vl-name" required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Engineering Boss" />
            </div>

            <div>
              <label htmlFor="vl-project" className="block text-[10px] text-muted uppercase font-semibold mb-1">Project filter (Optional)</label>
              <Input id="vl-project" value={project} onChange={e => setProject(e.target.value)} placeholder="e.g. Website Redesign" />
            </div>

            {/* Clients Select Grid */}
            <div className="space-y-1.5">
              <label className="block text-[10px] text-muted uppercase font-semibold flex items-center gap-1">
                <Users size={12} /> Restrict to Clients
              </label>
              <div className="border border-border rounded-md p-2 max-h-32 overflow-y-auto space-y-1 bg-canvas/30">
                {clients.length === 0 ? (
                  <p className="text-xs text-muted italic">No clients configured.</p>
                ) : clients.map(c => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-ink cursor-pointer hover:bg-surface2 p-1.5 rounded-sm transition-colors">
                    <input type="checkbox" checked={selectedClients.has(c.id)} onChange={() => toggleClient(c.id)}
                      className="rounded border-border bg-canvas text-accent focus:ring-0" />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-muted">Leave unchecked for full client access.</p>
            </div>

            {/* Time Entries Whitelist Picker */}
            <div className="space-y-1.5">
              <label className="block text-[10px] text-muted uppercase font-semibold flex items-center gap-1">
                <Clock size={12} /> Restrict to Work Log Items
              </label>
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-2.5 text-muted" />
                <input type="text" placeholder="Filter entries list..." value={entrySearch} onChange={e => setEntrySearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-xs border border-border rounded-sm bg-canvas text-ink focus:outline-none focus:border-accent" />
              </div>
              <div className="border border-border rounded-md p-2 max-h-48 overflow-y-auto space-y-1.5 bg-canvas/30">
                {filteredEntries.length === 0 ? (
                  <p className="text-xs text-muted italic">No matching time log entries.</p>
                ) : filteredEntries.map(e => (
                  <label key={e.id} className="flex items-start gap-2 text-[11px] text-ink cursor-pointer hover:bg-surface2 p-1.5 rounded-sm transition-colors">
                    <input type="checkbox" checked={selectedEntries.has(e.id)} onChange={() => toggleEntry(e.id)}
                      className="mt-0.5 rounded border-border bg-canvas text-accent focus:ring-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-muted text-[10px] mb-0.5">
                        <span>{e.date}</span>
                        <span className="font-semibold">{e.hours}h</span>
                      </div>
                      <p className="truncate text-ink">{e.task || '(No task)'}</p>
                      <p className="text-[10px] text-muted truncate">{e.client_name} {e.project ? `• ${e.project}` : ''}</p>
                    </div>
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-muted">Leave unchecked for full log access. Sharing specific entries automatically restricts corresponding daily reports by date and client.</p>
            </div>

            <button type="submit" disabled={creating} className="w-full btn btn-primary py-2 text-sm justify-center flex items-center gap-1.5">
              {creating ? 'Generating…' : <><Link2 size={14} /> Generate Scoped Link</>}
            </button>
          </form>
        </div>

        {/* Links list */}
        <div className="lg:col-span-2 space-y-4">
          <div className="notion-card space-y-4">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5 border-b border-border pb-2">
              <Link2 size={14} className="text-accent" /> Active Access Links ({links.length})
            </h2>

            {links.length === 0 ? (
              <div className="text-center py-12 text-muted">
                <Link2 size={36} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm">No active links created yet.</p>
                <p className="text-xs mt-1">Configure restrictions on the left to generate your first link.</p>
              </div>
            ) : (
              <div className="border border-border rounded-lg overflow-hidden bg-surface2/20">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-surface2/40 text-[10px] uppercase font-semibold text-muted">
                        <th className="p-3">Name</th>
                        <th className="p-3">Restrictions</th>
                        <th className="p-3">Public Link</th>
                        <th className="p-3">Password</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-xs text-ink">
                      {links.map(l => {
                        const fullLink = `${window.location.origin}/viewer/${l.token}`;
                        return (
                          <tr key={l.id} className="hover:bg-surface2/30 transition-colors">
                            <td className="p-3 font-medium">
                              {l.name}
                              <p className="text-[10px] text-muted font-normal mt-0.5">
                                Created {new Date(l.created_at).toLocaleDateString()}
                              </p>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                {!l.project && (!l.allowed_clients || l.allowed_clients.length === 0) && (!l.allowed_time_entry_ids || l.allowed_time_entry_ids.length === 0) ? (
                                  <span className="badge bg-success/10 text-success">Full access</span>
                                ) : (
                                  <>
                                    {l.project && <span className="badge bg-surface2 text-muted">Project: {l.project}</span>}
                                    {l.allowed_clients && l.allowed_clients.map(c => (
                                      <span key={c.id} className="badge bg-surface2 text-muted">Client: {c.name}</span>
                                    ))}
                                    {l.allowed_time_entry_ids && l.allowed_time_entry_ids.length > 0 && (
                                      <span className="badge bg-accent/10 text-accent font-medium">
                                        Log Items: {l.allowed_time_entry_ids.length}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5">
                                <input readOnly onClick={e => e.target.select()} value={fullLink}
                                  className="w-48 px-2 py-1 text-[10px] border border-border rounded-sm bg-canvas text-muted font-mono" />
                                <button type="button" onClick={() => handleCopy(l.token)}
                                  className="p-1 rounded-sm text-muted hover:bg-surface2 hover:text-ink transition-colors" title="Copy URL">
                                  <Copy size={13} />
                                </button>
                              </div>
                            </td>
                            <td className="p-3">
                              <PasswordCell
                                linkId={l.id}
                                hasPassword={l.has_password}
                                pwState={passwordState[l.id]}
                                onOpen={() => openPasswordForm(l.id)}
                                onUpdate={(key, val) => updatePwField(l.id, key, val)}
                                onSave={() => handleSetPassword(l.id)}
                                onRemove={() => handleRemovePassword(l.id)}
                                onClose={() => setPasswordState(prev => ({ ...prev, [l.id]: { open: false } }))}
                              />
                            </td>
                            <td className="p-3 text-right">
                              <button type="button" onClick={() => handleDelete(l.id)}
                                className="p-1.5 rounded-sm text-danger hover:bg-danger/10 hover:text-danger transition-colors" title="Revoke link">
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
