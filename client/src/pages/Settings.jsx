import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Download, Upload, Building2, SlidersHorizontal, Palette,
  DatabaseBackup, ShieldCheck, Link2, Activity, Check, Plug, FileInput,
} from 'lucide-react';
import { settings as settingsApi, account as accountApi, integrations as integrationsApi } from '../utils/api.js';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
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
  const [integrations, setIntegrations] = useState({ slack_webhook_url: '', outbound_webhook_url: '' });
  const [intSaving, setIntSaving] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const toast = useToast();
  const { dark, toggle } = useTheme();
  const { auth } = useAuth();
  const isAdmin = auth?.role === 'admin';

  useEffect(() => {
    settingsApi.get().then(data => {
      setForm(f => ({ ...f, ...data }));
      setLoading(false);
    });
    if (isAdmin) {
      integrationsApi.get().then(data => setIntegrations(i => ({ ...i, ...data }))).catch(() => {});
    }
  }, [isAdmin]);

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

  async function handleIntegrationsSave(e) {
    e.preventDefault();
    setIntSaving(true);
    try {
      await integrationsApi.update(integrations);
      toast('Integration settings saved');
    } catch {
      toast('Error saving integrations', 'error');
    } finally {
      setIntSaving(false);
    }
  }

  async function handleTestSlack() {
    setTestingSlack(true);
    try {
      await integrationsApi.testSlack();
      toast('Slack test message sent');
    } catch (err) {
      toast(err.error || 'Slack test failed — check your webhook URL', 'error');
    } finally {
      setTestingSlack(false);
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

  const inputCls = 'w-full px-3 py-2 text-sm border border-notion-border rounded-xl bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent transition-colors shadow-sm';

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
        {isAdmin && (
          <button type="submit" form="settings-form" disabled={saving} className="btn-primary px-6 py-2 inline-flex items-center gap-1.5">
            {saving ? 'Saving…' : <><Check size={16} /> Save changes</>}
          </button>
        )}
      </div>

      <motion.div initial="hidden" animate="visible" variants={staggerContainer}>
        <form id="settings-form" onSubmit={handleSave} className="space-y-6 max-w-2xl">
          {/* Business info — admin only */}
          {isAdmin && <motion.div custom={0} variants={fadeUp} className="notion-card space-y-4">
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
          </motion.div>}

          {/* Defaults — admin only */}
          {isAdmin && <motion.div custom={1} variants={fadeUp} className="notion-card space-y-4">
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
          </motion.div>}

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

          {/* Data — admin only */}
          {isAdmin && <motion.div custom={3} variants={fadeUp} className="notion-card space-y-3">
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
          </motion.div>}
        </form>

        {/* Security — separate from main form, not submitted with it */}
        <motion.div custom={4} variants={fadeUp} className="notion-card space-y-4 max-w-2xl mt-6">
          <SectionHeader icon={ShieldCheck} title="Security" desc="Change the password for your account." />
          <PasswordField label="Password" />
        </motion.div>

        {/* Integrations — admin only */}
        {isAdmin && (
          <motion.div custom={5} variants={fadeUp} className="notion-card space-y-4 max-w-2xl mt-6">
            <SectionHeader icon={Plug} title="Integrations" desc="Connect external services for notifications and accounting exports." />
            <form onSubmit={handleIntegrationsSave} className="space-y-4">
              <div>
                <label className="block text-xs text-notion-secondary mb-1">Slack incoming webhook URL</label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={integrations.slack_webhook_url}
                    onChange={e => setIntegrations(i => ({ ...i, slack_webhook_url: e.target.value }))}
                    className={inputCls + ' flex-1'}
                    placeholder="https://hooks.slack.com/services/..."
                  />
                  <button type="button" onClick={handleTestSlack} disabled={testingSlack || !integrations.slack_webhook_url} className="btn-ghost text-sm flex-shrink-0">
                    {testingSlack ? 'Sending…' : 'Test'}
                  </button>
                </div>
                <p className="text-xs text-notion-secondary mt-1">Fires on invoice paid, budget threshold hit, and timer events.</p>
              </div>
              <div>
                <label className="block text-xs text-notion-secondary mb-1">Outbound webhook URL</label>
                <input
                  type="url"
                  value={integrations.outbound_webhook_url}
                  onChange={e => setIntegrations(i => ({ ...i, outbound_webhook_url: e.target.value }))}
                  className={inputCls}
                  placeholder="https://your-service.com/webhook"
                />
                <p className="text-xs text-notion-secondary mt-1">POSTs JSON payloads on key events.</p>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="flex gap-2">
                  <button type="button" onClick={() => integrationsApi.exportCSV('quickbooks')} className="btn-ghost text-xs">Export QuickBooks CSV</button>
                  <button type="button" onClick={() => integrationsApi.exportCSV('xero')} className="btn-ghost text-xs">Export Xero CSV</button>
                </div>
                <button type="submit" disabled={intSaving} className="btn-primary text-sm">
                  {intSaving ? 'Saving…' : <><Check size={14} /> Save integrations</>}
                </button>
              </div>
            </form>
          </motion.div>
        )}

        {/* Data import — admin only */}
        {isAdmin && (
          <motion.div custom={6} variants={fadeUp} className="notion-card space-y-3 max-w-2xl mt-6">
            <SectionHeader icon={FileInput} title="Import data" desc="Import time entries from other tools." />
            <Link to="/import-data" className="btn-ghost text-sm inline-flex items-center gap-1.5">
              <FileInput size={14} /> Open import tool
            </Link>
          </motion.div>
        )}

      </motion.div>
    </div>
  );
}
