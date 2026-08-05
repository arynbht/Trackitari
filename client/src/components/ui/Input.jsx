import { cn } from '../../utils/cn.js';

export function Input({ size, className, ...props }) {
  return (
    <input
      className={cn('input', size === 'sm' && 'input-sm', className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }) {
  return (
    <textarea
      className={cn('input h-auto py-2', className)}
      {...props}
    />
  );
}

export function Label({ className, children, ...props }) {
  return (
    <label className={cn('label', className)} {...props}>
      {children}
    </label>
  );
}
