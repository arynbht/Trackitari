import { cn } from '../../utils/cn.js';

export function TabBar({ className, ...props }) {
  return (
    <div
      role="tablist"
      className={cn('flex border-b border-border', className)}
      {...props}
    />
  );
}

export function Tab({ active, className, ...props }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      className={cn(
        'inline-flex items-center justify-center px-4 py-2.5 text-[13px] font-semibold leading-none border-b-2 -mb-px transition-colors whitespace-nowrap',
        active
          ? 'border-accent text-accent'
          : 'border-transparent text-muted hover:text-ink hover:border-border',
        className
      )}
      {...props}
    />
  );
}
