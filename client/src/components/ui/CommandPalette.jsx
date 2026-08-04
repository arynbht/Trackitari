import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, Clock, Users, Receipt, CreditCard, FolderOpen,
  FileText, ClipboardList, BarChart2, LayoutDashboard,
  Plus, Settings, ArrowRight, X
} from 'lucide-react';
import { searchApi } from '../../utils/api.js';
import { formatCurrency } from '../../utils/formatters.js';

const QUICK_NAV = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Time Log', path: '/time-log', icon: Clock },
  { label: 'Daily Reports', path: '/daily-reports', icon: ClipboardList },
  { label: 'Clients', path: '/clients', icon: Users },
  { label: 'Expenses', path: '/expenses', icon: CreditCard },
  { label: 'Invoices', path: '/invoices', icon: Receipt },
  { label: 'Estimates', path: '/estimates', icon: FileText },
  { label: 'Reports', path: '/reports', icon: BarChart2 },
  { label: 'Files', path: '/files', icon: FolderOpen },
  { label: 'Settings', path: '/settings', icon: Settings },
];

export default function CommandPalette({ isOpen, onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  // Listen for Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          // Open command palette
          const openEvent = new CustomEvent('open-command-palette');
          window.dispatchEvent(openEvent);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setQuery('');
      setResults(null);
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Debounced search query
  useEffect(() => {
    if (!query.trim() || query.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      searchApi.query(query)
        .then((res) => {
          setResults(res);
          setSelectedIndex(0);
        })
        .catch(() => setResults(null))
        .finally(() => setLoading(false));
    }, 200);

    return () => clearTimeout(timer);
  }, [query]);

  // Flatten items for keyboard navigation
  const getFlatList = () => {
    if (!query || !results) {
      return QUICK_NAV.map(item => ({ ...item, type: 'nav' }));
    }

    const flat = [];
    if (results.clients?.length) {
      results.clients.forEach(c => flat.push({ type: 'client', title: c.name, sub: `Client · ${c.contract_type || 'Hourly'}`, path: `/clients/${c.id}`, icon: Users }));
    }
    if (results.projects?.length) {
      results.projects.forEach(p => flat.push({ type: 'project', title: p.name, sub: `Project · ${p.client_name || 'No Client'}`, path: `/clients`, icon: FolderOpen }));
    }
    if (results.invoices?.length) {
      results.invoices.forEach(i => flat.push({ type: 'invoice', title: i.invoice_number, sub: `Invoice · ${i.client_name || 'Client'} · ${formatCurrency(i.total)}`, path: `/invoices`, icon: Receipt }));
    }
    if (results.estimates?.length) {
      results.estimates.forEach(e => flat.push({ type: 'estimate', title: e.estimate_number, sub: `Estimate · ${e.client_name || 'Client'} · ${formatCurrency(e.total)}`, path: `/estimates`, icon: FileText }));
    }
    if (results.dailyReports?.length) {
      results.dailyReports.forEach(r => flat.push({ type: 'report', title: `Daily Report (${r.date})`, sub: r.summary ? r.summary.substring(0, 50) + '...' : 'Report', path: `/daily-reports`, icon: ClipboardList }));
    }
    if (results.timeEntries?.length) {
      results.timeEntries.forEach(te => flat.push({ type: 'entry', title: te.task || te.project || 'Time Entry', sub: `${te.date} · ${te.hours} hrs · ${te.client_name || 'Client'}`, path: `/time-log`, icon: Clock }));
    }
    if (results.expenses?.length) {
      results.expenses.forEach(ex => flat.push({ type: 'expense', title: ex.category, sub: `${ex.date} · ${formatCurrency(ex.amount)} · ${ex.notes || 'Expense'}`, path: `/expenses`, icon: CreditCard }));
    }
    return flat;
  };

  const flatList = getFlatList();

  const handleSelect = (item) => {
    if (!item) return;
    onClose();
    if (item.path) {
      navigate(item.path);
    }
  };

  const handleKeyDownInput = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % Math.max(1, flatList.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + flatList.length) % Math.max(1, flatList.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatList[selectedIndex]) {
        handleSelect(flatList[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 md:pt-24 px-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm"
          onClick={onClose}
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: -10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -10 }}
          transition={{ duration: 0.15 }}
          className="relative w-full max-w-2xl bg-notion-sidebar border border-notion-border rounded-2xl shadow-2xl overflow-hidden z-10 flex flex-col max-h-[80vh]"
        >
          {/* Input Bar */}
          <div className="flex items-center px-4 py-3.5 border-b border-notion-border bg-notion-bg/60">
            <Search size={20} className="text-notion-secondary mr-3 flex-shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDownInput}
              placeholder="Search clients, invoices, projects, time entries... (or navigate)"
              className="w-full bg-transparent text-notion-text placeholder-notion-secondary text-base focus:outline-none"
            />
            {query && (
              <button onClick={() => setQuery('')} className="p-1 text-notion-secondary hover:text-notion-text mr-2">
                <X size={16} />
              </button>
            )}
            <kbd className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono font-semibold text-notion-secondary bg-notion-hover border border-notion-border rounded shadow-xs">
              ESC
            </kbd>
          </div>

          {/* Body List */}
          <div className="overflow-y-auto p-2 flex-1 space-y-1">
            {loading ? (
              <div className="p-8 text-center text-sm text-notion-secondary animate-pulse">
                Searching InvoiceOS...
              </div>
            ) : flatList.length === 0 ? (
              <div className="p-8 text-center text-sm text-notion-secondary">
                No matching results found for "{query}".
              </div>
            ) : (
              <div>
                {!query && (
                  <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-notion-secondary">
                    Quick Navigation
                  </p>
                )}
                {flatList.map((item, idx) => {
                  const Icon = item.icon || ArrowRight;
                  const isSelected = idx === selectedIndex;
                  return (
                    <div
                      key={idx}
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                        isSelected ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 font-medium' : 'hover:bg-notion-hover text-notion-text'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`p-2 rounded-lg flex-shrink-0 ${isSelected ? 'bg-orange-500 text-white' : 'bg-notion-hover text-notion-secondary'}`}>
                          <Icon size={16} />
                        </div>
                        <div className="truncate">
                          <p className="text-sm font-semibold truncate">{item.title || item.label}</p>
                          {item.sub && <p className="text-xs text-notion-secondary truncate">{item.sub}</p>}
                        </div>
                      </div>
                      <ArrowRight size={14} className={`flex-shrink-0 transition-transform ${isSelected ? 'translate-x-1 opacity-100' : 'opacity-0'}`} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer Shortcuts */}
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-notion-border bg-notion-bg/40 text-xs text-notion-secondary">
            <div className="flex items-center gap-3">
              <span><kbd className="font-mono bg-notion-hover px-1 rounded">↑↓</kbd> Navigate</span>
              <span><kbd className="font-mono bg-notion-hover px-1 rounded">↵</kbd> Select</span>
            </div>
            <span>InvoiceOS Workspace</span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
