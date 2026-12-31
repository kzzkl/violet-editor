import React from 'react';
import { useProfilerHudStats } from '@/profiler/profilerStream';

/**
 * Isolated low-frequency (4Hz) HUD badge for `EditorShell` status bar.
 *
 * // WHY: Isolating `useProfilerHudStats` in a leaf component ensures `EditorShell` itself
 * // triggers zero React re-renders from GPU profiler telemetry (P-005 / Hard Invariant #4).
 */
export const ProfilerFooterBadge: React.FC = () => {
  const stats = useProfilerHudStats(250);
  if (!stats) {
    return null;
  }

  return (
    <>
      <span>Frame #{stats.frameIndex}</span>
      <span className="text-emerald-400">{stats.fps.toFixed(1)} FPS</span>
      <span className="text-violet-300">{stats.frameTimeMs.toFixed(2)} ms</span>
    </>
  );
};

/**
 * Isolated low-frequency (4Hz) HUD badge for `ViewportPanel` header.
 *
 * // WHY: Keeps `ViewportPanel` (and its ResizeObserver / Dockview slot) from re-rendering
 * // on incoming 60Hz profiler frames (P-005 / Hard Invariant #4).
 */
export const ProfilerViewportBadge: React.FC = () => {
  const stats = useProfilerHudStats(250);
  if (!stats) {
    return null;
  }

  return (
    <span className="text-emerald-400">
      {stats.fps.toFixed(0)} FPS ({stats.frameTimeMs.toFixed(2)} ms)
    </span>
  );
};

/**
 * Isolated low-frequency (5Hz) live readout for `ProfilerPanel`'s top bar when following live stream.
 */
export const ProfilerLiveHeaderStats: React.FC = () => {
  const stats = useProfilerHudStats(200);
  if (!stats) {
    return <span className="text-zinc-500">Waiting for samples…</span>;
  }

  return (
    <>
      <span className="text-zinc-400">#{stats.frameIndex}</span>
      <span className="text-emerald-400">{stats.fps.toFixed(1)} FPS</span>
      <span className="text-violet-300">{stats.frameTimeMs.toFixed(2)} ms</span>
    </>
  );
};
