import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/layout/Layout.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ViewerRedeem from './pages/ViewerRedeem.jsx';
import PublicInvoice from './pages/PublicInvoice.jsx';
import Dashboard from './pages/Dashboard.jsx';
import TimeLog from './pages/TimeLog.jsx';
import DailyReports from './pages/DailyReports.jsx';
import ClientManager from './pages/ClientManager.jsx';
import ClientDetail from './pages/ClientDetail.jsx';
import InvoiceTracker from './pages/InvoiceTracker.jsx';
import InvoiceGenerator from './pages/InvoiceGenerator.jsx';
import InvoiceDetail from './pages/InvoiceDetail.jsx';
import FileManager from './pages/FileManager.jsx';
import Settings from './pages/Settings.jsx';
import ViewerLinks from './pages/ViewerLinks.jsx';

export default function App() {
  const { auth } = useAuth();
  const location = useLocation();

  // Viewer-link redemption and public invoice links must work regardless of whether someone
  // is already logged in, so they're checked first and rendered outside the Layout shell.
  if (location.pathname.startsWith('/viewer/')) {
    return (
      <Routes>
        <Route path="/viewer/:token" element={<ViewerRedeem />} />
      </Routes>
    );
  }
  if (location.pathname.startsWith('/invoice/')) {
    return (
      <Routes>
        <Route path="/invoice/:token" element={<PublicInvoice />} />
      </Routes>
    );
  }

  if (!auth) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/time-log" element={<TimeLog />} />
        <Route path="/daily-reports" element={<DailyReports />} />
        {auth.role === 'admin' && (
          <>
            <Route path="/clients" element={<ClientManager />} />
            <Route path="/clients/:id" element={<ClientDetail />} />
            <Route path="/invoices" element={<InvoiceTracker />} />
            <Route path="/invoices/new" element={<InvoiceGenerator />} />
            <Route path="/invoices/:id/edit" element={<InvoiceGenerator />} />
            <Route path="/invoices/:id/view" element={<InvoiceDetail />} />
            <Route path="/files" element={<FileManager />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/viewer-links" element={<ViewerLinks />} />
          </>
        )}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Layout>
  );
}
