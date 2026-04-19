import { useState, useEffect } from 'react';
import { files as filesApi } from '../utils/api.js';
import { formatDate } from '../utils/formatters.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';

function formatSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileIcon(type = '') {
  if (type.includes('pdf')) return '📄';
  if (type.includes('image')) return '🖼';
  if (type.includes('zip')) return '🗜';
  if (type.includes('word') || type.includes('document')) return '📝';
  if (type.includes('sheet') || type.includes('excel')) return '📊';
  if (type.includes('text') || type.includes('csv')) return '📃';
  return '📁';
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
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="page-title">Files</h1>
          <p className="text-xs text-notion-secondary dark:text-[#888886]">
            {fileList.length} files · {formatSize(totalSize)} total
          </p>
        </div>
        <label className={`btn-primary cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          {uploading ? 'Uploading…' : '+ Upload file'}
          <input type="file" className="hidden" onChange={handleUpload} disabled={uploading} />
        </label>
      </div>

      <div className="border border-notion-border dark:border-[#2f2f2f] rounded-lg overflow-hidden">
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
            {loading && <tr><td colSpan={7} className="text-center py-8 text-notion-secondary dark:text-[#888886]">Loading…</td></tr>}
            {!loading && fileList.length === 0 && (
              <tr><td colSpan={7} className="text-center py-8 text-notion-secondary dark:text-[#888886]">
                No files uploaded yet.
              </td></tr>
            )}
            {fileList.map(file => (
              <tr key={file.id} className="group">
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-center">{fileIcon(file.filetype)}</td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <a href={`/${file.filepath}`} target="_blank" rel="noreferrer"
                    className="text-notion-accent hover:underline text-sm truncate block max-w-xs">
                    {file.filename}
                  </a>
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-xs text-notion-secondary dark:text-[#888886]">
                  {file.filetype?.split('/').pop()?.toUpperCase() || '—'}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm text-notion-secondary dark:text-[#888886]">
                  {file.associated_type}
                  {file.associated_label ? ` · ${file.associated_label}` : ''}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm text-notion-secondary dark:text-[#888886]">
                  {formatDate(file.uploaded_at?.split('T')[0])}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f] text-sm text-notion-secondary dark:text-[#888886]">
                  {formatSize(file.size)}
                </td>
                <td className="py-2 px-3 border-b border-notion-border dark:border-[#2f2f2f]">
                  <div className="row-actions flex gap-1">
                    <a href={`/${file.filepath}`} target="_blank" rel="noreferrer"
                      className="p-1 text-xs text-notion-secondary hover:text-notion-accent" title="Open">↗</a>
                    <button onClick={() => handleDelete(file.id)}
                      className="p-1 text-xs text-notion-secondary hover:text-red-500" title="Delete">✕</button>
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
