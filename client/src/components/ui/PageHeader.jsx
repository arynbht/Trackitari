import { cn } from '../../utils/cn.js';

// title renders in Fraunces via .page-title
// children slot is for action buttons, placed flush right
export function PageHeader({ title, subtitle, children, className }) {
  return (
    <div className={cn('page-header', className)}>
      <div>
        {title && <h1 className="page-title">{title}</h1>}
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {children && (
        <div className="flex items-center gap-2 flex-shrink-0">{children}</div>
      )}
    </div>
  );
}
