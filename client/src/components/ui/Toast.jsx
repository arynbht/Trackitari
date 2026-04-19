import { createContext, useContext, useState, useCallback } from 'react';

const ToastContext = createContext();

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = 'success') => {
    const id = Date.now();
    setToasts(t => [...t, { id, message, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3000);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed bottom-4 right-4 flex flex-col gap-2 z-50">
        {toasts.map(({ id, message, type }) => (
          <div
            key={id}
            className={`
              px-4 py-2.5 rounded-lg text-sm font-medium shadow-lg
              transition-all duration-200 animate-[slideUp_0.2s_ease-out]
              ${type === 'error'
                ? 'bg-red-600 text-white'
                : type === 'warning'
                ? 'bg-amber-500 text-white'
                : 'bg-notion-text dark:bg-[#e6e6e4] text-white dark:text-[#191919]'
              }
            `}
          >
            {message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
