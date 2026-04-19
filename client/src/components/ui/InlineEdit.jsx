import { useState, useRef, useEffect } from 'react';

export default function InlineEdit({ value, onChange, type = 'text', className = '', options, placeholder = '—' }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef();

  useEffect(() => { setDraft(value); }, [value]);

  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      if (ref.current.select) ref.current.select();
    }
  }, [editing]);

  function commit() {
    setEditing(false);
    if (draft !== value) onChange(draft);
  }

  function handleKey(e) {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') { setDraft(value); setEditing(false); }
  }

  if (!editing) {
    return (
      <span
        data-inline-edit
        onClick={() => setEditing(true)}
        className={`block w-full hover:bg-notion-hover dark:hover:bg-[#2a2a2a] rounded px-1 -mx-1 cursor-text ${className} ${!value ? 'text-notion-secondary dark:text-[#888886]' : ''}`}
      >
        {value || placeholder}
      </span>
    );
  }

  if (options) {
    return (
      <select
        ref={ref}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKey}
        className={`notion-input rounded px-1 bg-white dark:bg-[#2a2a2a] border border-notion-accent ${className}`}
      >
        {options.map(o => (
          <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>
        ))}
      </select>
    );
  }

  return (
    <input
      ref={ref}
      type={type}
      value={draft ?? ''}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={handleKey}
      placeholder={placeholder}
      className={`notion-input rounded px-1 bg-white dark:bg-[#2a2a2a] border border-notion-accent ${className}`}
    />
  );
}
