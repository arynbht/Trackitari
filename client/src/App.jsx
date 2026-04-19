import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/layout/Layout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import TimeLog from './pages/TimeLog.jsx';
import DailyReports from './pages/DailyReports.jsx';
import ClientManager from './pages/ClientManager.jsx';
import ClientDetail from './pages/ClientDetail.jsx';
import InvoiceTracker from './pages/InvoiceTracker.jsx';
import InvoiceGenerator from './pages/InvoiceGenerator.jsx';
import FileManager from './pages/FileManager.jsx';
import Settings from './pages/Settings.jsx';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/time-log" element={<TimeLog />} />
        <Route path="/daily-reports" element={<DailyReports />} />
        <Route path="/clients" element={<ClientManager />} />
        <Route path="/clients/:id" element={<ClientDetail />} />
        <Route path="/invoices" element={<InvoiceTracker />} />
        <Route path="/invoices/new" element={<InvoiceGenerator />} />
        <Route path="/invoices/:id/edit" element={<InvoiceGenerator />} />
        <Route path="/files" element={<FileManager />} />
        <Route path="/settings" element={<Settings />} />
      </Routes>
    </Layout>
  );
}
