import React from 'react';
import { CheckCircle2, Clock, History, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useHistoryStore } from '@/commands/historyStore';
import { useEditorStore } from '@/stores/editorStore';

const CATEGORY_COLORS: Record<string, string> = {
  Workspace: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Viewport: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Renderer: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Entity: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  Material: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
  General: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
};

function formatClockTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const HistoryPanel: React.FC = () => {
  const entries = useHistoryStore((s) => s.entries);
  const currentIndex = useHistoryStore((s) => s.currentIndex);
  const maxDepth = useHistoryStore((s) => s.maxDepth);
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);
  const undoLabel = useHistoryStore((s) => s.undoLabel);
  const redoLabel = useHistoryStore((s) => s.redoLabel);
  const isApplying = useHistoryStore((s) => s.isApplying);
  const localUndo = useHistoryStore((s) => s.undo);
  const localRedo = useHistoryStore((s) => s.redo);
  const jumpTo = useHistoryStore((s) => s.jumpTo);
  const clear = useHistoryStore((s) => s.clear);

  const editorUndo = useEditorStore((s) => s.undo);
  const editorRedo = useEditorStore((s) => s.redo);

  const handleUndo = async () => {
    const didUndo = await localUndo();
    if (didUndo) {
      await editorUndo();
    }
  };

  const handleRedo = async () => {
    const didRedo = await localRedo();
    if (didRedo) {
      await editorRedo();
    }
  };

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <History className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="text-[11px] font-semibold text-zinc-200 truncate">Action History</span>
          <span className="px-1.5 py-0.2 rounded bg-zinc-800 font-mono text-[10px] text-zinc-400 shrink-0">
            {currentIndex + 1}/{entries.length}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!canUndo || isApplying}
            onClick={() => void handleUndo()}
            title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to Undo'}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo || isApplying}
            onClick={() => void handleRedo()}
            title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Shift+Z)` : 'Nothing to Redo'}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={entries.length === 0 || isApplying}
            onClick={clear}
            title="Clear History Stack"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[10px] text-zinc-300 cursor-pointer disabled:cursor-default"
          >
            <Trash2 className="w-3 h-3" />
            Clear
          </button>
        </div>
      </div>

      {/* History List or Empty State */}
      {entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-5 text-center text-zinc-500 gap-2">
          <History className="w-7 h-7 opacity-40 text-violet-400" />
          <div className="text-xs font-medium text-zinc-300">No recorded actions yet</div>
          <p className="text-[11px] leading-relaxed text-zinc-500 max-w-[260px]">
            Switch workspace layout presets, change viewport debug modes, or toggle the renderer
            via the toolbar or Command Palette (<span className="font-mono text-zinc-300">Ctrl+K</span>)
            to build reversible history steps.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto py-1 divide-y divide-zinc-800/40">
          {/* Baseline initial state marker (index -1) */}
          <button
            type="button"
            disabled={isApplying}
            onClick={() => void jumpTo(-1)}
            className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] cursor-pointer transition-colors ${
              currentIndex === -1
                ? 'bg-violet-600/25 text-zinc-100 border-l-2 border-violet-400'
                : 'text-zinc-400 hover:bg-zinc-800/50 border-l-2 border-transparent'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <RotateCcw className="w-3 h-3 text-zinc-500 shrink-0" />
              <span className="font-medium truncate">Initial State</span>
            </div>
            {currentIndex === -1 && (
              <span className="px-1.5 py-0.2 rounded-full bg-violet-500/25 border border-violet-400/40 font-mono text-[9px] text-violet-200 uppercase shrink-0">
                Current
              </span>
            )}
          </button>

          {/* Chronological entries */}
          {entries.map((entry, idx) => {
            const isCurrent = idx === currentIndex;
            const isUndone = idx > currentIndex;
            const categoryStyle =
              CATEGORY_COLORS[entry.category] ?? CATEGORY_COLORS.General;

            return (
              <button
                key={entry.id}
                type="button"
                disabled={isApplying}
                onClick={() => void jumpTo(idx)}
                className={`w-full text-left flex items-start justify-between gap-2 px-2.5 py-1.5 cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-violet-600/25 text-zinc-100 border-l-2 border-violet-400'
                    : isUndone
                      ? 'text-zinc-500 hover:bg-zinc-800/40 border-l-2 border-transparent'
                      : 'text-zinc-300 hover:bg-zinc-800/50 border-l-2 border-transparent'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <span className="font-mono text-[10px] text-zinc-500 mt-0.5 w-5 shrink-0">
                    #{idx + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1 py-0.2 rounded border font-mono text-[9px] uppercase shrink-0 ${
                          isUndone ? 'opacity-55 ' : ''
                        }${categoryStyle}`}
                      >
                        {entry.category}
                      </span>
                      <span
                        className={`text-[11px] truncate ${
                          isCurrent
                            ? 'font-semibold text-zinc-100'
                            : isUndone
                              ? 'italic text-zinc-500'
                              : 'font-medium text-zinc-200'
                        }`}
                      >
                        {entry.label}
                      </span>
                    </div>

                    {entry.detail && (
                      <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                        {entry.detail}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-0.5 shrink-0">
                  <span className="inline-flex items-center gap-0.5 font-mono text-[9px] text-zinc-500">
                    <Clock className="w-2.5 h-2.5" />
                    {formatClockTime(entry.timestamp)}
                  </span>
                  {isCurrent && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-violet-500/25 border border-violet-400/40 font-mono text-[9px] text-violet-200 uppercase">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Current
                    </span>
                  )}
                  {isUndone && (
                    <span className="font-mono text-[9px] text-zinc-600 uppercase">Undone</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between px-2.5 py-1 border-t border-zinc-800 bg-[#141418] text-[10px] font-mono text-zinc-500 shrink-0">
        <span>Click any step to jump</span>
        <span>Limit: {maxDepth}</span>
      </div>
    </div>
  );
};
