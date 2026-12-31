import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { CATEGORY_META } from '@/material/nodeRegistry';
import type { MaterialNodeKind, NodeCategory } from '@/material/types';
import { filterNodeDefinitions } from './nodeSearch';

export interface NodeSearchPopupProps {
  /** Position in pixels relative to the node canvas container. */
  anchor: { x: number; y: number };
  onSelect: (kind: MaterialNodeKind) => void;
  onClose: () => void;
}

const FILTER_TABS: Array<{ id: NodeCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'parameter', label: 'Params' },
  { id: 'input', label: 'Scene' },
  { id: 'math', label: 'Math' },
  { id: 'utility', label: 'Utility' },
];

export const NodeSearchPopup: React.FC<NodeSearchPopupProps> = ({
  anchor,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<NodeCategory | 'all'>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const matches = useMemo(() => {
    const base = filterNodeDefinitions(query);
    if (categoryFilter === 'all' || query.trim().length > 0) return base;
    return base.filter((def) => def.category === categoryFilter);
  }, [query, categoryFilter]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, categoryFilter]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [onClose]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (matches.length === 0 ? 0 : (idx + 1) % matches.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) =>
        matches.length === 0 ? 0 : (idx - 1 + matches.length) % matches.length,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = matches[activeIndex];
      if (target) {
        onSelect(target.kind);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      style={{ left: Math.max(8, anchor.x), top: Math.max(8, anchor.y) }}
      className="absolute z-40 w-72 rounded-md bg-[#181820] border border-violet-500/50 shadow-2xl overflow-hidden"
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-1.5 px-2.5 h-8 border-b border-zinc-800 bg-[#131319]">
        <Search className="w-3.5 h-3.5 text-violet-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Add node... (fuzzy search)"
          aria-label="Quick add node search"
          className="w-full bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-500"
        />
      </div>

      {/* Category quick filters when browsing without a search query */}
      {query.trim().length === 0 && (
        <div className="flex items-center gap-1 px-2 py-1 border-b border-zinc-800/80 bg-[#15151c]">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                categoryFilter === tab.id
                  ? 'bg-violet-600/30 text-violet-200 border border-violet-500/40'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className="max-h-64 overflow-y-auto py-1">
        {matches.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-zinc-500">
            No matching nodes
          </div>
        ) : (
          matches.map((def, idx) => {
            const meta = CATEGORY_META[def.category];
            const isActive = idx === activeIndex;
            return (
              <button
                key={def.kind}
                type="button"
                title={def.description}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => onSelect(def.kind)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left cursor-pointer ${
                  isActive ? 'bg-violet-600/30 text-white' : 'text-zinc-200 hover:bg-zinc-800/80'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.accent }}
                  />
                  <span className="text-[11px] font-medium truncate">{def.title}</span>
                </div>
                <span className="text-[9px] font-mono text-zinc-400 shrink-0">{meta.label}</span>
              </button>
            );
          })
        )}
      </div>

      <div className="px-2.5 py-1 border-t border-zinc-800 bg-[#131319] flex items-center justify-between text-[9px] text-zinc-500 font-mono">
        <span>↑↓ navigate · Enter add</span>
        <span>Esc close</span>
      </div>
    </div>
  );
};
