import { useState, useEffect } from 'react';
import { dailyReports, clients as clientsApi, files as filesApi } from '../utils/api.js';
import { formatDate, todayISO } from '../utils/formatters.js';
import Modal from '../components/ui/Modal.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useAuth } from '../context/AuthContext.jsx';

function ReportEditor({ report, clients, onSave, onClose }) {
  const [form, setForm] = useState({
    date: report?.date || todayISO(),
    client_id: report?.client_id || '',
    summary: report?.summary || '',
    blockers: report?.blockers || '',
    tasks: report?.tasks?.length ? report.tasks : [{ description: '', hours: '' }],
  });
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  function addTask() { set('tasks', [...form.tasks, { description: '', hours: '' }]); }
  function removeTask(i) { set('tasks', form.tasks.filter((_, j) => j !== i)); }
  function updateTask(i, k, v) {
    const tasks = [...form.tasks];
    tasks[i] = { ...tasks[i], [k]: v };
    set('tasks', tasks);
  }

  const totalHours = form.tasks.reduce((s, t) => s + (parseFloat(t.hours) || 0), 0);

  async function handleUpload(e) {
    if (!report?.id) return toast('Save the report first before uploading files', 'warning');
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('report_id', report.id);
      await filesApi.upload(fd, 'report');
      toast('File uploaded');
    } catch (err) {
      toast(err.error || 'Upload failed', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    const tasks = form.tasks.filter(t => t.description);
    onSave({ ...form, total_hours: totalHours, tasks, client_id: form.client_id || null });
  }

  const baseInputCls = 'px-2 py-1.5 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-md bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent';
  const inputCls = 'w-full ' + baseInputCls;
  const textareaCls = inputCls + ' resize-none';

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Date *</label>
          <input type="date" value={form.date} onChange={e => set('date', e.target.value)} required className={inputCls} disabled={!!report?.id} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Client</label>
          <select value={form.client_id} onChange={e => set('client_id', e.target.value)} className={inputCls}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {/* Tasks */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-medium text-notion-secondary dark:text-[#888886]">Tasks</label>
          <span className="text-xs text-notion-secondary dark:text-[#888886]">Total: {totalHours.toFixed(2)} hrs</span>
        </div>
        <div className="space-y-1">
          {form.tasks.map((task, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input
                value={task.description}
                onChange={e => updateTask(i, 'description', e.target.value)}
                placeholder="Task description"
                className={baseInputCls + ' flex-1'}
              />
              <input
                type="number" step="0.25" min="0"
                value={task.hours}
                onChange={e => updateTask(i, 'hours', e.target.value)}
                placeholder="hrs"
                className={baseInputCls + ' w-20'}
              />
              {form.tasks.length > 1 && (
                <button type="button" onClick={() => removeTask(i)}
                  className="text-notion-secondary hover:text-red-500 text-sm">✕</button>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={addTask} className="mt-2 text-xs text-notion-accent hover:underline">+ Add task</button>
      </div>

      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">End-of-day summary</label>
        <textarea value={form.summary} onChange={e => set('summary', e.target.value)} rows={3} className={textareaCls} placeholder="What did you accomplish today?" />
      </div>

      <div>
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Blockers</label>
        <textarea value={form.blockers} onChange={e => set('blockers', e.target.value)} rows={2} className={textareaCls} placeholder="Any blockers or issues?" />
      </div>

      {report?.id && (
        <div>
          <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Attachments</label>
          {(report.attachments || []).map(a => (
            <div key={a.id} className="text-xs text-notion-accent mb-1">
              <a href={`/${a.filepath}`} target="_blank" rel="noreferrer" className="hover:underline">{a.filename}</a>
            </div>
          ))}
          <label className={`btn-ghost text-xs cursor-pointer ${uploading ? 'opacity-50' : ''}`}>
            {uploading ? 'Uploading…' : '+ Attach file'}
            <input type="file" className="hidden" onChange={handleUpload} disabled={uploading} />
          </label>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
        <button type="submit" className="btn-primary">Save</button>
      </div>
    </form>
  );
}

export default function DailyReports() {
  const [reports, setReports] = useState([]);
  const [clients, setClients] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const { auth } = useAuth();
  const isViewer = auth?.role === 'viewer';

  async function load(q = '') {
    const [rpts, cls] = await Promise.all([
      dailyReports.list(q ? { q } : {}),
      clientsApi.list(),
    ]);
    setReports(rpts);
    setClients(cls);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleSearch(e) {
    const q = e.target.value;
    setSearch(q);
    load(q);
  }

  async function openReport(report) {
    const full = await dailyReports.get(report.id);
    setSelected(full);
  }

  async function handleSave(data) {
    try {
      if (editing?.id) {
        const updated = await dailyReports.update(editing.id, data);
        setReports(r => r.map(x => x.id === updated.id ? updated : x));
        if (selected?.id === updated.id) setSelected(updated);
        toast('Report updated');
      } else {
        const created = await dailyReports.create(data);
        setReports(r => [created, ...r]);
        toast('Report created');
      }
      setShowModal(false);
      setEditing(null);
      load(search);
    } catch (err) {
      if (err.id) {
        toast('A report for this date already exists. Click it to edit.', 'warning');
      } else {
        toast(err.error || 'Error saving report', 'error');
      }
      setShowModal(false);
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this report?')) return;
    await dailyReports.delete(id);
    setReports(r => r.filter(x => x.id !== id));
    if (selected?.id === id) setSelected(null);
    toast('Report deleted');
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Daily Reports' }]} />
      <div className="flex items-center justify-between mb-2">
        <h1 className="page-title">Daily Reports</h1>
        {!isViewer && (
          <button onClick={() => { setEditing(null); setShowModal(true); }} className="btn-primary">+ New report</button>
        )}
      </div>

      <div className="flex gap-4 h-[calc(100vh-160px)]">
        {/* Sidebar list */}
        <div className="w-56 flex-shrink-0 flex flex-col gap-2">
          <input
            value={search}
            onChange={handleSearch}
            placeholder="Search reports…"
            className="w-full px-2 py-1.5 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-md bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          <div className="overflow-y-auto flex-1 space-y-0.5">
            {loading && <div className="text-xs text-notion-secondary px-2 py-2">Loading…</div>}
            {!loading && reports.length === 0 && (
              <div className="text-xs text-notion-secondary dark:text-[#888886] px-2 py-2">No reports yet.</div>
            )}
            {reports.map(r => (
              <div
                key={r.id}
                onClick={() => openReport(r)}
                className={`px-2 py-2 rounded cursor-pointer text-sm transition-colors
                  ${selected?.id === r.id
                    ? 'bg-notion-hover dark:bg-[#2a2a2a] font-medium text-notion-text dark:text-[#e6e6e4]'
                    : 'text-notion-secondary dark:text-[#888886] hover:bg-notion-hover dark:hover:bg-[#2a2a2a]'
                  }`}
              >
                <p className="font-medium text-xs">{formatDate(r.date)}</p>
                {r.client_name && <p className="text-xs opacity-70 truncate">{r.client_name}</p>}
                <p className="text-xs opacity-50">{r.total_hours?.toFixed(1)} hrs</p>
              </div>
            ))}
          </div>
        </div>

        {/* Detail panel */}
        <div className="flex-1 border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-y-auto p-6">
          {!selected && (
            <div className="flex flex-col items-center justify-center h-full text-notion-secondary dark:text-[#888886]">
              <p className="text-3xl mb-2">📋</p>
              <p className="text-sm">Select a report to view</p>
            </div>
          )}
          {selected && (
            <div>
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h2 className="text-2xl font-bold text-notion-text dark:text-[#e6e6e4]">{formatDate(selected.date)}</h2>
                  {selected.client_name && (
                    <p className="text-sm text-notion-secondary dark:text-[#888886] mt-0.5">{selected.client_name}</p>
                  )}
                </div>
                {!isViewer && (
                  <div className="flex gap-2">
                    <button onClick={() => { setEditing(selected); setShowModal(true); }} className="btn-ghost text-xs">Edit</button>
                    <button onClick={() => handleDelete(selected.id)} className="btn-danger text-xs">Delete</button>
                  </div>
                )}
              </div>

              {/* Tasks */}
              {selected.tasks?.length > 0 && (
                <div className="mb-4">
                  <h3 className="text-xs font-medium text-notion-secondary dark:text-[#888886] uppercase tracking-wider mb-2">Tasks</h3>
                  <div className="space-y-1">
                    {selected.tasks.map(t => (
                      <div key={t.id} className="flex items-center justify-between py-1 border-b border-notion-border dark:border-[#2f2f2f]">
                        <span className="text-sm text-notion-text dark:text-[#e6e6e4]">{t.description}</span>
                        <span className="text-sm text-notion-secondary dark:text-[#888886]">{parseFloat(t.hours).toFixed(2)} hrs</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between py-1 font-medium">
                      <span className="text-sm">Total</span>
                      <span className="text-sm">{selected.total_hours?.toFixed(2)} hrs</span>
                    </div>
                  </div>
                </div>
              )}

              {selected.summary && (
                <div className="mb-4">
                  <h3 className="text-xs font-medium text-notion-secondary dark:text-[#888886] uppercase tracking-wider mb-2">Summary</h3>
                  <p className="text-sm text-notion-text dark:text-[#e6e6e4] whitespace-pre-wrap">{selected.summary}</p>
                </div>
              )}

              {selected.blockers && (
                <div className="mb-4">
                  <h3 className="text-xs font-medium text-notion-secondary dark:text-[#888886] uppercase tracking-wider mb-2">Blockers</h3>
                  <p className="text-sm text-notion-text dark:text-[#e6e6e4] whitespace-pre-wrap">{selected.blockers}</p>
                </div>
              )}

              {selected.attachments?.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-notion-secondary dark:text-[#888886] uppercase tracking-wider mb-2">Attachments</h3>
                  {selected.attachments.map(a => (
                    <a key={a.id} href={`/${a.filepath}`} target="_blank" rel="noreferrer"
                      className="block text-sm text-notion-accent hover:underline mb-1">
                      📎 {a.filename}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal open={showModal} onClose={() => { setShowModal(false); setEditing(null); }} title={editing ? 'Edit Report' : 'New Daily Report'} size="lg">
        <ReportEditor
          report={editing}
          clients={clients}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditing(null); }}
        />
      </Modal>
    </div>
  );
}
