import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, Square, Menu, Plus, Clock, Receipt, CreditCard, FileText, ChevronDown
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';

const CREATE_ITEMS = [
  { label: 'Log Time',     icon: Clock,     path: '/time-log' },
  { label: 'New Invoice',  icon: Receipt,   path: '/invoices' },
  { label: 'Add Expense',  icon: CreditCard,path: '/expenses' },
  { label: 'New Estimate', icon: FileText,  path: '/estimates', divider: true },
];

export default function Header({ onOpenSearch, setMobileOpen }) {
  const { auth } = useAuth();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // ── Live timer sync from localStorage ──────────────────────────────────
  const [timerActive, setTimerActive] = useState(false);
  const [timerTask, setTimerTask]     = useState('');
  const [elapsed, setElapsed]         = useState(0);

  const syncTimer = () => {
    try {
      const raw = localStorage.getItem('invoiceos_active_timer');
      if (raw) {
        const t = JSON.parse(raw);
        if (t.active && t.startTime) {
          setTimerActive(true);
          setTimerTask(t.task || '');
          setElapsed(Math.floor((Date.now() - t.startTime) / 1000));
          return;
        }
      }
    } catch (_) {}
    setTimerActive(false);
    setElapsed(0);
  };

  useEffect(() => {
    syncTimer();
    const iv = setInterval(syncTimer, 1000);
    window.addEventListener('storage', syncTimer);
    window.addEventListener('timer-change', syncTimer);
    return () => {
      clearInterval(iv);
      window.removeEventListener('storage', syncTimer);
      window.removeEventListener('timer-change', syncTimer);
    };
  }, []);

  const fmtTime = (s) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
    return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  };

  const stopTimer = () => {
    localStorage.removeItem('invoiceos_active_timer');
    window.dispatchEvent(new CustomEvent('timer-change'));
    navigate('/time-log');
  };

  // ── Close menu on outside click ────────────────────────────────────────
  useEffect(() => {
    const handler = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleCreate = (path) => {
    setMenuOpen(false);
    navigate(path);
  };

  return (
    <header className="
      h-11 border-b border-border bg-surface
      px-4 flex items-center justify-between
      sticky top-0 z-30 print:hidden flex-shrink-0
    ">

      {/* Left: mobile hamburger + search trigger */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setMobileOpen && setMobileOpen(true)}
          className="p-1.5 rounded text-muted hover:text-ink hover:bg-surface2 transition-colors md:hidden"
          title="Open menu"
        >
          <Menu size={16} />
        </button>

        <button
          id="global-search-trigger"
          onClick={onOpenSearch}
          className="
            flex items-center gap-2 px-2.5 py-1.5 rounded
            bg-canvas border border-border
            text-muted hover:text-ink hover:border-accent/30
            transition-colors text-xs font-sans font-medium
            w-44 sm:w-56 md:w-72
          "
        >
          <Search size={13} className="flex-shrink-0" />
          <span className="truncate flex-1 text-left">Search…</span>
          <kbd className="hidden sm:inline text-[10px] font-mono text-muted border border-border rounded px-1 py-0.5 bg-surface">⌘K</kbd>
        </button>
      </div>

      {/* Center: live timer — only when running */}
      <div className="hidden lg:flex items-center">
        {timerActive ? (
          <div className="flex items-center gap-2.5 px-3 py-1 rounded border border-border bg-surface2">
            {/* Pulse dot */}
            <span className="relative flex h-2 w-2 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-accent" />
            </span>
            <span className="font-mono text-xs font-semibold text-ink tracking-wider">
              {fmtTime(elapsed)}
            </span>
            {timerTask && (
              <span className="text-xs text-muted truncate max-w-[120px]">{timerTask}</span>
            )}
            <button
              onClick={stopTimer}
              className="p-1 rounded bg-accent text-white hover:bg-accent-hover transition-colors"
              title="Stop timer"
            >
              <Square size={11} fill="currentColor" />
            </button>
          </div>
        ) : (
          <Link
            to="/time-log"
            className="flex items-center gap-1.5 text-xs text-muted hover:text-ink font-medium px-2 py-1 rounded hover:bg-surface2 transition-colors"
          >
            <Clock size={13} />
            Start timer
          </Link>
        )}
      </div>

      {/* Right: Create button */}
      {auth?.role !== 'viewer' && (
        <div className="relative" ref={menuRef}>
          <button
            id="header-create-btn"
            onClick={() => setMenuOpen(!menuOpen)}
            className="btn btn-primary btn-sm flex items-center gap-1"
          >
            <Plus size={13} />
            <span className="hidden sm:inline">Create</span>
            <ChevronDown size={11} className="opacity-70" />
          </button>

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.12 }}
                className="absolute right-0 mt-1.5 w-44 bg-surface border border-border rounded-lg shadow-menu py-1 z-50"
              >
                {CREATE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.path}
                      onClick={() => handleCreate(item.path)}
                      className={`
                        w-full px-3 py-1.5 text-left flex items-center gap-2
                        text-xs font-sans font-medium text-ink
                        hover:bg-surface2 transition-colors
                        ${item.divider ? 'border-t border-border mt-1 pt-2' : ''}
                      `}
                    >
                      <Icon size={13} className="text-muted flex-shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </header>
  );
}
