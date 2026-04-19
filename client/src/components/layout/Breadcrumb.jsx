import { Link } from 'react-router-dom';

export default function Breadcrumb({ items = [] }) {
  return (
    <nav className="flex items-center gap-1 text-xs text-notion-secondary dark:text-[#888886] mb-4">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="opacity-50">/</span>}
          {item.to ? (
            <Link to={item.to} className="hover:text-notion-text dark:hover:text-[#e6e6e4] transition-colors">
              {item.label}
            </Link>
          ) : (
            <span className="text-notion-text dark:text-[#e6e6e4] font-medium">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
