import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Download, Upload, Building2, SlidersHorizontal, Palette,
  DatabaseBackup, ShieldCheck, Link2, Activity, Check,
} from 'lucide-react';
import { settings as settingsApi, account as accountApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';

function SectionHeader({ icon: Icon, title, desc }) {
  return (
    <div className="flex items-start gap-3">
      <div className="p-2 rounded-lg bg-notion-accent/10 text-notion-accent">
        <Icon size={16} />
      </div>
      <div>
        <h2 className="font-serif font-semibold text-notion-text">{title}</h2>
        {desc && <p className="text-xs text-notion-secondary mt-0.5">{desc}</p>}
      </div>
    </div>
  );
}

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
      <div className="flex items-start justify-between gap-3">
        <SectionHeader
          icon={Link2}
          title="Viewer access link"
          desc="Anyone with this link gets read-only access to Dashboard, Time Log, and Daily Reports — no account needed."
        />
        <span className={`status-badge whitespace-nowrap ${link ? 'bg-emerald-500/10 text-emerald-600' : 'bg-notion-hover text-notion-secondary'}`}>
          {link ? 'Active' : 'Not generated'}
        </span>
      </div>
      {link ? (
        <div className="flex gap-2 items-center">
          <input readOnly value={link} className="flex-1 px-3 py-2 text-xs border border-notion-border rounded-lg bg-notion-sidebar text-notion-text" />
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
        <label className="block text-xs text-notion-secondary mb-1">{label} <span className="opacity-60">(min. 8 characters)</span></label>
        <input
          type="password"
          value={value}
          onChange={e => setValue(e.target.value)}
          minLength={8}
          placeholder="New password"
          className="w-full px-3 py-2 text-sm border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent"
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

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded-lg bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent';

  if (loading) return (
    <div className="flex items-center justify-center h-full min-h-[50vh] text-notion-secondary animate-pulse gap-2">
      <Activity size={20} className="animate-spin" /> Loading settings...
    </div>
  );

  return (
    <div>
      <Breadcrumb items={[{ label: 'Settings' }]} />
      <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="text-sm text-notion-secondary mt-1">Your business profile, invoicing defaults, and account security.</p>
        </div>
        <button type="submit" form="settings-form" disabled={saving} className="btn-primary px-6 py-2 inline-flex items-center gap-1.5">
          {saving ? 'Saving…' : <><Check size={16} /> Save changes</>}
        </button>
      </div>

      <motion.div initial="hidden" animate="visible" variants={staggerContainer}>
        <form id="settings-form" onSubmit={handleSave} className="space-y-6 max-w-2xl">
          {/* Business info */}
          <motion.div custom={0} variants={fadeUp} className="notion-card space-y-4">
            <SectionHeader icon={Building2} title="Business information" desc="Shown on every invoice you send to a client." />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setting-your-name" className="block text-xs text-notion-secondary mb-1">Your name</label>
                <input id="setting-your-name" value={form.your_name} onChange={e => setForm(f => ({ ...f, your_name: e.target.value }))} className={inputCls} placeholder="Jane Smith" />
              </div>
              <div>
                <label htmlFor="setting-business-name" className="block text-xs text-notion-secondary mb-1">Business name</label>
                <input id="setting-business-name" value={form.business_name} onChange={e => setForm(f => ({ ...f, business_name: e.target.value }))} className={inputCls} placeholder="Smith Consulting" />
              </div>
              <div>
                <label htmlFor="setting-email" className="block text-xs text-notion-secondary mb-1">Email</label>
                <input id="setting-email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={inputCls} placeholder="jane@example.com" />
              </div>
              <div>
                <label htmlFor="setting-phone" className="block text-xs text-notion-secondary mb-1">Phone</label>
                <input id="setting-phone" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} placeholder="+1 555 000 0000" />
              </div>
            </div>
            <div>
              <label htmlFor="setting-address" className="block text-xs text-notion-secondary mb-1">Business address</label>
              <textarea id="setting-address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} rows={2} className={inputCls + ' resize-none'} placeholder="123 Main St, City, State 00000" />
            </div>
          </motion.div>

          {/* Defaults */}
          <motion.div custom={1} variants={fadeUp} className="notion-card space-y-4">
            <SectionHeader icon={SlidersHorizontal} title="Defaults" desc="Starting values for new entries and invoices — you can always override them individually." />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setting-default-rate" className="block text-xs text-notion-secondary mb-1">Default hourly rate ({form.currency_symbol || '$'})</label>
                <input id="setting-default-rate" type="number" step="0.01" min="0" value={form.default_rate} onChange={e => setForm(f => ({ ...f, default_rate: e.target.value }))} className={inputCls} placeholder="75.00" />
              </div>
              <div>
                <label htmlFor="setting-tax-rate" className="block text-xs text-notion-secondary mb-1">Default tax rate (%)</label>
                <input id="setting-tax-rate" type="number" step="0.1" min="0" value={form.tax_rate} onChange={e => setForm(f => ({ ...f, tax_rate: e.target.value }))} className={inputCls} placeholder="10" />
              </div>
              <div>
                <label htmlFor="setting-invoice-prefix" className="block text-xs text-notion-secondary mb-1">Invoice number prefix</label>
                <input id="setting-invoice-prefix" value={form.invoice_prefix} onChange={e => setForm(f => ({ ...f, invoice_prefix: e.target.value }))} className={inputCls} placeholder="INV-" />
              </div>
              <div>
                <label htmlFor="setting-currency-symbol" className="block text-xs text-notion-secondary mb-1">Currency symbol</label>
                <input id="setting-currency-symbol" value={form.currency_symbol} onChange={e => setForm(f => ({ ...f, currency_symbol: e.target.value }))} className={inputCls} placeholder="$" maxLength={3} />
              </div>
              <div>
                <label htmlFor="setting-date-format" className="block text-xs text-notion-secondary mb-1">Date format</label>
                <select id="setting-date-format" value={form.date_format} onChange={e => setForm(f => ({ ...f, date_format: e.target.value }))} className={inputCls}>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                </select>
              </div>
            </div>
          </motion.div>

          {/* Appearance */}
          <motion.div custom={2} variants={fadeUp} className="notion-card space-y-4">
            <SectionHeader icon={Palette} title="Appearance" />
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-notion-text">Dark mode</p>
                <p className="text-xs text-notion-secondary">Toggle dark or light theme</p>
              </div>
              <button
                type="button"
                onClick={toggle}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${dark ? 'bg-notion-accent' : 'bg-notion-border'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${dark ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
          </motion.div>

          {/* Data */}
          <motion.div custom={3} variants={fadeUp} className="notion-card space-y-3">
            <SectionHeader icon={DatabaseBackup} title="Backup & restore" desc="Your data, exportable anytime — nothing is locked into InvoiceOS." />
            <div className="flex gap-3">
              <button type="button" onClick={() => settingsApi.export()} className="btn-ghost text-sm inline-flex items-center gap-1.5">
                <Download size={14} /> Export JSON backup
              </button>
              <label className="btn-ghost text-sm cursor-pointer inline-flex items-center gap-1.5">
                <Upload size={14} /> Import JSON backup
                <input type="file" accept=".json" className="hidden" onChange={handleImport} />
              </label>
            </div>
            <p className="text-xs text-notion-secondary">
              Importing replaces your current clients, time entries, reports, and invoices with the contents of the backup file.
            </p>
          </motion.div>
        </form>

        {/* Security — separate from main form, not submitted with it */}
        <motion.div custom={4} variants={fadeUp} className="notion-card space-y-4 max-w-2xl mt-6">
          <SectionHeader icon={ShieldCheck} title="Security" desc="Change the password for your account." />
          <PasswordField label="Password" />
        </motion.div>

        <motion.div custom={5} variants={fadeUp} className="notion-card max-w-2xl mt-6">
          <ViewerLinkSection />
        </motion.div>
      </motion.div>
    </div>
  );
}
