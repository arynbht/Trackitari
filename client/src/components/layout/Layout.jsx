import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import Sidebar from './Sidebar.jsx';
import Header from './Header.jsx';
import CommandPalette from '../ui/CommandPalette.jsx';
import { ToastProvider } from '../ui/Toast.jsx';
import { pageTransition } from '../../utils/motion.js';

export default function Layout({ children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handleOpenPalette = () => setCommandPaletteOpen(true);
    window.addEventListener('open-command-palette', handleOpenPalette);
    return () => window.removeEventListener('open-command-palette', handleOpenPalette);
  }, []);

  return (
    <ToastProvider>
      <div className="flex h-screen overflow-hidden bg-notion-bg print:h-auto print:overflow-visible relative">
        <div className="grain-overlay print:hidden" />

        {/* Command Palette Modal */}
        <CommandPalette
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
        />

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
          {/* Header */}
          <Header
            onOpenSearch={() => setCommandPaletteOpen(true)}
            setMobileOpen={setMobileOpen}
          />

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
