import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Search, Play, Square, Menu, Plus, Clock,
  Receipt, CreditCard, Users, ClipboardList, Sun, Moon,
  ChevronDown
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatHours } from '../../utils/formatters.js';

export default function Header({ onOpenSearch, setMobileOpen }) {
  const { dark, toggle } = useTheme();
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Live Timer State (read from localStorage so it syncs across pages)
  const [timerActive, setTimerActive] = useState(false);
  const [timerStart, setTimerStart] = useState(null);
  const [timerTask, setTimerTask] = useState('');
  const [timerClient, setTimerClient] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Read active timer from localStorage
  const syncTimer = () => {
    try {
      const stored = localStorage.getItem('invoiceos_active_timer');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.active && parsed.startTime) {
          setTimerActive(true);
          setTimerStart(parsed.startTime);
          setTimerTask(parsed.task || 'Active Task');
          setTimerClient(parsed.clientName || '');
          const now = Date.now();
          setElapsedSeconds(Math.floor((now - parsed.startTime) / 1000));
          return;
        }
      }
    } catch (_) {}
    setTimerActive(false);
    setElapsedSeconds(0);
  };

  useEffect(() => {
    syncTimer();
    const interval = setInterval(() => {
      syncTimer();
    }, 1000);
    window.addEventListener('storage', syncTimer);
    window.addEventListener('timer-change', syncTimer);
    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', syncTimer);
      window.removeEventListener('timer-change', syncTimer);
    };
  }, []);

  // Format seconds to HH:MM:SS
  const formatTimerString = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStopHeaderTimer = () => {
    localStorage.removeItem('invoiceos_active_timer');
    window.dispatchEvent(new CustomEvent('timer-change'));
    navigate('/time-log');
  };

  // Close create menu on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setCreateMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="h-14 border-b border-notion-border bg-notion-sidebar/80 backdrop-blur-md px-4 md:px-6 flex items-center justify-between sticky top-0 z-30 print:hidden">
      {/* Left: Mobile Menu & Search Trigger */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setMobileOpen && setMobileOpen(true)}
          className="p-1.5 rounded-xl hover:bg-notion-hover text-notion-secondary md:hidden"
          title="Open menu"
        >
          <Menu size={20} />
        </button>

        {/* Global Search Bar Trigger */}
        <button
          onClick={onOpenSearch}
          className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-notion-bg/80 border border-notion-border text-notion-secondary hover:text-notion-text hover:border-orange-500/40 transition-all text-xs font-medium w-48 sm:w-64 md:w-80 shadow-xs"
        >
          <Search size={14} className="text-notion-secondary flex-shrink-0" />
          <span className="truncate flex-1 text-left">Search anything in InvoiceOS...</span>
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-semibold text-notion-secondary bg-notion-sidebar border border-notion-border rounded shadow-2xs">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Middle: Active Live Stopwatch Widget */}
      <div className="hidden lg:flex items-center">
        {timerActive ? (
          <div className="flex items-center gap-3 px-3 py-1.5 rounded-full bg-orange-500/10 border border-orange-500/30 animate-pulse-subtle">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500"></span>
            </span>
            <span className="text-xs font-bold text-orange-600 dark:text-orange-400 font-mono tracking-wider">
              {formatTimerString(elapsedSeconds)}
            </span>
            <span className="text-xs text-notion-text font-medium truncate max-w-[140px]">
              {timerTask}
            </span>
            <button
              onClick={handleStopHeaderTimer}
              className="p-1 rounded-full bg-orange-500 text-white hover:bg-orange-600 transition-colors"
              title="Stop timer & review entry"
            >
              <Square size={12} fill="currentColor" />
            </button>
          </div>
        ) : (
          <Link
            to="/time-log"
            className="flex items-center gap-1.5 text-xs font-semibold text-notion-secondary hover:text-orange-600 dark:hover:text-orange-400 transition-colors px-3 py-1.5 rounded-full hover:bg-notion-hover"
          >
            <Clock size={14} /> Start Timer
          </Link>
        )}
      </div>

      {/* Right: Quick Actions, Theme, Profile */}
      <div className="flex items-center gap-2">
        {/* Quick Create + Menu */}
        {auth?.role !== 'viewer' && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setCreateMenuOpen(!createMenuOpen)}
              className="flex items-center gap-1.5 btn-primary text-xs py-1.5 px-3 shadow-xs hover:scale-105 transition-transform"
            >
              <Plus size={14} />
              <span className="hidden sm:inline font-semibold">Create</span>
              <ChevronDown size={12} className="opacity-70" />
            </button>

            {createMenuOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-notion-sidebar border border-notion-border rounded-xl shadow-xl py-1.5 z-50 text-xs animate-in fade-in zoom-in-95">
                <button
                  onClick={() => { setCreateMenuOpen(false); navigate('/time-log'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-notion-text hover:bg-notion-hover transition-colors font-medium text-left"
                >
                  <Clock size={14} className="text-orange-500" /> Log Time Entry
                </button>
                <button
                  onClick={() => { setCreateMenuOpen(false); navigate('/invoices'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-notion-text hover:bg-notion-hover transition-colors font-medium text-left"
                >
                  <Receipt size={14} className="text-emerald-500" /> New Invoice
                </button>
                <button
                  onClick={() => { setCreateMenuOpen(false); navigate('/expenses'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-notion-text hover:bg-notion-hover transition-colors font-medium text-left"
                >
                  <CreditCard size={14} className="text-purple-500" /> Add Expense
                </button>
                <button
                  onClick={() => { setCreateMenuOpen(false); navigate('/clients'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-notion-text hover:bg-notion-hover transition-colors font-medium text-left"
                >
                  <Users size={14} className="text-blue-500" /> Add Client
                </button>
                <button
                  onClick={() => { setCreateMenuOpen(false); navigate('/daily-reports'); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-notion-text hover:bg-notion-hover transition-colors font-medium text-left"
                >
                  <ClipboardList size={14} className="text-amber-500" /> Daily Report
                </button>
              </div>
            )}
          </div>
        )}

        {/* Theme Toggle */}
        <button
          onClick={toggle}
          className="p-2 rounded-xl text-notion-secondary hover:text-notion-text hover:bg-notion-hover transition-colors"
          title="Toggle Theme"
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
    </header>
  );
}
