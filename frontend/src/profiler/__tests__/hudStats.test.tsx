import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProfilerStreamController,
  useProfilerHudStats,
} from '@/profiler/profilerStream';
import type { ProfilerFrame } from '@/protocol/types';

type ActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

function makeFrame(frameIndex: number, frameTimeMs: number): ProfilerFrame {
  return {
    frameIndex,
    frameTimeMs,
    fps: Number((1000 / frameTimeMs).toFixed(1)),
    root: { name: 'GPU Frame', timeMs: frameTimeMs, children: [] },
  };
}

describe('useProfilerHudStats', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    vi.useRealTimers();
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  it('throttles HUD updates to intervalMs instead of re-rendering per pushed frame and stops when paused', () => {
    const stream = new ProfilerStreamController(60);
    let renderCount = 0;

    const Probe: React.FC = () => {
      renderCount += 1;
      const stats = useProfilerHudStats(250, stream);
      return (
        <div data-testid="hud">
          {stats ? `${stats.frameIndex}:${stats.frameTimeMs.toFixed(2)}` : 'empty'}
        </div>
      );
    };

    act(() => {
      root?.render(<Probe />);
    });

    expect(renderCount).toBe(1);
    expect(container?.textContent).toBe('empty');

    // Burst 60 frames before the 250ms throttle window elapses -> ZERO React renders!
    for (let i = 1; i <= 60; i += 1) {
      stream.pushFrame(makeFrame(i, 6.5));
    }
    expect(renderCount).toBe(1);

    // Advance by one 250ms tick -> renders once with latest frame #60.
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(renderCount).toBe(2);
    expect(container?.textContent).toBe('60:6.50');

    // Pause stream and advance several intervals -> shallow-equality avoids wasted re-renders!
    stream.setPaused(true);
    stream.pushFrame(makeFrame(61, 14.0));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(renderCount).toBe(2);
    expect(container?.textContent).toBe('60:6.50');
  });
});
