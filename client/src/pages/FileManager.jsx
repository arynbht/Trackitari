import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FileText, Image, FileSpreadsheet, File, Paperclip, Archive, ExternalLink, X } from 'lucide-react';
import { files as filesApi } from '../utils/api.js';
import { formatDate } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { fadeUp } from '../utils/motion.js';

function formatSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FileIcon({ type = '' }) {
  if (type.includes('pdf')) return <FileText size={14} />;
  if (type.includes('image')) return <Image size={14} />;
  if (type.includes('zip')) return <Archive size={14} />;
  if (type.includes('word') || type.includes('document')) return <File size={14} />;
  if (type.includes('sheet') || type.includes('excel')) return <FileSpreadsheet size={14} />;
  if (type.includes('text') || type.includes('csv')) return <File size={14} />;
  return <Paperclip size={14} />;
}

export default function FileManager() {
  const [fileList, setFileList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  useEffect(() => {
    filesApi.list().then(setFileList).finally(() => setLoading(false));
  }, []);

  async function handleDelete(id) {
    if (!confirm('Delete this file? This cannot be undone.')) return;
    await filesApi.delete(id);
    setFileList(f => f.filter(x => x.id !== id));
    toast('File deleted');
  }

  async function handleUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const newFile = await filesApi.upload(fd, 'misc');
      setFileList(f => [newFile, ...f]);
      toast('File uploaded');
    } catch (err) {
      toast(err.error || 'Upload failed', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  const totalSize = fileList.reduce((s, f) => s + (f.size || 0), 0);

  return (
    <div>
      <Breadcrumb items={[{ label: 'Files' }]} />
      <motion.div className="flex items-center justify-between mb-6" initial="hidden" animate="visible" variants={fadeUp}>
        <div>
          <h1 className="page-title">Files</h1>
          <p className="text-xs text-notion-secondary">
            {fileList.length} files · {formatSize(totalSize)} total
          </p>
        </div>
        <label className={`btn-primary cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          {uploading ? 'Uploading…' : '+ Upload file'}
          <input type="file" className="hidden" onChange={handleUpload} disabled={uploading} />
        </label>
      </motion.div>

      <div className="border border-notion-border rounded-lg overflow-x-auto">
        <table className="notion-table">
          <thead>
            <tr>
              <th className="w-8"></th>
              <th>Filename</th>
              <th>Type</th>
              <th>Associated with</th>
              <th>Uploaded</th>
              <th>Size</th>
              <th className="w-16"></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={7} className="text-center py-8 text-notion-secondary">Loading…</td></tr>}
            {!loading && fileList.length === 0 && (
              <tr><td colSpan={7} className="text-center py-8 text-notion-secondary">
                No files uploaded yet.
              </td></tr>
            )}
            {fileList.map(file => (
              <tr key={file.id} className="group">
                <td className="py-2 px-3 border-b border-notion-border text-center text-notion-secondary">
                  <span className="inline-flex"><FileIcon type={file.filetype} /></span>
                </td>
                <td className="py-2 px-3 border-b border-notion-border">
                  <a href={`/${file.filepath}`} target="_blank" rel="noreferrer"
                    className="text-notion-accent hover:underline text-sm truncate block max-w-xs">
                    {file.filename}
                  </a>
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-xs text-notion-secondary">
                  {file.filetype?.split('/').pop()?.toUpperCase() || '—'}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm text-notion-secondary">
                  {file.associated_type}
                  {file.associated_label ? ` · ${file.associated_label}` : ''}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm text-notion-secondary">
                  {formatDate(file.uploaded_at?.split('T')[0])}
                </td>
                <td className="py-2 px-3 border-b border-notion-border text-sm text-notion-secondary">
                  {formatSize(file.size)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border">
                  <div className="row-actions flex gap-1">
                    <a href={`/${file.filepath}`} target="_blank" rel="noreferrer"
                      className="p-1 text-notion-secondary hover:text-notion-accent" title="Open"><ExternalLink size={14} /></a>
                    <button onClick={() => handleDelete(file.id)}
                      className="p-1 text-notion-secondary hover:text-red-500" title="Delete"><X size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
