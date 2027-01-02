import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Clock, Command, CornerDownLeft, Search, X } from 'lucide-react';
import type { CommandRegistry, CommandSearchHit, MatchRange } from '@/commands/commandRegistry';
import { formatShortcutTokens } from '@/commands/shortcuts';

export interface CommandPaletteProps {
  open: boolean;
  registry: CommandRegistry;
  onClose: () => void;
}

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  View: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  Workspace: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Viewport: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Renderer: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Edit: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  Debug: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Tools: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
};

function renderHighlightedText(text: string, ranges: readonly MatchRange[]): React.ReactNode {
  if (ranges.length === 0) {
    return text;
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < ranges.length; i += 1) {
    const { start, end } = ranges[i];
    if (start > cursor) {
      parts.push(<React.Fragment key={`t-${cursor}`}>{text.slice(cursor, start)}</React.Fragment>);
    }
    if (end > start) {
      parts.push(
        <mark
          key={`m-${start}-${end}`}
          className="bg-violet-500/30 text-violet-100 rounded-[2px] px-[1px] font-semibold"
        >
          {text.slice(start, end)}
        </mark>,
      );
    }
    cursor = Math.max(cursor, end);
  }

  if (cursor < text.length) {
    parts.push(<React.Fragment key={`t-${cursor}`}>{text.slice(cursor)}</React.Fragment>);
  }

  return parts;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, registry, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const registryVersion = useSyncExternalStore(
    useCallback((listener) => registry.subscribe(listener), [registry]),
    useCallback(() => registry.getVersion(), [registry]),
  );

  const hits: CommandSearchHit[] = useMemo(() => {
    if (!open) {
      return [];
    }
    // Depend on registryVersion so newly registered commands and MRU order refresh cleanly.
    void registryVersion;
    return registry.search(query);
  }, [open, query, registry, registryVersion]);

  const clampedIndex = hits.length > 0 ? Math.min(activeIndex, hits.length - 1) : 0;

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery('');
    setActiveIndex(0);

    const frameId = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const activeEl = itemRefs.current[clampedIndex];
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [open, clampedIndex, hits.length]);

  const executeHit = useCallback(
    (hit: CommandSearchHit | undefined) => {
      if (!hit) {
        return;
      }
      onClose();
      void registry.execute(hit.command.id);
    },
    [onClose, registry],
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (hits.length > 0) {
        setActiveIndex((prev) => (prev + 1) % hits.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (hits.length > 0) {
        setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
      }
      return;
    }

    if (event.key === 'Home' && hits.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === 'End' && hits.length > 0) {
      event.preventDefault();
      setActiveIndex(hits.length - 1);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      executeHit(hits[clampedIndex]);
    }
  };

  if (!open) {
    return null;
  }

  const trimmedQuery = query.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/55 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-[580px] rounded-lg bg-[#18181f] border border-zinc-700/80 shadow-2xl overflow-hidden flex flex-col">
        {/* Search Input Header */}
        <div className="flex items-center gap-2 px-3 py-2.5 bg-[#141418] border-b border-zinc-800">
          <Search className="w-4 h-4 text-violet-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Type a command, panel name, layout preset, or debug view..."
            aria-label="Search editor commands"
            className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              title="Clear search"
              className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="px-1.5 py-0.5 rounded bg-zinc-800/90 border border-zinc-700/80 font-mono text-[10px] text-zinc-400">
            Esc
          </kbd>
        </div>

        {/* Results List */}
        <div
          role="listbox"
          aria-label="Matching commands"
          className="max-h-[360px] overflow-y-auto py-1 divide-y divide-zinc-800/30"
        >
          {hits.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 px-4 text-center text-zinc-500 gap-1.5">
              <Command className="w-5 h-5 opacity-50" />
              <div className="text-xs text-zinc-400">
                No commands matching <span className="font-mono text-zinc-200">"{trimmedQuery}"</span>
              </div>
              <div className="text-[11px] text-zinc-500">
                Try searching for a panel ("RDG", "History"), layout ("Material"), or debug mode ("Wireframe").
              </div>
            </div>
          ) : (
            hits.map((hit, idx) => {
              const isActive = idx === clampedIndex;
              const badgeStyle =
                CATEGORY_BADGE_STYLES[hit.command.category] ??
                'bg-zinc-700/40 text-zinc-300 border-zinc-600/40';
              const shortcutTokens = hit.command.shortcut
                ? formatShortcutTokens(hit.command.shortcut)
                : [];
              const showRecentPill = trimmedQuery.length === 0 && hit.recentRank !== null;

              return (
                <button
                  key={hit.command.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeHit(hit)}
                  className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-violet-600/22 text-zinc-100 border-l-2 border-violet-400'
                      : 'text-zinc-300 hover:bg-zinc-800/50 border-l-2 border-transparent'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className={`mt-0.5 px-1.5 py-0.5 rounded border font-mono text-[9px] font-semibold uppercase tracking-wide shrink-0 ${badgeStyle}`}
                    >
                      {renderHighlightedText(hit.command.category, hit.categoryRanges)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium truncate">
                          {renderHighlightedText(hit.command.title, hit.titleRanges)}
                        </span>
                        {showRecentPill && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-zinc-800 text-[9px] text-zinc-400 border border-zinc-700/70 shrink-0">
                            <Clock className="w-2.5 h-2.5" />
                            Recent
                          </span>
                        )}
                      </div>
                      {hit.command.description && (
                        <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                          {hit.command.description}
                        </div>
                      )}
                    </div>
                  </div>

                  {shortcutTokens.length > 0 && (
                    <div className="flex items-center gap-1 shrink-0">
                      {shortcutTokens.map((token, tokenIdx) => (
                        <kbd
                          key={`${hit.command.id}-k-${tokenIdx}`}
                          className="px-1.5 py-0.5 rounded bg-[#121216] border border-zinc-700/80 font-mono text-[10px] text-zinc-300"
                        >
                          {token}
                        </kbd>
                      ))}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between px-3 py-1.5 bg-[#141418] border-t border-zinc-800 text-[10px] text-zinc-500 font-mono">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" />
              Run
            </span>
            <span>Esc Close</span>
          </div>
          <span>
            {hits.length} {hits.length === 1 ? 'command' : 'commands'}
          </span>
        </div>
      </div>
    </div>
  );
};
