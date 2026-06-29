import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import Sidebar from './Sidebar.jsx';
import { ToastProvider } from '../ui/Toast.jsx';
import { pageTransition } from '../../utils/motion.js';

export default function Layout({ children }) {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  return (
    <ToastProvider>
      <div className="flex h-screen overflow-hidden bg-notion-bg print:h-auto print:overflow-visible">
        <div className="grain-overlay print:hidden" />
        <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} />
        <main className="flex-1 overflow-y-auto print:overflow-visible">
          <motion.div
            key={location.pathname}
            initial={pageTransition.initial}
            animate={pageTransition.animate}
            transition={pageTransition.transition}
            className="max-w-6xl mx-auto px-8 py-8"
          >
            {children}
          </motion.div>
        </main>
      </div>
    </ToastProvider>
  );
}
