import { describe, expect, it } from 'vitest';
import {
  buildFlamegraphBlocks,
  DEFAULT_FLAMEGRAPH_METRICS,
  DEFAULT_FLAMEGRAPH_VIEWPORT,
  focusBlockViewport,
  getFlamegraphBlockRect,
  getFlamegraphZoomFactor,
  hitTestFlamegraph,
  MIN_FLAMEGRAPH_VIEW_SPAN,
  panFlamegraphViewport,
  zoomFlamegraphViewport,
} from '@/profiler/flamegraph';
import type { ProfilerFrame } from '@/protocol/types';

function createSampleFrame(): ProfilerFrame {
  return {
    frameIndex: 42,
    frameTimeMs: 10.0,
    fps: 100.0,
    root: {
      name: 'GPU Frame',
      timeMs: 10.0,
      children: [
        {
          name: 'Geometry',
          timeMs: 4.0,
          children: [
            { name: 'Cluster Cull', timeMs: 1.0, children: [] },
            { name: 'Visibility Buffer', timeMs: 2.5, children: [] },
            // 0.5 ms exclusive self time in Geometry
          ],
        },
        {
          name: 'Lighting',
          timeMs: 4.0,
          children: [
            { name: 'GTAO', timeMs: 1.0, children: [] },
            { name: 'SSGI', timeMs: 0.0, children: [] }, // zero-duration skipped from visual layout
            { name: 'Deferred Shading', timeMs: 3.0, children: [] },
          ],
        },
        { name: 'Post Process', timeMs: 2.0, children: [] },
      ],
    },
  };
}

