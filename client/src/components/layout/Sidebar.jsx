import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Clock, ClipboardList, Users, Receipt, FolderOpen,
  Settings, Sun, Moon, LogOut, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const ADMIN_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
  { to: '/clients', icon: Users, label: 'Clients' },
  { to: '/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/files', icon: FolderOpen, label: 'Files' },
];

const VIEWER_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
];

export default function Sidebar({ collapsed, setCollapsed }) {
  const { dark, toggle } = useTheme();
  const { auth, logout } = useAuth();

  const isViewer = auth?.role === 'viewer';
  const NAV = isViewer ? VIEWER_NAV : ADMIN_NAV;

  return (
    <aside className={`
      relative z-10 flex flex-col border-r border-notion-border
      bg-notion-sidebar transition-all duration-200 flex-shrink-0
      print:hidden
      ${collapsed ? 'w-12' : 'w-52'}
    `}>
      {/* Header */}
      <div className={`flex items-center h-11 px-2 border-b border-notion-border ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
          <span className="font-serif font-semibold text-sm text-notion-text ml-1">InvoiceOS</span>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1 rounded hover:bg-notion-hover text-notion-secondary"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </div>

      {/* Viewer badge */}
      {isViewer && !collapsed && (
        <div className="mx-2 mt-2 px-2 py-1 rounded bg-notion-accent/10 border border-notion-accent/30">
          <p className="text-xs text-notion-accent font-medium">View only</p>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 py-2 px-1.5 overflow-y-auto">
        {NAV.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'justify-center px-0' : ''}`
            }
            title={collapsed ? label : undefined}
          >
            <Icon size={16} className="flex-shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className="py-2 px-1.5 border-t border-notion-border">
        {!isViewer && (
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'justify-center px-0' : ''}`
            }
            title={collapsed ? 'Settings' : undefined}
          >
            <Settings size={16} className="flex-shrink-0" />
            {!collapsed && <span className="truncate">Settings</span>}
          </NavLink>
        )}
        <button
          onClick={toggle}
          className={`sidebar-item w-full ${collapsed ? 'justify-center px-0' : ''}`}
          title="Toggle dark mode"
        >
          {dark ? <Sun size={16} className="flex-shrink-0" /> : <Moon size={16} className="flex-shrink-0" />}
          {!collapsed && <span className="truncate">{dark ? 'Light mode' : 'Dark mode'}</span>}
        </button>
        <button
          onClick={logout}
          className={`sidebar-item w-full ${collapsed ? 'justify-center px-0' : ''}`}
          title="Sign out"
        >
          <LogOut size={16} className="flex-shrink-0" />
          {!collapsed && <span className="truncate">Sign out</span>}
        </button>
      </div>
    </aside>
  );
}
