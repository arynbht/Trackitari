import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Clock, ClipboardList, Receipt, Sun, Moon, ShieldCheck, Link2, Users2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';
import { fadeUp, staggerContainer, VIEWPORT } from '../utils/motion.js';

const FEATURES = [
  {
    icon: Clock,
    title: 'Time Tracking',
    desc: 'Log hours with a live timer, organize entries by client and project, and pull any date range into an invoice in one click.',
  },
  {
    icon: ClipboardList,
    title: 'Daily Reports',
    desc: 'Write end-of-day summaries with task breakdowns, so the work you did is documented the moment it happens — not reconstructed later.',
  },
  {
    icon: Receipt,
    title: 'Invoicing',
    desc: 'Generate clean, branded invoices straight from logged time, track payment status, and share a read-only link — no PDF email attachments needed.',
  },
  {
    icon: Users2,
    title: 'Client Management',
    desc: 'Keep contract terms, rates, and a full history of hours, invoices, and reports for every client in one place.',
  },
  {
    icon: Link2,
    title: 'Shareable Links',
    desc: 'Give a client or stakeholder a read-only view of an invoice or your whole workspace — no account or login required on their end.',
  },
  {
    icon: ShieldCheck,
    title: 'Your Own Workspace',
    desc: 'Every account is fully isolated. Your clients, time entries, and invoices are never visible to anyone outside your workspace.',
  },
];

const STEPS = [
  { n: '01', title: 'Log your time', desc: 'Track hours as you work, or write a quick daily report at the end of the day.' },
  { n: '02', title: 'Build the invoice', desc: 'Pick a client and a date range — InvoiceOS pulls in the matching entries automatically.' },
  { n: '03', title: 'Share and get paid', desc: 'Send a clean, view-only link or print to PDF, then track the balance until it’s settled.' },
];

export default function Landing() {
  const navigate = useNavigate();
  const { dark, toggle } = useTheme();

  return (
    <div className="min-h-screen warm-gradient-bg flex flex-col relative overflow-hidden">
      <div className="grain-overlay" />

      {/* Nav */}
      <header className="flex items-center justify-between px-8 py-5 border-b border-notion-border relative z-10">
        <span className="font-serif font-bold text-lg text-notion-text tracking-tight">InvoiceOS</span>
        <div className="flex items-center gap-3">
          <button
            onClick={toggle}
            className="p-1.5 rounded hover:bg-notion-hover text-notion-secondary"
            title="Toggle dark mode"
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button onClick={() => navigate('/login')} className="btn-ghost px-4 py-1.5 text-sm">
            Sign in
          </button>
          <button onClick={() => navigate('/register')} className="btn-primary px-5 py-1.5 text-sm">
            Create account
          </button>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1 relative z-10">
        <div className="flex flex-col items-center text-center px-6 py-20">
          <motion.div className="max-w-2xl" initial="hidden" animate="visible" variants={staggerContainer}>
            <motion.p custom={0} variants={fadeUp} className="text-xs font-medium text-notion-accent uppercase tracking-widest mb-4">
              Time tracking &amp; invoicing
            </motion.p>
            <motion.h1 custom={1} variants={fadeUp} className="text-5xl font-serif font-semibold text-notion-text leading-tight mb-5">
              Your work, clearly<br />accounted for.
            </motion.h1>
            <motion.p custom={2} variants={fadeUp} className="text-base text-notion-secondary mb-10 max-w-lg mx-auto leading-relaxed">
              InvoiceOS helps freelancers and contractors track time, document daily work, and turn logged hours into invoices clients can trust — all in one workspace built for the way you actually bill.
            </motion.p>
            <motion.div custom={3} variants={fadeUp} className="flex items-center justify-center gap-3">
              <button onClick={() => navigate('/register')} className="btn-primary px-8 py-2.5 text-sm">
                Create your workspace →
              </button>
              <button onClick={() => navigate('/login')} className="btn-ghost px-6 py-2.5 text-sm">
                Sign in
              </button>
            </motion.div>
          </motion.div>

          {/* Feature cards */}
          <motion.div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-20 max-w-4xl w-full text-left"
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT}
            variants={staggerContainer}
          >
            {FEATURES.map(({ icon: Icon, title, desc }, i) => (
              <motion.div
                key={title}
                custom={i}
                variants={fadeUp}
                className="card-lift p-5 border border-notion-border rounded-xl bg-notion-sidebar"
              >
                <Icon size={22} className="text-notion-accent mb-3" />
                <h3 className="text-sm font-semibold text-notion-text mb-1">{title}</h3>
                <p className="text-xs text-notion-secondary leading-relaxed">{desc}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>

        {/* How it works */}
        <div className="border-t border-notion-border px-6 py-20">
          <motion.div
            className="max-w-4xl mx-auto"
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT}
            variants={staggerContainer}
          >
            <motion.div custom={0} variants={fadeUp} className="text-center mb-12">
              <h2 className="text-3xl font-serif font-semibold text-notion-text mb-3">From logged hours to paid invoice</h2>
              <p className="text-sm text-notion-secondary max-w-md mx-auto">Three steps, no spreadsheets, no copy-pasting hours into a separate invoicing tool.</p>
            </motion.div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-8">
              {STEPS.map((step, i) => (
                <motion.div key={step.n} custom={i + 1} variants={fadeUp}>
                  <p className="font-mono text-sm text-notion-accent mb-2">{step.n}</p>
                  <h3 className="text-base font-semibold text-notion-text mb-1.5">{step.title}</h3>
                  <p className="text-sm text-notion-secondary leading-relaxed">{step.desc}</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>

        {/* Final CTA */}
        <motion.div
          className="border-t border-notion-border px-6 py-16 text-center"
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT}
          variants={fadeUp}
        >
          <h2 className="text-2xl font-serif font-semibold text-notion-text mb-3">Set up your workspace in under a minute.</h2>
          <p className="text-sm text-notion-secondary mb-6">No credit card, no setup call. Just your email and a password.</p>
          <button onClick={() => navigate('/register')} className="btn-primary px-8 py-2.5 text-sm">
            Create your workspace →
          </button>
        </motion.div>
      </main>

      {/* Footer */}
      <footer className="text-center py-6 text-xs text-notion-secondary border-t border-notion-border relative z-10">
        © {new Date().getFullYear()} InvoiceOS — built for your workflow
      </footer>
    </div>
  );
}
