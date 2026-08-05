import { cva } from 'class-variance-authority';
import { cn } from '../../utils/cn.js';

const buttonVariants = cva(
  // Base — always applied. Ensures display, height, padding, font are consistent.
  'btn',
  {
    variants: {
      variant: {
        primary:     'btn-primary',
        secondary:   'btn-secondary',
        ghost:       'btn-ghost',
        destructive: 'btn-danger',
      },
      size: {
        sm: 'btn-sm',
        md: '',
        lg: 'btn-lg',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size:    'md',
    },
  }
);

// Export variants so Link/anchor elements can apply the same styles:
//   <Link className={buttonVariants({ variant: 'primary' })}>Go</Link>
export { buttonVariants };

export function Button({ variant, size, className, children, ...props }) {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
    </button>
  );
}
