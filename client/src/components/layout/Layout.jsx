import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import Sidebar from './Sidebar.jsx';
import { ToastProvider } from '../ui/Toast.jsx';
import { pageTransition } from '../../utils/motion.js';
import { Menu } from 'lucide-react';

export default function Layout({ children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  return (
    <ToastProvider>
      <div className="flex h-screen overflow-hidden bg-notion-bg print:h-auto print:overflow-visible relative">
        <div className="grain-overlay print:hidden" />

        {/* Mobile Sidebar Backdrop Overlay */}
        {mobileOpen && (
          <div
            className="fixed inset-0 bg-black/40 z-30 md:hidden backdrop-blur-xs transition-opacity duration-200"
            onClick={() => setMobileOpen(false)}
          />
        )}

        <Sidebar
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />

        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden print:h-auto print:overflow-visible">
          {/* Mobile Header */}
          <header className="flex items-center justify-between px-4 h-14 border-b border-notion-border bg-notion-sidebar md:hidden print:hidden flex-shrink-0">
            <span className="font-serif font-semibold text-base text-notion-text">InvoiceOS</span>
            <button
              onClick={() => setMobileOpen(true)}
              className="p-2 rounded-xl hover:bg-notion-hover text-notion-secondary transition-colors"
              aria-label="Open sidebar"
            >
              <Menu size={20} />
            </button>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 overflow-y-auto print:overflow-visible">
            <motion.div
              key={location.pathname}
              initial={pageTransition.initial}
              animate={pageTransition.animate}
              transition={pageTransition.transition}
              className="max-w-6xl mx-auto px-4 py-6 md:px-8 md:py-8"
            >
              {children}
            </motion.div>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
