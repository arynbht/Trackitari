import { cn } from '../../utils/cn.js';

// Wrapper applies overflow-x-auto so wide tables scroll rather than break layout.
// Pass scrollable={false} when the parent already handles scroll.
export function Table({ className, scrollable = true, ...props }) {
  const table = <table className={cn('data-table', className)} {...props} />;
  return scrollable
    ? <div className="overflow-x-auto">{table}</div>
    : table;
}

export function Thead({ className, ...props }) {
  return <thead className={className} {...props} />;
}

export function Tbody({ className, ...props }) {
  return <tbody className={className} {...props} />;
}

export function Tfoot({ className, ...props }) {
  return <tfoot className={cn('bg-surface2', className)} {...props} />;
}

export function Tr({ className, ...props }) {
  return <tr className={cn('group', className)} {...props} />;
}

// numeric: right-aligns and applies JetBrains Mono via .col-num
export function Th({ numeric, className, ...props }) {
  return <th className={cn(numeric && 'col-num', className)} {...props} />;
}

// numeric: right-aligned mono. muted: secondary text color.
export function Td({ numeric, muted, className, ...props }) {
  return (
    <td
      className={cn(numeric && 'col-num', muted && 'col-muted', className)}
      {...props}
    />
  );
}

// Row action buttons — hidden until row hover via .row-actions CSS rule
export function RowActions({ className, ...props }) {
  return <div className={cn('row-actions flex gap-1 items-center', className)} {...props} />;
}
