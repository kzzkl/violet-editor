import React, { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';

export interface InlineRenameLabelProps {
  value: string;
  placeholder?: string;
  ariaLabel: string;
  onCommit: (nextName: string) => void;
  className?: string;
}

/**
 * Click-to-rename inline monospace variable label for material constant fields
 * and parameter node headers. Stops pointer/mouse/key propagation so editing
 * never drags the parent ReactFlow node or fires canvas shortcuts.
 */
export const InlineRenameLabel: React.FC<InlineRenameLabelProps> = ({
  value,
  placeholder = 'param',
  ariaLabel,
  onCommit,
  className = '',
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const startEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDraft(value);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed.length > 0 && trimmed !== value) {
      onCommit(trimmed);
    }
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        }}
        className="nodrag nopan min-w-[64px] max-w-[140px] h-4.5 px-1 rounded bg-[#0e0e14] border border-violet-500 text-[11px] font-mono font-semibold text-zinc-100 outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      title="Click to rename variable"
      onClick={startEditing}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`nodrag nopan group/rename inline-flex items-center gap-1 min-w-0 max-w-full rounded px-0.5 -mx-0.5 hover:bg-white/10 text-left cursor-text ${className}`}
    >
      <span className="truncate font-mono font-semibold text-[11px] text-zinc-100">
        {value.trim() || placeholder}
      </span>
      <Pencil className="w-2.5 h-2.5 text-zinc-500 opacity-0 group-hover/rename:opacity-100 shrink-0 transition-opacity" />
    </button>
  );
};
