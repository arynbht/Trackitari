import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Link2, Trash2, Activity, Copy, SlidersHorizontal, Users, Clock, Search, Lock, LockOpen, Eye, EyeOff,
} from 'lucide-react';
import { viewerLinks as viewerLinksApi, clients as clientsApi, timeEntries as timeEntriesApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';

export default function ViewerLinks() {
  const [links, setLinks] = useState([]);
  const [clients, setClients] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [passwordState, setPasswordState] = useState({}); // { [id]: { open, value, show, saving } }

  // Form State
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
    if (!name.trim()) {
      toast('Please enter a descriptive link name', 'error');
      return;
    }
    setCreating(true);
    try {
      const newLink = await viewerLinksApi.create({
        name: name.trim(),
        project: project.trim(),
        client_ids: Array.from(selectedClients),
        time_entry_ids: Array.from(selectedEntries)
      });
      setLinks(prev => [newLink, ...prev]);
      setName('');
      setProject('');
      setSelectedClients(new Set());
      setSelectedEntries(new Set());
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
    } catch {
      toast('Failed to revoke viewer link', 'error');
    }
  }

  function handleCopy(token) {
    const link = `${window.location.origin}/viewer/${token}`;
    navigator.clipboard.writeText(link);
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

  function toggleClient(id) {
    setSelectedClients(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleEntry(id) {
    setSelectedEntries(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filteredEntries = entries.filter(e => {
    const query = entrySearch.toLowerCase();
    return (
      (e.project || '').toLowerCase().includes(query) ||
      (e.task || '').toLowerCase().includes(query) ||
      (e.client_name || '').toLowerCase().includes(query)
    );
  });

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-notion-secondary animate-pulse gap-2">
      <Activity size={20} className="animate-spin" /> Loading viewer access links panel...
    </div>
  );

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: 'Viewer Links' }]} />
      
      <div>
        <h1 className="page-title">Viewer Access Links</h1>
        <p className="text-sm text-notion-secondary mt-1">
          Generate secure, read-only dashboard links to share with stakeholders. Tailor access by choosing specific clients or whitelist individual time log entries.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Creation panel */}
        <div className="lg:col-span-1 space-y-4">
          <form onSubmit={handleCreate} className="notion-card space-y-4">
            <h2 className="text-sm font-semibold text-notion-text flex items-center gap-1.5 border-b border-notion-border pb-2">
              <SlidersHorizontal size={14} className="text-notion-accent" /> Configure Link Access
            </h2>
            
            <div>
              <label htmlFor="vl-name" className="block text-[10px] text-notion-secondary uppercase font-semibold mb-1">Link Name *</label>
              <input
                id="vl-name"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Engineering Boss"
                className="w-full px-3 py-2 text-sm border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent"
              />
            </div>

            <div>
              <label htmlFor="vl-project" className="block text-[10px] text-notion-secondary uppercase font-semibold mb-1">Project filter (Optional)</label>
              <input
                id="vl-project"
                value={project}
                onChange={e => setProject(e.target.value)}
                placeholder="e.g. Website Redesign"
                className="w-full px-3 py-2 text-sm border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent"
              />
            </div>

            {/* Clients Select Grid */}
            <div className="space-y-1.5">
              <label className="block text-[10px] text-notion-secondary uppercase font-semibold flex items-center gap-1">
                <Users size={12} /> Restrict to Clients
              </label>
              <div className="border border-notion-border rounded-lg p-2 max-h-32 overflow-y-auto space-y-1 bg-notion-bg/30">
                {clients.length === 0 ? (
                  <p className="text-xs text-notion-secondary italic">No clients configured.</p>
                ) : (
                  clients.map(c => (
                    <label key={c.id} className="flex items-center gap-2 text-xs text-notion-text cursor-pointer hover:bg-notion-hover p-1.5 rounded transition-colors">
                      <input
                        type="checkbox"
                        checked={selectedClients.has(c.id)}
                        onChange={() => toggleClient(c.id)}
                        className="rounded border-notion-border bg-notion-bg text-notion-accent focus:ring-0"
                      />
                      <span>{c.name}</span>
                    </label>
                  ))
                )}
              </div>
              <p className="text-[10px] text-notion-secondary">Leave unchecked for full client access.</p>
            </div>

            {/* Time Entries Whitelist Picker */}
            <div className="space-y-1.5">
              <label className="block text-[10px] text-notion-secondary uppercase font-semibold flex items-center gap-1">
                <Clock size={12} /> Restrict to Work Log Items
              </label>
              
              {/* Mini search inside time logs */}
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-2.5 text-notion-secondary" />
                <input
                  type="text"
                  placeholder="Filter entries list..."
                  value={entrySearch}
                  onChange={e => setEntrySearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-xs border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent"
                />
              </div>

              <div className="border border-notion-border rounded-lg p-2 max-h-48 overflow-y-auto space-y-1.5 bg-notion-bg/30">
                {filteredEntries.length === 0 ? (
                  <p className="text-xs text-notion-secondary italic">No matching time log entries.</p>
                ) : (
                  filteredEntries.map(e => (
                    <label key={e.id} className="flex items-start gap-2 text-[11px] text-notion-text cursor-pointer hover:bg-notion-hover p-1.5 rounded transition-colors">
                      <input
                        type="checkbox"
                        checked={selectedEntries.has(e.id)}
                        onChange={() => toggleEntry(e.id)}
                        className="mt-0.5 rounded border-notion-border bg-notion-bg text-notion-accent focus:ring-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between text-notion-secondary text-[10px] mb-0.5">
                          <span>{e.date}</span>
                          <span className="font-semibold">{e.hours}h</span>
                        </div>
                        <p className="truncate text-notion-text">{e.task || '(No task)'}</p>
                        <p className="text-[10px] text-notion-secondary truncate">
                          {e.client_name} {e.project ? `• ${e.project}` : ''}
                        </p>
                      </div>
                    </label>
                  ))
                )}
              </div>
              <p className="text-[10px] text-notion-secondary">Leave unchecked for full log access. Sharing specific entries automatically restricts corresponding daily reports by date and client.</p>
            </div>

            <button type="submit" disabled={creating} className="w-full btn-primary py-2 text-sm justify-center flex items-center gap-1.5">
              {creating ? 'Generating…' : <><Link2 size={14} /> Generate Scoped Link</>}
            </button>
          </form>
        </div>

        {/* Links list */}
        <div className="lg:col-span-2 space-y-4">
          <div className="notion-card space-y-4">
            <h2 className="text-sm font-semibold text-notion-text flex items-center gap-1.5 border-b border-notion-border pb-2">
              <Link2 size={14} className="text-notion-accent" /> Active Access Links ({links.length})
            </h2>

            {links.length === 0 ? (
              <div className="text-center py-12 text-notion-secondary">
                <Link2 size={36} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm">No active links created yet.</p>
                <p className="text-xs mt-1">Configure restrictions on the left to generate your first link.</p>
              </div>
            ) : (
              <div className="border border-notion-border rounded-xl overflow-hidden bg-notion-sidebar/20">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-notion-border bg-notion-sidebar/40 text-[10px] uppercase font-semibold text-notion-secondary">
                        <th className="p-3">Name</th>
                        <th className="p-3">Restrictions</th>
                        <th className="p-3">Public Link</th>
                        <th className="p-3">Password</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-notion-border text-xs text-notion-text">
                      {links.map(l => {
                        const fullLink = `${window.location.origin}/viewer/${l.token}`;
                        return (
                          <tr key={l.id} className="hover:bg-notion-hover/30 transition-colors">
                            <td className="p-3 font-medium">
                              {l.name}
                              <p className="text-[10px] text-notion-secondary font-normal mt-0.5">
                                Created {new Date(l.created_at).toLocaleDateString()}
                              </p>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                {!l.project && (!l.allowed_clients || l.allowed_clients.length === 0) && (!l.allowed_time_entry_ids || l.allowed_time_entry_ids.length === 0) ? (
                                  <span className="status-badge bg-emerald-500/10 text-emerald-600">Full access</span>
                                ) : (
                                  <>
                                    {l.project && (
                                      <span className="status-badge bg-notion-hover text-notion-secondary">Project: {l.project}</span>
                                    )}
                                    {l.allowed_clients && l.allowed_clients.map(c => (
                                      <span key={c.id} className="status-badge bg-notion-hover text-notion-secondary">Client: {c.name}</span>
                                    ))}
                                    {l.allowed_time_entry_ids && l.allowed_time_entry_ids.length > 0 && (
                                      <span className="status-badge bg-notion-accent/10 text-notion-accent font-medium">
                                        Log Items: {l.allowed_time_entry_ids.length}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  readOnly
                                  onClick={e => e.target.select()}
                                  value={fullLink}
                                  className="w-48 px-2 py-1 text-[10px] border border-notion-border rounded bg-notion-bg text-notion-secondary font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCopy(l.token)}
                                  className="p-1 rounded text-notion-secondary hover:bg-notion-hover hover:text-notion-text transition-colors"
                                  title="Copy URL"
                                >
                                  <Copy size={13} />
                                </button>
                              </div>
                            </td>
                            <td className="p-3">
                              {(() => {
                                const pw = passwordState[l.id];
                                if (pw?.open) {
                                  return (
                                    <div className="flex items-center gap-1">
                                      <div className="relative">
                                        <input
                                          type={pw.show ? 'text' : 'password'}
                                          value={pw.value}
                                          onChange={e => updatePwField(l.id, 'value', e.target.value)}
                                          placeholder={l.has_password ? 'New password…' : 'Set password…'}
                                          className="w-28 px-2 py-1 text-[11px] border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent"
                                          autoFocus
                                        />
                                        <button type="button" onClick={() => updatePwField(l.id, 'show', !pw.show)} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-notion-secondary">
                                          {pw.show ? <EyeOff size={11} /> : <Eye size={11} />}
                                        </button>
                                      </div>
                                      <button type="button" disabled={pw.saving} onClick={() => handleSetPassword(l.id)}
                                        className="px-2 py-1 text-[11px] rounded-lg bg-notion-accent text-white hover:bg-notion-accent-hover disabled:opacity-50">
                                        {pw.saving ? '…' : 'Save'}
                                      </button>
                                      {l.has_password && (
                                        <button type="button" onClick={() => { updatePwField(l.id, 'value', ''); handleSetPassword(l.id); }}
                                          className="px-2 py-1 text-[11px] rounded-lg text-red-500 hover:bg-red-500/10">
                                          Remove
                                        </button>
                                      )}
                                      <button type="button" onClick={() => setPasswordState(prev => ({ ...prev, [l.id]: { open: false } }))}
                                        className="px-1.5 py-1 text-[11px] rounded-lg text-notion-secondary hover:bg-notion-hover">✕</button>
                                    </div>
                                  );
                                }
                                return (
                                  <button type="button" onClick={() => openPasswordForm(l.id)}
                                    className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg border transition-colors ${l.has_password ? 'border-amber-400/40 bg-amber-400/10 text-amber-600 dark:text-amber-400 hover:bg-amber-400/20' : 'border-notion-border text-notion-secondary hover:bg-notion-hover hover:text-notion-text'}`}>
                                    {l.has_password ? <Lock size={11} /> : <LockOpen size={11} />}
                                    {l.has_password ? 'Protected' : 'Add password'}
                                  </button>
                                );
                              })()}
                            </td>
                            <td className="p-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDelete(l.id)}
                                className="p-1.5 rounded text-red-500 hover:bg-red-500/10 hover:text-red-600 transition-colors"
                                title="Revoke link"
                              >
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
