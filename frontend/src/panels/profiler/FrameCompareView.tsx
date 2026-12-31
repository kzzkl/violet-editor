import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Flame, Pin, X } from 'lucide-react';
import {
  compareProfilerFrames,
  type ComparisonSortBy,
  type PassComparisonRow,
} from '@/profiler/comparison';
import type { ProfilerFrame } from '@/protocol/types';

interface FrameCompareViewProps {
  frameA: ProfilerFrame | null;
  frameB: ProfilerFrame | null;
  onPinCurrentAsA: () => void;
  onPinCurrentAsB: () => void;
  onCaptureWorstSpike: () => void;
  onSwapPins: () => void;
  onClearA: () => void;
  onClearB: () => void;
}

function formatSignedMs(deltaMs: number): string {
  const sign = deltaMs > 0 ? '+' : '';
  return `${sign}${deltaMs.toFixed(2)} ms`;
}

function formatDeltaPct(row: PassComparisonRow): string {
  if (row.status === 'added') return 'NEW';
  if (row.status === 'removed') return 'REMOVED';
  if (row.deltaPct === null) return '—';
  const sign = row.deltaPct > 0 ? '+' : '';
  return `${sign}${row.deltaPct.toFixed(1)}%`;
}

function deltaColorClass(deltaMs: number, status: PassComparisonRow['status']): string {
  if (status === 'added') return 'text-amber-300';
  if (status === 'removed') return 'text-sky-300';
  if (status === 'unchanged') return 'text-zinc-400';
  return deltaMs > 0 ? 'text-rose-400' : 'text-emerald-400';
}

