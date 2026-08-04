import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Upload, Trash2, RefreshCw, FileText } from 'lucide-react';
import { imports as importsApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';

function formatDate(str) {
  if (!str) return '—';
  return new Date(str).toLocaleString();
}

export default function ImportData() {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);
  const fileRef = useRef();
  const toast = useToast();

  async function loadBatches() {
    importsApi.list().then(setBatches).finally(() => setLoading(false));
  }

  useEffect(() => { loadBatches(); }, []);

  async function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await importsApi.importHarvest(fd);
      setResult(res);
      toast(`Imported ${res.imported} entries${res.skipped > 0 ? ` (${res.skipped} skipped)` : ''}`);
      loadBatches();
    } catch (err) {
      toast(err.error || 'Import failed', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleRevert(id) {
    if (!confirm('Revert this import? All imported entries will be deleted.')) return;
    try {
      const res = await importsApi.revert(id);
      toast(`Reverted ${res.reverted} items`);
      loadBatches();
    } catch (err) {
      toast(err.error || 'Revert failed', 'error');
    }
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Settings', to: '/settings' }, { label: 'Import data' }]} />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="page-title">Import data</h1>
          <p className="text-sm text-notion-secondary mt-1">Import time entries from CSV exports.</p>
        </div>
      </div>

      <motion.div initial="hidden" animate="visible" variants={staggerContainer} className="space-y-6 max-w-2xl">
        {/* Upload card */}
        <motion.div custom={0} variants={fadeUp} className="notion-card">
          <h2 className="font-serif font-semibold text-notion-text mb-1">CSV import</h2>
          <p className="text-xs text-notion-secondary mb-4">
            Export your time entries and upload the file here.
            Clients and projects will be created automatically if they don't already exist.
          </p>

          <label className={`flex items-center gap-3 px-4 py-6 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${uploading ? 'opacity-50 pointer-events-none' : 'border-notion-border hover:border-notion-accent'}`}>
            <Upload size={20} className="text-notion-secondary flex-shrink-0" />
            <div>
              <p className="text-sm font-medium text-notion-text">{uploading ? 'Importing…' : 'Click to choose CSV file'}</p>
              <p className="text-xs text-notion-secondary">Columns: Date, Client, Project, Task, Notes, Hours, Billable?</p>
            </div>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} disabled={uploading} />
          </label>

          {result && (
            <div className="mt-3 p-3 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
              <p className="text-sm text-green-700 dark:text-green-300 font-medium">
                Import complete: {result.imported} entries imported, {result.skipped} rows skipped.
              </p>
            </div>
          )}
        </motion.div>

        {/* Batch history */}
        <motion.div custom={1} variants={fadeUp} className="notion-card">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-serif font-semibold text-notion-text">Import history</h2>
            <button onClick={loadBatches} className="p-1 text-notion-secondary hover:text-notion-text rounded">
              <RefreshCw size={14} />
            </button>
          </div>

          {loading && <p className="text-sm text-notion-secondary animate-pulse">Loading…</p>}
          {!loading && batches.length === 0 && (
            <p className="text-sm text-notion-secondary">No imports yet.</p>
          )}

          <div className="space-y-2">
            {batches.map(b => (
              <div key={b.id} className="flex items-center justify-between py-2 border-b border-notion-border last:border-0">
                <div className="flex items-center gap-3">
                  <FileText size={14} className="text-notion-secondary flex-shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-notion-text">{b.filename || 'Untitled'}</p>
                    <p className="text-xs text-notion-secondary">{b.row_count} entries · {formatDate(b.created_at)} · by {b.imported_by || 'Unknown'}</p>
                  </div>
                </div>
                <button onClick={() => handleRevert(b.id)} className="p-1.5 text-notion-secondary hover:text-red-500 rounded" title="Revert import">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
