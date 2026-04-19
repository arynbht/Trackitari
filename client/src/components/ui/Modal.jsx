import { useEffect } from 'react';

export default function Modal({ open, onClose, title, children, size = 'md' }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div className="absolute inset-0 bg-black/30 dark:bg-black/50 backdrop-blur-[1px]" />
      <div className={`
        relative bg-white dark:bg-[#252525] rounded-xl shadow-2xl w-full mx-4
        ${widths[size]}
        animate-[modalIn_0.15s_ease-out]
      `}
        style={{ animation: 'modalIn 0.15s ease-out' }}
      >
        {title && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-notion-border dark:border-[#3a3a3a]">
            <h2 className="font-semibold text-notion-text dark:text-[#e6e6e4]">{title}</h2>
            <button
              onClick={onClose}
              className="text-notion-secondary dark:text-[#888886] hover:text-notion-text dark:hover:text-[#e6e6e4] text-lg leading-none"
            >
              ×
            </button>
          </div>
        )}
        <div className="px-5 py-4">{children}</div>
      </div>
      <style>{`
        @keyframes modalIn {
          from { opacity: 0; transform: scale(0.97) translateY(4px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </div>
  );
}
