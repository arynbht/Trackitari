import { useState, useEffect, useRef } from 'react';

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
    <div className="slash-menu bg-white dark:bg-[#252525] border border-notion-border dark:border-[#3a3a3a] rounded-lg shadow-xl w-64 overflow-hidden z-50">
      <input
        ref={ref}
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={handleKey}
        placeholder="Search commands..."
        className="w-full px-3 py-2 text-sm border-b border-notion-border dark:border-[#3a3a3a] bg-transparent notion-input"
      />
      <div className="max-h-48 overflow-y-auto py-1">
        {filtered.length === 0 && (
          <div className="px-3 py-2 text-xs text-notion-secondary dark:text-[#888886]">No commands found</div>
        )}
        {filtered.map((cmd, i) => (
          <button
            key={cmd.label}
            onClick={() => { cmd.action(); onClose(); }}
            className={`
              w-full text-left px-3 py-2 text-sm flex items-center gap-2
              ${i === selected
                ? 'bg-notion-accent text-white'
                : 'text-notion-text dark:text-[#e6e6e4] hover:bg-notion-hover dark:hover:bg-[#2a2a2a]'
              }
            `}
          >
            <span>{cmd.icon}</span>
            <span>{cmd.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
