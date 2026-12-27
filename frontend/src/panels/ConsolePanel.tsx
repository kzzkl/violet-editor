import React, { useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';
import type { LogLevel } from '@/protocol/types';

const LEVEL_STYLES: Record<LogLevel, string> = {
  trace: 'text-zinc-500',
  info: 'text-sky-400',
  warn: 'text-amber-400',
  error: 'text-rose-400',
};

export const ConsolePanel: React.FC = () => {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>('all');
  const logs = useEditorStore((s) => s.logs);
  const clearLogs = useEditorStore((s) => s.clearLogs);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
      if (!q) return true;
      return (
        entry.message.toLowerCase().includes(q) || entry.tag.toLowerCase().includes(q)
      );
    });
  }, [logs, query, levelFilter]);

  return (
    <div className="flex flex-col w-full h-full bg-[#16161b]">
      <div className="flex items-center gap-2 px-2 py-1.5 border-b border-zinc-800 bg-[#1a1a21]">
        <div className="flex items-center gap-1.5 flex-1 h-6 px-2 rounded bg-[#121216] border border-zinc-700/70">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs..."
            className="w-full bg-transparent text-[11px] text-zinc-200 placeholder-zinc-500 outline-none"
          />
        </div>

        <select
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value as LogLevel | 'all')}
          className="h-6 px-1.5 rounded bg-[#121216] border border-zinc-700/70 text-[11px] text-zinc-200 outline-none"
        >
          <option value="all">All Levels</option>
          <option value="trace">Trace</option>
          <option value="info">Info</option>
          <option value="warn">Warn</option>
          <option value="error">Error</option>
        </select>

        <button
          type="button"
          onClick={clearLogs}
          className="flex items-center gap-1 h-6 px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
          Clear
        </button>
      </div>

      <div className="flex-1 overflow-y-auto font-mono text-[11px] divide-y divide-zinc-800/40">
        {filtered.map((entry) => (
          <div key={entry.id} className="flex items-start gap-2 px-2.5 py-1 hover:bg-zinc-800/30">
            <span className="text-zinc-600 shrink-0">{entry.timestamp}</span>
            <span className={`uppercase w-10 shrink-0 font-semibold ${LEVEL_STYLES[entry.level]}`}>
              {entry.level}
            </span>
            <span className="text-violet-400 shrink-0">[{entry.tag}]</span>
            <span className="text-zinc-300 break-all">{entry.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
