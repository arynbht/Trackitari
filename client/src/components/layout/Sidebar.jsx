import { NavLink } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const ADMIN_NAV = [
  { to: '/dashboard', icon: '⊞', label: 'Dashboard' },
  { to: '/time-log', icon: '◷', label: 'Time Log' },
  { to: '/daily-reports', icon: '📋', label: 'Daily Reports' },
  { to: '/clients', icon: '👥', label: 'Clients' },
  { to: '/invoices', icon: '🧾', label: 'Invoices' },
  { to: '/files', icon: '📁', label: 'Files' },
];

const VIEWER_NAV = [
  { to: '/dashboard', icon: '⊞', label: 'Dashboard' },
  { to: '/time-log', icon: '◷', label: 'Time Log' },
  { to: '/daily-reports', icon: '📋', label: 'Daily Reports' },
];

export default function Sidebar({ collapsed, setCollapsed }) {
  const { dark, toggle } = useTheme();
  const { auth, logout } = useAuth();

  const isViewer = auth?.role === 'viewer';
  const NAV = isViewer ? VIEWER_NAV : ADMIN_NAV;

  return (
    <aside className={`
      flex flex-col border-r border-notion-border dark:border-[#2f2f2f]
      bg-notion-sidebar dark:bg-[#1e1e1e] transition-all duration-200 flex-shrink-0
      print:hidden
      ${collapsed ? 'w-12' : 'w-52'}
    `}>
      {/* Header */}
      <div className={`flex items-center h-11 px-2 border-b border-notion-border dark:border-[#2f2f2f] ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
          <span className="font-semibold text-sm text-notion-text dark:text-[#e6e6e4] ml-1">InvoiceOS</span>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1 rounded hover:bg-notion-hover dark:hover:bg-[#2a2a2a] text-notion-secondary dark:text-[#888886] text-xs"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? '→' : '←'}
        </button>
      </div>

      {/* Viewer badge */}
      {isViewer && !collapsed && (
        <div className="mx-2 mt-2 px-2 py-1 rounded bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40">
          <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">View only</p>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 py-2 px-1.5 overflow-y-auto">
        {NAV.map(({ to, icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'justify-center px-0' : ''}`
            }
            title={collapsed ? label : undefined}
          >
            <span className="text-base leading-none">{icon}</span>
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className={`py-2 px-1.5 border-t border-notion-border dark:border-[#2f2f2f]`}>
        {!isViewer && (
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'justify-center px-0' : ''}`
            }
            title={collapsed ? 'Settings' : undefined}
          >
            <span className="text-base leading-none">⚙</span>
            {!collapsed && <span className="truncate">Settings</span>}
          </NavLink>
        )}
        <button
          onClick={toggle}
          className={`sidebar-item w-full ${collapsed ? 'justify-center px-0' : ''}`}
          title="Toggle dark mode"
        >
          <span className="text-base leading-none">{dark ? '☀' : '🌙'}</span>
          {!collapsed && <span className="truncate">{dark ? 'Light mode' : 'Dark mode'}</span>}
        </button>
        <button
          onClick={logout}
          className={`sidebar-item w-full ${collapsed ? 'justify-center px-0' : ''}`}
          title="Sign out"
        >
          <span className="text-base leading-none">⎋</span>
          {!collapsed && <span className="truncate">Sign out</span>}
        </button>
      </div>
    </aside>
  );
}
