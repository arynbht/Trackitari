import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

export default function Modal({ open, onClose, title, children, size = 'md' }) {
  const dialogRef = useRef(null);

  // Keyboard: Escape to close, focus management
  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    // Focus the dialog for screen readers
    if (dialogRef.current) dialogRef.current.focus();
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const widths = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => e.target === e.currentTarget && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          aria-modal="true"
          role="dialog"
        >
          {/* Backdrop */}
          <div className="fixed inset-0 bg-black/40" />

          {/* Dialog */}
          <motion.div
            ref={dialogRef}
            tabIndex={-1}
            className={`
              relative bg-surface border border-border rounded-lg shadow-modal
              w-full ${widths[size]} overflow-hidden my-8 z-10 outline-none
            `}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
          >
            {/* Header */}
            {title && (
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
                <h2 className="font-sans font-semibold text-ink" style={{ fontSize: '14px' }}>
                  {title}
                </h2>
                <button
                  onClick={onClose}
                  className="p-1 rounded text-muted hover:text-ink hover:bg-surface2 transition-colors"
                  aria-label="Close dialog"
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {/* Body */}
            <div className="p-5 max-h-[78vh] overflow-y-auto">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
