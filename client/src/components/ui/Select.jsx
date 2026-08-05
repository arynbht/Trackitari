import { cn } from '../../utils/cn.js';

export function Select({ size, className, children, ...props }) {
  return (
    <select
      className={cn('input cursor-pointer', size === 'sm' && 'input-sm', className)}
      {...props}
    >
      {children}
    </select>
  );
}
