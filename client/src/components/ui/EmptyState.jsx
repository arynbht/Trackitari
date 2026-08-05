import { cn } from '../../utils/cn.js';

// icon: a Lucide icon component
// title: short, factual (what you're looking at)
// description: why it's empty
// action: a <Button> or <Link> — the one thing that fixes it
export function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('empty-state', className)}>
      {Icon && <Icon size={32} className="mb-3 opacity-40" strokeWidth={1.5} />}
      {title && <h3>{title}</h3>}
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
