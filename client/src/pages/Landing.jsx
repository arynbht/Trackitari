import { useNavigate } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext.jsx';

const FEATURES = [
  {
    icon: '◷',
    title: 'Time Tracking',
    desc: 'Log hours with a live timer, track tasks by client and project, and export detailed reports.',
  },
  {
    icon: '📋',
    title: 'Daily Reports',
    desc: 'Write end-of-day summaries with task breakdowns so your work is always documented.',
  },
  {
    icon: '🧾',
    title: 'Invoicing',
    desc: 'Generate professional invoices from logged time entries and track payment status.',
  },
];

export default function Landing() {
  const navigate = useNavigate();
  const { dark, toggle } = useTheme();

  return (
    <div className="min-h-screen bg-white dark:bg-[#191919] flex flex-col">
      {/* Nav */}
      <header className="flex items-center justify-between px-8 py-5 border-b border-notion-border dark:border-[#2f2f2f]">
        <span className="font-bold text-lg text-notion-text dark:text-[#e6e6e4] tracking-tight">InvoiceOS</span>
        <div className="flex items-center gap-3">
          <button
            onClick={toggle}
            className="p-1.5 rounded hover:bg-notion-hover dark:hover:bg-[#2a2a2a] text-notion-secondary dark:text-[#888886] text-sm"
            title="Toggle dark mode"
          >
            {dark ? '☀' : '🌙'}
          </button>
          <button
            onClick={() => navigate('/login')}
            className="btn-ghost px-4 py-1.5 text-sm"
          >
            Sign in
          </button>
          <button
            onClick={() => navigate('/register')}
            className="btn-primary px-5 py-1.5 text-sm"
          >
            Create account
          </button>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 text-center py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-notion-accent uppercase tracking-widest mb-4">
            Time tracking &amp; invoicing
          </p>
          <h1 className="text-5xl font-bold text-notion-text dark:text-[#e6e6e4] leading-tight mb-5">
            Your work, clearly<br />accounted for.
          </h1>
          <p className="text-base text-notion-secondary dark:text-[#888886] mb-10 max-w-lg mx-auto leading-relaxed">
            InvoiceOS helps freelancers and contractors track time, write daily reports, and generate invoices — all in one clean workspace.
          </p>
          <button
            onClick={() => navigate('/register')}
            className="btn-primary px-8 py-2.5 text-sm"
          >
            Create your workspace →
          </button>
        </div>

        {/* Feature cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-20 max-w-3xl w-full text-left">
          {FEATURES.map(({ icon, title, desc }) => (
            <div
              key={title}
              className="p-5 border border-notion-border dark:border-[#2f2f2f] rounded-xl bg-notion-sidebar dark:bg-[#1e1e1e]"
            >
              <span className="text-2xl mb-3 block">{icon}</span>
              <h3 className="text-sm font-semibold text-notion-text dark:text-[#e6e6e4] mb-1">{title}</h3>
              <p className="text-xs text-notion-secondary dark:text-[#888886] leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center py-6 text-xs text-notion-secondary dark:text-[#555553] border-t border-notion-border dark:border-[#2f2f2f]">
        InvoiceOS — built for your workflow
      </footer>
    </div>
  );
}
