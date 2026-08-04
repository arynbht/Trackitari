import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { EASE } from '../../utils/motion.js';

export default function Modal({ open, onClose, title, children, size = 'md' }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={e => e.target === e.currentTarget && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" />
          <motion.div
            className={`relative bg-notion-sidebar rounded-2xl shadow-2xl border border-notion-border w-full ${widths[size]} overflow-hidden my-8 z-10`}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: EASE }}
          >
            {title && (
              <div className="flex items-center justify-between px-6 py-4 border-b border-notion-border bg-notion-bg/40">
                <h2 className="font-serif font-bold text-notion-text text-lg">{title}</h2>
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-xl text-notion-secondary hover:text-notion-text hover:bg-notion-hover transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            )}
            <div className="p-6 max-h-[75vh] overflow-y-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
