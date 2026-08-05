import { Link } from 'react-router-dom';

export default function Breadcrumb({ items = [] }) {
  // Only render when there is actual navigation to provide (at least one linked parent)
  if (!items.some(item => item.to)) return null;

  return (
    <nav className="flex items-center gap-1 text-xs text-muted mb-1.5">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="opacity-40">/</span>}
          {item.to ? (
            <Link to={item.to} className="hover:text-ink transition-colors">
              {item.label}
            </Link>
          ) : (
            <span className="text-ink font-medium">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
