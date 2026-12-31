import { describe, expect, it } from 'vitest';
import {
  cloneProfilerFrame,
  compareProfilerFrames,
  sortComparisonRows,
} from '@/profiler/comparison';
import type { ProfilerFrame } from '@/protocol/types';

function createBaselineFrame(): ProfilerFrame {
  return {
    frameIndex: 100,
    frameTimeMs: 8.0,
    fps: 125.0,
    root: {
      name: 'GPU Frame',
      timeMs: 8.0,
      children: [
        { name: 'VSM Shadow', timeMs: 2.0, children: [] },
        {
          name: 'Lighting',
          timeMs: 4.0,
          children: [
            { name: 'GTAO', timeMs: 1.0, children: [] },
            { name: 'Shading', timeMs: 3.0, children: [] },
          ],
        },
        { name: 'TAA Resolve', timeMs: 1.0, children: [] },
        { name: 'Post Process', timeMs: 1.0, children: [] },
      ],
    },
  };
}

function createSpikeFrame(): ProfilerFrame {
  return {
    frameIndex: 142,
    frameTimeMs: 12.5,
    fps: 80.0,
    root: {
      name: 'GPU Frame',
      timeMs: 12.5,
      children: [
        { name: 'VSM Shadow', timeMs: 5.0, children: [] }, // +3.0 ms (+150%) regression
        {
          name: 'Lighting',
          timeMs: 5.5,
          children: [
            { name: 'GTAO', timeMs: 0.5, children: [] }, // -0.5 ms (-50%) improvement
            { name: 'SSGI', timeMs: 2.0, children: [] }, // NEW added pass
            { name: 'Shading', timeMs: 3.0, children: [] }, // unchanged
          ],
        },
        // TAA Resolve removed in Frame B
        { name: 'Post Process', timeMs: 2.0, children: [] }, // +1.0 ms (+100%)
      ],
    },
  };
}

describe('compareProfilerFrames', () => {
  it('computes deltas, percentages, added/removed statuses, and sorts by |delta| by default', () => {
    const summary = compareProfilerFrames(createBaselineFrame(), createSpikeFrame());

    expect(summary.frameAIndex).toBe(100);
    expect(summary.frameBIndex).toBe(142);
    expect(summary.deltaMs).toBeCloseTo(4.5, 5);
    expect(summary.deltaPct).toBeCloseTo(56.25, 5);

    // Top row by |deltaMs| is GPU Frame (+4.5), second is VSM Shadow (+3.0)
    expect(summary.rows[0].name).toBe('GPU Frame');
    expect(summary.rows[1].name).toBe('VSM Shadow');
    expect(summary.rows[1].deltaMs).toBeCloseTo(3.0, 5);
    expect(summary.rows[1].deltaPct).toBeCloseTo(150.0, 5);
    expect(summary.rows[1].status).toBe('regression');

    const ssgi = summary.rows.find((r) => r.name === 'SSGI');
    expect(ssgi).toBeDefined();
    expect(ssgi?.timeAMs).toBeNull();
    expect(ssgi?.timeBMs).toBeCloseTo(2.0, 5);
    expect(ssgi?.deltaMs).toBeCloseTo(2.0, 5);
    expect(ssgi?.deltaPct).toBeNull();
    expect(ssgi?.status).toBe('added');

    const taa = summary.rows.find((r) => r.name === 'TAA Resolve');
    expect(taa).toBeDefined();
    expect(taa?.timeAMs).toBeCloseTo(1.0, 5);
    expect(taa?.timeBMs).toBeNull();
    expect(taa?.deltaMs).toBeCloseTo(-1.0, 5);
    expect(taa?.deltaPct).toBeCloseTo(-100.0, 5);
    expect(taa?.status).toBe('removed');

    const gtao = summary.rows.find((r) => r.name === 'GTAO');
    expect(gtao?.status).toBe('improvement');
    expect(gtao?.deltaMs).toBeCloseTo(-0.5, 5);
    expect(gtao?.deltaPct).toBeCloseTo(-50.0, 5);

    const shading = summary.rows.find((r) => r.name === 'Shading');
    expect(shading?.status).toBe('unchanged');
    expect(shading?.deltaMs).toBeCloseTo(0, 5);
  });

  it('supports regression, improvement, and alphabetical sort orders', () => {
    const summary = compareProfilerFrames(createBaselineFrame(), createSpikeFrame(), 'deltaAsc');
    expect(summary.rows[0].name).toBe('TAA Resolve'); // -1.0 ms
    expect(summary.rows[1].name).toBe('GTAO'); // -0.5 ms

    const byName = sortComparisonRows(summary.rows, 'name');
    expect(byName[0].path).toBe('GPU Frame');
    expect(byName[byName.length - 1].path).toBe('GPU Frame > VSM Shadow');
  });

  it('aggregates duplicate sibling pass paths cleanly', () => {
    const frameA: ProfilerFrame = {
      frameIndex: 1,
      frameTimeMs: 3.0,
      fps: 333.3,
      root: {
        name: 'GPU Frame',
        timeMs: 3.0,
        children: [
          { name: 'Cascade', timeMs: 1.0, children: [] },
          { name: 'Cascade', timeMs: 2.0, children: [] },
        ],
      },
    };
    const frameB: ProfilerFrame = {
      frameIndex: 2,
      frameTimeMs: 4.5,
      fps: 222.2,
      root: {
        name: 'GPU Frame',
        timeMs: 4.5,
        children: [
          { name: 'Cascade', timeMs: 2.0, children: [] },
          { name: 'Cascade', timeMs: 2.5, children: [] },
        ],
      },
    };

    const summary = compareProfilerFrames(frameA, frameB);
    const cascade = summary.rows.find((r) => r.name === 'Cascade');
    expect(cascade?.timeAMs).toBeCloseTo(3.0, 5);
    expect(cascade?.timeBMs).toBeCloseTo(4.5, 5);
    expect(cascade?.deltaMs).toBeCloseTo(1.5, 5);
    expect(cascade?.deltaPct).toBeCloseTo(50.0, 5);
  });

  it('deeply clones pinned frames so mutations do not alias', () => {
    const original = createBaselineFrame();
    const cloned = cloneProfilerFrame(original);
    original.root.children[0].timeMs = 999;
    expect(cloned.root.children[0].timeMs).toBe(2.0);
  });
});
