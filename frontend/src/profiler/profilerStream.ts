import { useEffect, useRef, useState } from 'react';
import type { ProfilerFrame } from '@/protocol/types';
import {
  DEFAULT_PROFILER_CAPACITY,
  ProfilerRingBuffer,
  type WorstSpikeResult,
} from './ringBuffer';

export interface ProfilerHudStats {
  frameIndex: number;
  frameTimeMs: number;
  fps: number;
}

/**
 * Non-reactive GPU Profiler frame stream backed by a fixed-capacity ring buffer.
 *
 * // WHY: Hard Invariant #4 & P-005 — routing `profiler.frame` notifications into this
 * // controller instead of Zustand keeps high-frequency GPU telemetry completely off React's
 * // reconciliation path. Canvas 2D views poll `getVersion()` inside `requestAnimationFrame`.
 */
export class ProfilerStreamController {
  private readonly buffer: ProfilerRingBuffer;
  private paused = false;
  private version = 0;

  constructor(capacity: number = DEFAULT_PROFILER_CAPACITY) {
    this.buffer = new ProfilerRingBuffer(capacity);
  }

  get capacity(): number {
    return this.buffer.capacity;
  }

  get size(): number {
    return this.buffer.size;
  }

  /**
   * Monotonically increasing revision counter for cheap dirty-checking in rAF loops.
   */
  getVersion(): number {
    return this.version;
  }

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    this.version += 1;
  }

  /**
   * Appends a frame if the stream is not paused. Returns true when accepted.
   */
  pushFrame(frame: ProfilerFrame): boolean {
    if (this.paused) {
      return false;
    }
    this.buffer.push(frame);
    this.version += 1;
    return true;
  }

  getFrameAt(index: number): ProfilerFrame | undefined {
    return this.buffer.at(index);
  }

  getLatestFrame(): ProfilerFrame | undefined {
    return this.buffer.latest();
  }

  findByFrameIndex(frameIndex: number): ProfilerFrame | undefined {
    return this.buffer.findByFrameIndex(frameIndex);
  }

  findWorstSpike(): WorstSpikeResult | null {
    return this.buffer.findWorstSpike();
  }

  forEachFrame(callback: (frame: ProfilerFrame, chronologicalIndex: number) => void): void {
    this.buffer.forEach(callback);
  }

  getFramesSnapshot(): ProfilerFrame[] {
    return this.buffer.toArray();
  }

  getHudStats(): ProfilerHudStats | null {
    const latest = this.buffer.latest();
    if (!latest) {
      return null;
    }
    return {
      frameIndex: latest.frameIndex,
      frameTimeMs: latest.frameTimeMs,
      fps: latest.fps,
    };
  }

  /**
   * Resets buffered samples and pause state (intended for test isolation or session reconnect).
   */
  reset(): void {
    this.buffer.clear();
    this.paused = false;
    this.version += 1;
  }
}

export const profilerStream = new ProfilerStreamController(DEFAULT_PROFILER_CAPACITY);

function statsEqual(a: ProfilerHudStats | null, b: ProfilerHudStats | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.frameIndex === b.frameIndex &&
    a.frameTimeMs === b.frameTimeMs &&
    a.fps === b.fps
  );
}

/**
 * Low-frequency throttled React hook for compact FPS/ms HUD badges (e.g. status bar, viewport header).
 *
 * // WHY: Hard Invariant #4 & P-005 — polls the non-reactive `profilerStream` at a fixed
 * // coarse cadence (default 250ms / 4Hz) instead of reacting to every 60Hz WebSocket frame,
 * // and preserves object identity when paused or unchanged to avoid wasted React renders.
 */
export function useProfilerHudStats(
  intervalMs = 250,
  stream: ProfilerStreamController = profilerStream,
): ProfilerHudStats | null {
  const [stats, setStats] = useState<ProfilerHudStats | null>(() => stream.getHudStats());
  const lastStatsRef = useRef<ProfilerHudStats | null>(stats);

  useEffect(() => {
    const sync = () => {
      const next = stream.getHudStats();
      if (statsEqual(lastStatsRef.current, next)) {
        return;
      }
      lastStatsRef.current = next;
      setStats(next);
    };

    sync();
    const timer = window.setInterval(sync, Math.max(50, intervalMs));
    return () => {
      window.clearInterval(timer);
    };
  }, [intervalMs, stream]);

  return stats;
}
