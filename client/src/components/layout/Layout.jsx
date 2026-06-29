import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import { ToastProvider } from '../ui/Toast.jsx';

export default function Layout({ children }) {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  return (
    <ToastProvider>
      <div className="flex h-screen overflow-hidden bg-white dark:bg-[#191919] print:h-auto print:overflow-visible">
        <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} />
        <main
          key={location.pathname}
          className="flex-1 overflow-y-auto page-enter print:overflow-visible"
        >
          <div className="max-w-6xl mx-auto px-8 py-8">
            {children}
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