describe('flamegraph layout and hit-testing', () => {
  it('builds hierarchical blocks with accurate offsets, selfMs, percentages, and skips zero-duration nodes', () => {
    const layout = buildFlamegraphBlocks(createSampleFrame());

    expect(layout.totalMs).toBeCloseTo(10.0, 5);
    expect(layout.maxDepth).toBe(2);
    // 1 root + 3 depth-1 + 4 non-zero depth-2 (SSGI 0ms skipped) = 8 blocks
    expect(layout.blocks).toHaveLength(8);
    expect(layout.blocks.find((b) => b.name === 'SSGI')).toBeUndefined();

    const geom = layout.blocks.find((b) => b.name === 'Geometry');
    expect(geom).toBeDefined();
    expect(geom?.depth).toBe(1);
    expect(geom?.startMs).toBeCloseTo(0, 5);
    expect(geom?.durationMs).toBeCloseTo(4.0, 5);
    expect(geom?.selfMs).toBeCloseTo(0.5, 5);
    expect(geom?.framePct).toBeCloseTo(40.0, 5);

    const vis = layout.blocks.find((b) => b.name === 'Visibility Buffer');
    expect(vis?.depth).toBe(2);
    expect(vis?.startMs).toBeCloseTo(1.0, 5);
    expect(vis?.durationMs).toBeCloseTo(2.5, 5);
    expect(vis?.path).toBe('GPU Frame > Geometry > Visibility Buffer');

    const shading = layout.blocks.find((b) => b.name === 'Deferred Shading');
    expect(shading?.startMs).toBeCloseTo(5.0, 5);
    expect(shading?.durationMs).toBeCloseTo(3.0, 5);

    const post = layout.blocks.find((b) => b.name === 'Post Process');
    expect(post?.startMs).toBeCloseTo(8.0, 5);
    expect(post?.durationMs).toBeCloseTo(2.0, 5);
  });

  it('proportionally scales overflowing children to stay within parent interval', () => {
    const overflowFrame: ProfilerFrame = {
      frameIndex: 1,
      frameTimeMs: 5.0,
      fps: 200,
      root: {
        name: 'GPU Frame',
        timeMs: 5.0,
        children: [
          {
            name: 'Parent',
            timeMs: 2.0,
            children: [
              { name: 'Child A', timeMs: 2.0, children: [] },
              { name: 'Child B', timeMs: 2.0, children: [] },
            ],
          },
          { name: 'Sibling', timeMs: 3.0, children: [] },
        ],
      },
    };

    const layout = buildFlamegraphBlocks(overflowFrame);
    const parent = layout.blocks.find((b) => b.name === 'Parent')!;
    const childA = layout.blocks.find((b) => b.name === 'Child A')!;
    const childB = layout.blocks.find((b) => b.name === 'Child B')!;

    expect(childA.durationMs).toBeCloseTo(1.0, 5);
    expect(childB.startMs).toBeCloseTo(1.0, 5);
    expect(childB.startMs + childB.durationMs).toBeLessThanOrEqual(parent.startMs + parent.durationMs + 1e-6);
  });

  it('handles zero-duration frames gracefully', () => {
    const emptyFrame: ProfilerFrame = {
      frameIndex: 0,
      frameTimeMs: 0,
      fps: 0,
      root: { name: 'GPU Frame', timeMs: 0, children: [] },
    };
    const layout = buildFlamegraphBlocks(emptyFrame);
    expect(layout.totalMs).toBe(0);
    expect(layout.blocks).toEqual([]);
    expect(
      hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 100, 40, DEFAULT_FLAMEGRAPH_METRICS),
    ).toBeNull();
  });

  it('hit-tests blocks accurately at 1x and under horizontal zoom + pan', () => {
    const layout = buildFlamegraphBlocks(createSampleFrame());
    const metrics = {
      width: 1000,
      height: 240,
      paddingLeft: 0,
      paddingRight: 0,
      paddingTop: 20,
      rowHeight: 20,
      rowGap: 4,
    };

    // Depth 0 row is y=[20, 40], Depth 1 is y=[44, 64], Depth 2 is y=[68, 88].
    expect(hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 500, 10, metrics)).toBeNull(); // ruler
    expect(hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 500, 42, metrics)).toBeNull(); // row gap
    expect(hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 500, 30, metrics)?.name).toBe('GPU Frame');
    // Lighting spans [4.0, 8.0]ms => x=[400, 800]
    expect(hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 600, 54, metrics)?.name).toBe('Lighting');
    // Deferred Shading spans [5.0, 8.0]ms => x=[500, 800]
    const shading = hitTestFlamegraph(layout, DEFAULT_FLAMEGRAPH_VIEWPORT, 650, 78, metrics);
    expect(shading?.name).toBe('Deferred Shading');

    // Focus directly onto Deferred Shading ([5.0, 8.0]ms)
    const focusedVp = focusBlockViewport(shading!, layout.totalMs);
    expect(getFlamegraphZoomFactor(focusedVp)).toBeGreaterThan(3);

    // Center of canvas at depth 2 must still hit Deferred Shading
    expect(hitTestFlamegraph(layout, focusedVp, 500, 78, metrics)?.name).toBe('Deferred Shading');
    // Off-screen Geometry block ([0, 4.0]ms) should be culled
    const geom = layout.blocks.find((b) => b.name === 'Geometry')!;
    expect(getFlamegraphBlockRect(geom, layout.totalMs, focusedVp, metrics)).toBeNull();

    // Panning right (dragging right moves window left into earlier Geometry passes and clamps at 0)
    const pannedVp = panFlamegraphViewport(focusedVp, 2000, metrics.width);
    expect(pannedVp.viewStart).toBeCloseTo(0, 5);
    expect(hitTestFlamegraph(layout, pannedVp, 100, 54, metrics)?.name).toBe('Geometry');
    expect(hitTestFlamegraph(layout, pannedVp, 100, 78, metrics)?.name).toBe('Cluster Cull');
  });

  it('zooms around pointer anchor and clamps minimum span', () => {
    const vp1 = zoomFlamegraphViewport(DEFAULT_FLAMEGRAPH_VIEWPORT, 0.25, 0.5);
    expect(vp1.viewEnd - vp1.viewStart).toBeCloseTo(0.5, 5);
    // Anchor at 0.25 of new window should still equal 0.25 of full frame
    const anchorAfter = vp1.viewStart + 0.25 * (vp1.viewEnd - vp1.viewStart);
    expect(anchorAfter).toBeCloseTo(0.25, 5);

    // Extreme zoom-in clamps at MIN_FLAMEGRAPH_VIEW_SPAN
    let zoomed = vp1;
    for (let i = 0; i < 40; i += 1) {
      zoomed = zoomFlamegraphViewport(zoomed, 0.5, 0.5);
    }
    expect(zoomed.viewEnd - zoomed.viewStart).toBeCloseTo(MIN_FLAMEGRAPH_VIEW_SPAN, 6);
  });
});