export const FrameCompareView: React.FC<FrameCompareViewProps> = ({
  frameA,
  frameB,
  onPinCurrentAsA,
  onPinCurrentAsB,
  onCaptureWorstSpike,
  onSwapPins,
  onClearA,
  onClearB,
}) => {
  const [sortBy, setSortBy] = useState<ComparisonSortBy>('absDelta');
  const [filterText, setFilterText] = useState('');

  const summary = useMemo(() => {
    if (!frameA || !frameB) return null;
    return compareProfilerFrames(frameA, frameB, sortBy);
  }, [frameA, frameB, sortBy]);

  const filteredRows = useMemo(() => {
    if (!summary) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return summary.rows;
    return summary.rows.filter(
      (r) => r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q),
    );
  }, [summary, filterText]);

  const maxAbsDelta = useMemo(() => {
    let max = 0.01;
    for (const row of filteredRows) {
      const abs = Math.abs(row.deltaMs);
      if (abs > max) max = abs;
    }
    return max;
  }, [filteredRows]);

  if (!frameA || !frameB || !summary) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 gap-3 text-center bg-[#14141a]">
        <div className="text-xs font-medium text-zinc-200">
          Pin two frames to compare per-pass GPU timings
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="px-2 py-1 rounded bg-zinc-900 border border-cyan-500/40 text-cyan-300">
            Frame A: {frameA ? `#${frameA.frameIndex} (${frameA.frameTimeMs.toFixed(2)} ms)` : 'Unset'}
          </span>
          <span className="px-2 py-1 rounded bg-zinc-900 border border-fuchsia-500/40 text-fuchsia-300">
            Frame B: {frameB ? `#${frameB.frameIndex} (${frameB.frameTimeMs.toFixed(2)} ms)` : 'Unset'}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
          <button
            type="button"
            onClick={onPinCurrentAsA}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] text-cyan-200 cursor-pointer"
          >
            <Pin className="w-3 h-3" />
            Pin Current as A
          </button>
          <button
            type="button"
            onClick={onPinCurrentAsB}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-500/40 text-[11px] text-fuchsia-200 cursor-pointer"
          >
            <Pin className="w-3 h-3" />
            Pin Current as B
          </button>
          <button
            type="button"
            onClick={onCaptureWorstSpike}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] text-rose-200 cursor-pointer"
          >
            <Flame className="w-3 h-3" />
            Capture Worst Spike as B
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#14141a]">
      {/* Comparison Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#181820] border-b border-zinc-800 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 font-mono">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
            A #{summary.frameAIndex}: {summary.frameATimeMs.toFixed(2)} ms
            <button
              type="button"
              onClick={onClearA}
              title="Clear Frame A"
              className="hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>

          <button
            type="button"
            onClick={onSwapPins}
            title="Swap Frame A and Frame B"
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>

          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-fuchsia-500/15 border border-fuchsia-500/35 text-fuchsia-300">
            B #{summary.frameBIndex}: {summary.frameBTimeMs.toFixed(2)} ms
            <button
              type="button"
              onClick={onClearB}
              title="Clear Frame B"
              className="hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>

          <span
            className={`font-semibold ${
              Math.abs(summary.deltaMs) < 0.005
                ? 'text-zinc-400'
                : summary.deltaMs > 0
                  ? 'text-rose-400'
                  : 'text-emerald-400'
            }`}
          >
            {formatSignedMs(summary.deltaMs)}
            {summary.deltaPct !== null
              ? ` (${summary.deltaPct > 0 ? '+' : ''}${summary.deltaPct.toFixed(1)}%)`
              : ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter pass…"
            className="h-5 w-32 px-1.5 rounded bg-[#111116] border border-zinc-700 text-[11px] text-zinc-200 placeholder:text-zinc-500 outline-none focus:border-violet-500"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ComparisonSortBy)}
            aria-label="Sort comparison rows"
            className="h-5 px-1.5 rounded bg-[#111116] border border-zinc-700 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
          >
            <option value="absDelta">Sort: |Delta|</option>
            <option value="deltaDesc">Sort: Regressions</option>
            <option value="deltaAsc">Sort: Improvements</option>
            <option value="timeB">Sort: Frame B ms</option>
            <option value="timeA">Sort: Frame A ms</option>
            <option value="name">Sort: Pass Name</option>
          </select>
        </div>
      </div>

      {/* Table Header */}
      <div className="grid grid-cols-[minmax(140px,1fr)_68px_68px_76px_64px_64px] items-center px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800 bg-[#16161d]">
        <span>Render Pass</span>
        <span className="text-right">A (ms)</span>
        <span className="text-right">B (ms)</span>
        <span className="text-right">Delta</span>
        <span className="text-right">Delta %</span>
        <span className="text-right">Impact</span>
      </div>

      {/* Table Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {filteredRows.map((row) => {
          const barPct = Math.min(100, (Math.abs(row.deltaMs) / maxAbsDelta) * 100);
          return (
            <div
              key={row.path}
              title={row.path}
              className="grid grid-cols-[minmax(140px,1fr)_68px_68px_76px_64px_64px] items-center h-6 px-2.5 border-b border-zinc-800/50 hover:bg-zinc-800/35 text-[11px]"
            >
              <span
                className="truncate text-zinc-200 pr-2"
                style={{ paddingLeft: `${row.depth * 12}px` }}
              >
                {row.name}
              </span>
              <span className="text-right font-mono text-zinc-400">
                {row.timeAMs !== null ? row.timeAMs.toFixed(2) : '—'}
              </span>
              <span className="text-right font-mono text-zinc-200">
                {row.timeBMs !== null ? row.timeBMs.toFixed(2) : '—'}
              </span>
              <span className={`text-right font-mono font-medium ${deltaColorClass(row.deltaMs, row.status)}`}>
                {formatSignedMs(row.deltaMs)}
              </span>
              <span className={`text-right font-mono text-[10px] ${deltaColorClass(row.deltaMs, row.status)}`}>
                {formatDeltaPct(row)}
              </span>
              <div className="flex items-center justify-end pl-2">
                <div className="w-full h-1.5 bg-zinc-800/90 rounded overflow-hidden">
                  <div
                    className={`h-full ${
                      row.deltaMs > 0 ? 'bg-rose-500' : row.deltaMs < 0 ? 'bg-emerald-500' : 'bg-zinc-600'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
