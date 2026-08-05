import { cva } from 'class-variance-authority';
import { cn } from '../../utils/cn.js';

const badgeVariants = cva('badge', {
  variants: {
    variant: {
      paid:       'badge-paid',
      sent:       'badge-sent',
      draft:      'badge-draft',
      overdue:    'badge-overdue',
      pending:    'badge-pending',
      active:     'badge-active',
      inactive:   'badge-inactive',
      warning:    'badge-warning',
      accent:     'badge-accent',
    },
  },
  defaultVariants: {
    variant: 'draft',
  },
});

export { badgeVariants };

export function Badge({ variant, className, children, ...props }) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {children}
    </span>
  );
}
