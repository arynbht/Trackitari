import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Clock, ClipboardList, Users, Receipt, FolderOpen,
  Settings, Sun, Moon, LogOut, ChevronLeft, ChevronRight, X,
  Link2, UserCheck, CreditCard, CalendarDays, BarChart2, FileText
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const ADMIN_GROUPS = [
  {
    title: 'Track',
    items: [
      { to: '/dashboard',     icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/time-log',      icon: Clock,           label: 'Time Log' },
      { to: '/daily-reports', icon: ClipboardList,   label: 'Daily Reports' },
      { to: '/calendar',      icon: CalendarDays,    label: 'Calendar' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/clients',  icon: Users,      label: 'Clients & Projects' },
      { to: '/expenses', icon: CreditCard, label: 'Expenses' },
      { to: '/files',    icon: FolderOpen, label: 'Files' },
    ],
  },
  {
    title: 'Bill & Quote',
    items: [
      { to: '/invoices',  icon: Receipt,   label: 'Invoices' },
      { to: '/estimates', icon: FileText,  label: 'Estimates' },
    ],
  },
  {
    title: 'Analyze & Team',
    items: [
      { to: '/reports',       icon: BarChart2, label: 'Reports' },
      { to: '/team',          icon: UserCheck, label: 'Team' },
      { to: '/viewer-links',  icon: Link2,     label: 'Viewer Links' },
    ],
  },
];

const MANAGER_GROUPS = [
  {
    title: 'Track',
    items: [
      { to: '/dashboard',     icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/time-log',      icon: Clock,           label: 'Time Log' },
      { to: '/daily-reports', icon: ClipboardList,   label: 'Daily Reports' },
      { to: '/calendar',      icon: CalendarDays,    label: 'Calendar' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/clients',  icon: Users,      label: 'Clients & Projects' },
      { to: '/expenses', icon: CreditCard, label: 'Expenses' },
      { to: '/files',    icon: FolderOpen, label: 'Files' },
      { to: '/team',     icon: UserCheck,  label: 'Team' },
    ],
  },
  {
    title: 'Bill & Quote',
    items: [
      { to: '/estimates', icon: FileText, label: 'Estimates' },
    ],
  },
  {
    title: 'Analyze',
    items: [
      { to: '/reports', icon: BarChart2, label: 'Reports' },
    ],
  },
];

const ACCOUNTANT_GROUPS = [
  {
    title: 'Track',
    items: [
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/time-log',  icon: Clock,           label: 'Time Log' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/clients',  icon: Users,      label: 'Clients' },
      { to: '/expenses', icon: CreditCard, label: 'Expenses' },
    ],
  },
  {
    title: 'Bill & Quote',
    items: [
      { to: '/invoices',  icon: Receipt,  label: 'Invoices' },
      { to: '/estimates', icon: FileText, label: 'Estimates' },
    ],
  },
  {
    title: 'Analyze',
    items: [
      { to: '/reports', icon: BarChart2, label: 'Reports' },
    ],
  },
];

const MEMBER_GROUPS = [
  {
    title: 'Track',
    items: [
      { to: '/dashboard',     icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/time-log',      icon: Clock,           label: 'Time Log' },
      { to: '/daily-reports', icon: ClipboardList,   label: 'Daily Reports' },
      { to: '/calendar',      icon: CalendarDays,    label: 'Calendar' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/expenses', icon: CreditCard, label: 'Expenses' },
    ],
  },
];

const VIEWER_GROUPS = [
  {
    title: 'Track',
    items: [
      { to: '/dashboard',     icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/time-log',      icon: Clock,           label: 'Time Log' },
      { to: '/daily-reports', icon: ClipboardList,   label: 'Daily Reports' },
    ],
  },
];

const GROUP_MAP = {
  admin:      ADMIN_GROUPS,
  manager:    MANAGER_GROUPS,
  accountant: ACCOUNTANT_GROUPS,
  member:     MEMBER_GROUPS,
  viewer:     VIEWER_GROUPS,
};

const ROLE_LABELS = {
  admin:      'Admin',
  manager:    'Manager',
  accountant: 'Accountant',
  member:     'Member',
  viewer:     'View only',
};

export default function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const { dark, toggle } = useTheme();
  const { auth, logout } = useAuth();

  const role = auth?.role || 'admin';
  const GROUPS = GROUP_MAP[role] || ADMIN_GROUPS;

  const closeMenu = () => setMobileOpen && setMobileOpen(false);

  return (
    <aside className={`
      fixed inset-y-0 left-0 z-40 md:relative md:translate-x-0
      flex flex-col flex-shrink-0 print:hidden
      bg-surface border-r border-border
      transition-all duration-200
      ${collapsed ? 'md:w-11' : 'md:w-48'}
      ${mobileOpen ? 'translate-x-0 w-48' : '-translate-x-full md:translate-x-0'}
    `}>

      {/* Wordmark */}
      <div className={`
        flex items-center h-11 px-3 border-b border-border justify-between flex-shrink-0
        ${collapsed ? 'md:justify-center' : ''}
      `}>
        <span className={`font-serif font-semibold text-[13px] text-ink ${collapsed ? 'md:hidden' : ''}`}>
          InvoiceOS
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:flex p-1 rounded text-muted hover:text-ink hover:bg-surface2 transition-colors"
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            {collapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
          </button>
          <button
            onClick={closeMenu}
            className="flex md:hidden p-1 rounded text-muted hover:text-ink hover:bg-surface2 transition-colors"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Role indicator — minimal, only for non-admin */}
      {role !== 'admin' && !collapsed && (
        <div className="px-3 pt-2.5 pb-0.5">
          <span className="text-[10px] font-semibold text-muted uppercase tracking-wider">
            {ROLE_LABELS[role] || role}
          </span>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-2 px-1.5">
        {GROUPS.map((group, idx) => (
          <div key={idx} className="mb-3">
            {/* Section label */}
            {!collapsed && (
              <span className="nav-section-label">{group.title}</span>
            )}

            {group.items.map(({ to, icon: Icon, label }) => (
              <NavLink
                key={to}
                to={to}
                onClick={closeMenu}
                title={collapsed ? label : undefined}
                className={({ isActive }) =>
                  `nav-item w-full ${isActive ? 'active' : ''} ${collapsed ? 'md:justify-center md:px-0' : ''}`
                }
              >
                <Icon size={14} className="flex-shrink-0" />
                <span className={`truncate ${collapsed ? 'md:hidden' : ''}`}>{label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="py-2 px-1.5 border-t border-border flex-shrink-0">
        {['admin', 'manager'].includes(role) && (
          <NavLink
            to="/settings"
            onClick={closeMenu}
            title={collapsed ? 'Settings' : undefined}
            className={({ isActive }) =>
              `nav-item w-full ${isActive ? 'active' : ''} ${collapsed ? 'md:justify-center md:px-0' : ''}`
            }
          >
            <Settings size={14} className="flex-shrink-0" />
            <span className={`truncate ${collapsed ? 'md:hidden' : ''}`}>Settings</span>
          </NavLink>
        )}

        <button
          onClick={toggle}
          className={`nav-item w-full ${collapsed ? 'md:justify-center md:px-0' : ''}`}
          title="Toggle theme"
        >
          {dark
            ? <Sun size={14} className="flex-shrink-0" />
            : <Moon size={14} className="flex-shrink-0" />
          }
          <span className={`truncate ${collapsed ? 'md:hidden' : ''}`}>
            {dark ? 'Light mode' : 'Dark mode'}
          </span>
        </button>

        <button
          onClick={logout}
          className={`nav-item w-full ${collapsed ? 'md:justify-center md:px-0' : ''}`}
          title="Sign out"
        >
          <LogOut size={14} className="flex-shrink-0" />
          <span className={`truncate ${collapsed ? 'md:hidden' : ''}`}>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
