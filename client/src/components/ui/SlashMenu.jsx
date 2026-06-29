import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { EASE } from '../../utils/motion.js';

export default function SlashMenu({ commands, onClose }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const ref = useRef();

  const filtered = commands.filter(c =>
    c.label.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => { setSelected(0); }, [query]);

  function handleKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(s => Math.min(s + 1, filtered.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(s => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && filtered[selected]) { e.preventDefault(); filtered[selected].action(); onClose(); }
    if (e.key === 'Escape') onClose();
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, ease: EASE }}
      className="bg-notion-sidebar border border-notion-border rounded-lg shadow-lift w-64 overflow-hidden z-50"
    >
      <input
        ref={ref}
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={handleKey}
        placeholder="Search commands..."
        className="w-full px-3 py-2 text-sm border-b border-notion-border bg-transparent notion-input"
      />
      <div className="max-h-48 overflow-y-auto py-1">
        {filtered.length === 0 && (
          <div className="px-3 py-2 text-xs text-notion-secondary">No commands found</div>
        )}
        {filtered.map((cmd, i) => (
          <button
            key={cmd.label}
            onClick={() => { cmd.action(); onClose(); }}
            className={`
              w-full text-left px-3 py-2 text-sm flex items-center gap-2
              ${i === selected
                ? 'bg-notion-accent text-white'
                : 'text-notion-text hover:bg-notion-hover'
              }
            `}
          >
            <span>{cmd.icon}</span>
            <span>{cmd.label}</span>
          </button>
        ))}
      </div>
    </motion.div>
  );
}
