import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Clock, ClipboardList, Users, Receipt, FolderOpen,
  Settings, Sun, Moon, LogOut, ChevronLeft, ChevronRight, X, Link2, UserCheck, CreditCard, CalendarDays, BarChart2, FileText, Shield
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const ADMIN_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
  { to: '/calendar', icon: CalendarDays, label: 'Calendar' },
  { to: '/clients', icon: Users, label: 'Clients' },
  { to: '/expenses', icon: CreditCard, label: 'Expenses' },
  { to: '/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/estimates', icon: FileText, label: 'Estimates' },
  { to: '/reports', icon: BarChart2, label: 'Reports' },
  { to: '/files', icon: FolderOpen, label: 'Files' },
  { to: '/viewer-links', icon: Link2, label: 'Viewer Links' },
  { to: '/team', icon: UserCheck, label: 'Team' },
];

const MANAGER_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
  { to: '/calendar', icon: CalendarDays, label: 'Calendar' },
  { to: '/clients', icon: Users, label: 'Clients' },
  { to: '/expenses', icon: CreditCard, label: 'Expenses' },
  { to: '/estimates', icon: FileText, label: 'Estimates' },
  { to: '/reports', icon: BarChart2, label: 'Reports' },
  { to: '/files', icon: FolderOpen, label: 'Files' },
  { to: '/team', icon: UserCheck, label: 'Team' },
];

const ACCOUNTANT_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/estimates', icon: FileText, label: 'Estimates' },
  { to: '/expenses', icon: CreditCard, label: 'Expenses' },
  { to: '/reports', icon: BarChart2, label: 'Reports' },
  { to: '/clients', icon: Users, label: 'Clients' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
];

const MEMBER_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
  { to: '/calendar', icon: CalendarDays, label: 'Calendar' },
  { to: '/expenses', icon: CreditCard, label: 'Expenses' },
];

const VIEWER_NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/time-log', icon: Clock, label: 'Time Log' },
  { to: '/daily-reports', icon: ClipboardList, label: 'Daily Reports' },
];

export default function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const { dark, toggle } = useTheme();
  const { auth, logout } = useAuth();

  const role = auth?.role || 'admin';
  const NAV_MAP = {
    admin: ADMIN_NAV,
    manager: MANAGER_NAV,
    accountant: ACCOUNTANT_NAV,
    member: MEMBER_NAV,
    viewer: VIEWER_NAV,
  };

  const NAV = NAV_MAP[role] || ADMIN_NAV;

  const roleLabels = {
    admin: 'Admin',
    manager: 'Manager',
    accountant: 'Accountant',
    member: 'Member',
    viewer: 'View only',
  };

  const handleNavClick = () => {
    if (setMobileOpen) {
      setMobileOpen(false);
    }
  };

  return (
    <aside className={`
      fixed inset-y-0 left-0 z-40 md:relative md:translate-x-0
      flex flex-col border-r border-notion-border
      bg-notion-sidebar transition-all duration-200 flex-shrink-0
      print:hidden w-52
      ${collapsed ? 'md:w-12' : 'md:w-52'}
      ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
    `}>
      {/* Header */}
      <div className={`flex items-center h-14 md:h-11 px-2 border-b border-notion-border justify-between ${collapsed ? 'md:justify-center' : 'md:justify-between'}`}>
        <span className={`font-serif font-semibold text-sm text-notion-text ml-1 md:block ${collapsed ? 'md:hidden' : 'block'}`}>
          InvoiceOS
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:flex p-1 rounded hover:bg-notion-hover text-notion-secondary"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
          <button
            onClick={() => setMobileOpen(false)}
            className="flex md:hidden p-1.5 rounded-lg hover:bg-notion-hover text-notion-secondary"
            title="Close sidebar"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Role badge */}
      {role !== 'admin' && (
        <div className={`mx-2 mt-2 px-2 py-1 rounded-lg bg-orange-500/10 border border-orange-500/20 md:block ${collapsed ? 'md:hidden' : 'block'}`}>
          <p className="text-[11px] text-orange-600 dark:text-orange-400 font-bold uppercase tracking-wider flex items-center gap-1">
            <Shield size={12} /> {roleLabels[role] || role}
          </p>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 py-2 px-1.5 overflow-y-auto">
        {NAV.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            onClick={handleNavClick}
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'md:justify-center md:px-0' : ''}`
            }
            title={collapsed ? label : undefined}
          >
            <Icon size={16} className="flex-shrink-0" />
            <span className={`truncate md:block ${collapsed ? 'md:hidden' : 'block'}`}>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className="py-2 px-1.5 border-t border-notion-border">
        {['admin', 'manager'].includes(role) && (
          <NavLink
            to="/settings"
            onClick={handleNavClick}
            className={({ isActive }) =>
              `sidebar-item ${isActive ? 'active' : ''} ${collapsed ? 'md:justify-center md:px-0' : ''}`
            }
            title={collapsed ? 'Settings' : undefined}
          >
            <Settings size={16} className="flex-shrink-0" />
            <span className={`truncate md:block ${collapsed ? 'md:hidden' : 'block'}`}>Settings</span>
          </NavLink>
        )}
        <button
          onClick={toggle}
          className={`sidebar-item w-full ${collapsed ? 'md:justify-center md:px-0' : ''}`}
          title="Toggle dark mode"
        >
          {dark ? <Sun size={16} className="flex-shrink-0" /> : <Moon size={16} className="flex-shrink-0" />}
          <span className={`truncate md:block ${collapsed ? 'md:hidden' : 'block'}`}>{dark ? 'Light mode' : 'Dark mode'}</span>
        </button>
        <button
          onClick={logout}
          className={`sidebar-item w-full ${collapsed ? 'md:justify-center md:px-0' : ''}`}
          title="Sign out"
        >
          <LogOut size={16} className="flex-shrink-0" />
          <span className={`truncate md:block ${collapsed ? 'md:hidden' : 'block'}`}>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
