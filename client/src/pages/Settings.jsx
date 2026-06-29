import { useState, useEffect } from 'react';
import { settings as settingsApi, account as accountApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

function ViewerLinkSection() {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    accountApi.getViewerLink().then(data => {
      setToken(data.token);
      setLoading(false);
    });
  }, []);

  const link = token ? `${window.location.origin}/viewer/${token}` : null;

  async function handleGenerate() {
    setBusy(true);
    try {
      const data = await accountApi.generateViewerLink();
      setToken(data.token);
      toast(token ? 'Viewer link regenerated — the old link no longer works' : 'Viewer link created');
    } catch {
      toast('Error creating viewer link', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    setBusy(true);
    try {
      await accountApi.revokeViewerLink();
      setToken(null);
      toast('Viewer link revoked');
    } catch {
      toast('Error revoking viewer link', 'error');
    } finally {
      setBusy(false);
    }
  }

  function handleCopy() {
    navigator.clipboard.writeText(link);
    toast('Link copied');
  }

  if (loading) return null;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Viewer access link</h2>
        <p className="text-xs text-notion-secondary dark:text-[#888886] mt-0.5">
          Anyone with this link gets read-only access to Dashboard, Time Log, and Daily Reports — no account needed.
        </p>
      </div>
      {link ? (
        <div className="flex gap-2 items-center">
          <input readOnly value={link} className="flex-1 px-3 py-2 text-xs border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-notion-sidebar dark:bg-[#252525] text-notion-text dark:text-[#e6e6e4]" />
          <button type="button" onClick={handleCopy} className="btn-ghost text-sm px-3 py-2">Copy</button>
          <button type="button" onClick={handleGenerate} disabled={busy} className="btn-ghost text-sm px-3 py-2">Regenerate</button>
          <button type="button" onClick={handleRevoke} disabled={busy} className="text-sm px-3 py-2 text-red-500 hover:text-red-600">Revoke</button>
        </div>
      ) : (
        <button type="button" onClick={handleGenerate} disabled={busy} className="btn-primary text-sm px-4 py-2">
          {busy ? 'Generating…' : 'Generate viewer link'}
        </button>
      )}
    </div>
  );
}

function PasswordField({ label }) {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  async function handleSave(e) {
    e.preventDefault();
    if (!value) return;
    setSaving(true);
    try {
      await settingsApi.changePassword(value);
      setValue('');
      toast(`${label} updated`);
    } catch (err) {
      toast(err.error || 'Error updating password', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="flex gap-2 items-end">
      <div className="flex-1">
        <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">{label}</label>
        <input
          type="password"
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder="New password"
          className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
        />
      </div>
      <button type="submit" disabled={saving || !value} className="btn-primary py-2 px-4 text-sm">
        {saving ? 'Saving…' : 'Update'}
      </button>
    </form>
  );
}

export default function Settings() {
  const [form, setForm] = useState({
    your_name: '', business_name: '', address: '', email: '', phone: '',
    default_rate: '', tax_rate: '', invoice_prefix: 'INV-',
    currency_symbol: '$', date_format: 'MM/DD/YYYY',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const { dark, toggle } = useTheme();

  useEffect(() => {
    settingsApi.get().then(data => {
      setForm(f => ({ ...f, ...data }));
      setLoading(false);
    });
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await settingsApi.update(form);
      toast('Settings saved');
    } catch {
      toast('Error saving settings', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        await settingsApi.import(data);
        toast('Data imported successfully');
      } catch {
        toast('Import failed — invalid file', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent';

  if (loading) return <div className="text-notion-secondary dark:text-[#888886] animate-pulse">Loading…</div>;

  return (
    <div>
      <Breadcrumb items={[{ label: 'Settings' }]} />
      <h1 className="page-title mb-6">Settings</h1>

      <form onSubmit={handleSave} className="space-y-6 max-w-2xl">
        {/* Business info */}
        <div className="notion-card space-y-4">
          <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Business information</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Your name</label>
              <input value={form.your_name} onChange={e => setForm(f => ({ ...f, your_name: e.target.value }))} className={inputCls} placeholder="Jane Smith" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Business name</label>
              <input value={form.business_name} onChange={e => setForm(f => ({ ...f, business_name: e.target.value }))} className={inputCls} placeholder="Smith Consulting" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Email</label>
              <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={inputCls} placeholder="jane@example.com" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Phone</label>
              <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} placeholder="+1 555 000 0000" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Business address</label>
            <textarea value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} rows={2} className={inputCls + ' resize-none'} placeholder="123 Main St, City, State 00000" />
          </div>
        </div>

        {/* Defaults */}
        <div className="notion-card space-y-4">
          <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Defaults</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Default hourly rate ($)</label>
              <input type="number" step="0.01" min="0" value={form.default_rate} onChange={e => setForm(f => ({ ...f, default_rate: e.target.value }))} className={inputCls} placeholder="75.00" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Default tax rate (%)</label>
              <input type="number" step="0.1" min="0" value={form.tax_rate} onChange={e => setForm(f => ({ ...f, tax_rate: e.target.value }))} className={inputCls} placeholder="10" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Invoice number prefix</label>
              <input value={form.invoice_prefix} onChange={e => setForm(f => ({ ...f, invoice_prefix: e.target.value }))} className={inputCls} placeholder="INV-" />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Currency symbol</label>
              <input value={form.currency_symbol} onChange={e => setForm(f => ({ ...f, currency_symbol: e.target.value }))} className={inputCls} placeholder="$" maxLength={3} />
            </div>
            <div>
              <label className="block text-xs text-notion-secondary dark:text-[#888886] mb-1">Date format</label>
              <select value={form.date_format} onChange={e => setForm(f => ({ ...f, date_format: e.target.value }))} className={inputCls}>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </select>
            </div>
          </div>
        </div>

        {/* Appearance */}
        <div className="notion-card">
          <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4] mb-4">Appearance</h2>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-notion-text dark:text-[#e6e6e4]">Dark mode</p>
              <p className="text-xs text-notion-secondary dark:text-[#888886]">Toggle dark or light theme</p>
            </div>
            <button
              type="button"
              onClick={toggle}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${dark ? 'bg-notion-accent' : 'bg-notion-border dark:bg-[#3a3a3a]'}`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${dark ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
        </div>

        {/* Data */}
        <div className="notion-card space-y-3">
          <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Data</h2>
          <div className="flex gap-3">
            <button type="button" onClick={() => settingsApi.export()} className="btn-ghost text-sm">
              ⬇ Export JSON backup
            </button>
            <label className="btn-ghost text-sm cursor-pointer">
              ⬆ Import JSON backup
              <input type="file" accept=".json" className="hidden" onChange={handleImport} />
            </label>
          </div>
          <p className="text-xs text-notion-secondary dark:text-[#888886]">
            Export all your data as a JSON file. Import to restore from a backup.
          </p>
        </div>

        <button type="submit" disabled={saving} className="btn-primary px-6 py-2">
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </form>

      {/* Security — separate from main form, not submitted with it */}
      <div className="notion-card space-y-4 max-w-2xl mt-6">
        <div>
          <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">Security</h2>
          <p className="text-xs text-notion-secondary dark:text-[#888886] mt-0.5">
            Change the password for your account.
          </p>
        </div>
        <PasswordField label="Password" />
      </div>

      <div className="notion-card max-w-2xl mt-6">
        <ViewerLinkSection />
      </div>
    </div>
  );
}
