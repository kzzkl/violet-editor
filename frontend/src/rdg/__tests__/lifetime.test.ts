import { describe, expect, it } from 'vitest';
import type { RdgGraphSnapshot } from '@/protocol/types';
import { computeRdgLayout } from '../layout';
import { computeResourceLifetimes } from '../lifetime';

describe('computeResourceLifetimes', () => {
  it('handles empty snapshots cleanly', () => {
    const summary = computeResourceLifetimes({ passes: [], edges: [] });
    expect(summary.orderedPasses).toEqual([]);
    expect(summary.resources).toEqual([]);
    expect(summary.aliasingLanes).toEqual([]);
    expect(summary.transientCount).toBe(0);
    expect(summary.peakConcurrentTransients).toBe(0);
  });

  it('packs non-overlapping transient resources into a single aliasing lane', () => {
    const sequential: RdgGraphSnapshot = {
      passes: [
        { id: 'p0', name: 'P0', queue: 'compute', timeMs: 0.5, reads: ['Input'], writes: ['TempA'] },
        { id: 'p1', name: 'P1', queue: 'compute', timeMs: 0.5, reads: ['TempA'], writes: [] },
        { id: 'p2', name: 'P2', queue: 'graphics', timeMs: 0.5, reads: [], writes: ['TempB'] },
        { id: 'p3', name: 'P3', queue: 'graphics', timeMs: 0.5, reads: ['TempB'], writes: [] },
        { id: 'p4', name: 'P4', queue: 'compute', timeMs: 0.5, reads: [], writes: ['TempC'] },
        { id: 'p5', name: 'P5', queue: 'graphics', timeMs: 0.5, reads: ['TempC'], writes: ['Swapchain'] },
      ],
      edges: [
        { id: 'e1', source: 'p0', target: 'p1', resource: 'TempA' },
        { id: 'e2', source: 'p1', target: 'p2', resource: 'Sync1' },
        { id: 'e3', source: 'p2', target: 'p3', resource: 'TempB' },
        { id: 'e4', source: 'p3', target: 'p4', resource: 'Sync2' },
        { id: 'e5', source: 'p4', target: 'p5', resource: 'TempC' },
      ],
    };

    const summary = computeResourceLifetimes(sequential, ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);

    // TempA [0..1], TempB [2..3], TempC [4..5] do not overlap and can share Lane 0.
    expect(summary.byName.TempA.firstPassIndex).toBe(0);
    expect(summary.byName.TempA.lastPassIndex).toBe(1);
    expect(summary.byName.TempB.firstPassIndex).toBe(2);
    expect(summary.byName.TempB.lastPassIndex).toBe(3);
    expect(summary.byName.TempC.firstPassIndex).toBe(4);
    expect(summary.byName.TempC.lastPassIndex).toBe(5);

    expect(summary.byName.TempA.aliasingLane).toBe(0);
    expect(summary.byName.TempB.aliasingLane).toBe(0);
    expect(summary.byName.TempC.aliasingLane).toBe(0);

    // External input & output are not placed into transient aliasing lanes.
    expect(summary.byName.Input.kind).toBe('external_input');
    expect(summary.byName.Input.aliasingLane).toBeNull();
    expect(summary.byName.Swapchain.kind).toBe('external_output');
    expect(summary.byName.Swapchain.aliasingLane).toBeNull();
  });

  it('never assigns overlapping or endpoint-touching resources to the same aliasing lane', () => {
    const overlapping: RdgGraphSnapshot = {
      passes: [
        { id: 'p0', name: 'P0', queue: 'compute', timeMs: 1, reads: [], writes: ['A'] },
        { id: 'p1', name: 'P1', queue: 'compute', timeMs: 1, reads: ['A'], writes: ['B'] },
        { id: 'p2', name: 'P2', queue: 'compute', timeMs: 1, reads: ['A', 'B'], writes: ['C'] },
        { id: 'p3', name: 'P3', queue: 'compute', timeMs: 1, reads: ['B', 'C'], writes: [] },
        { id: 'p4', name: 'P4', queue: 'compute', timeMs: 1, reads: ['C'], writes: ['D'] },
        { id: 'p5', name: 'P5', queue: 'compute', timeMs: 1, reads: ['D'], writes: [] },
      ],
      edges: [
        { id: 'e1', source: 'p0', target: 'p1', resource: 'A' },
        { id: 'e2', source: 'p1', target: 'p2', resource: 'B' },
        { id: 'e3', source: 'p2', target: 'p3', resource: 'C' },
        { id: 'e4', source: 'p3', target: 'p4', resource: 'C' },
        { id: 'e5', source: 'p4', target: 'p5', resource: 'D' },
      ],
    };

    const summary = computeResourceLifetimes(overlapping, ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);

    // A: [0..2], B: [1..3], C: [2..4], D: [4..5]
    // Notice A [0..2] and C [2..4] both touch pass 2 -> they overlap and must NOT share a lane.
    expect(summary.byName.A.aliasingLane).not.toBe(summary.byName.C.aliasingLane);
    // D [4..5] starts strictly after A [0..2] and B [1..3] finish -> D reuses Lane 0!
    expect(summary.byName.D.aliasingLane).toBe(0);
    // Optimal interval coloring: lane count must equal peak concurrent transient resources (3 at pass 2).
    expect(summary.peakConcurrentTransients).toBe(3);
    expect(summary.aliasingLanes.length).toBe(3);
    expect(summary.aliasedSlotSavings).toBe(1);

    // Verify strict non-overlap invariant within every aliasing lane.
    for (const lane of summary.aliasingLanes) {
      for (let i = 1; i < lane.resources.length; i++) {
        expect(lane.resources[i].firstPassIndex).toBeGreaterThan(
          lane.resources[i - 1].lastPassIndex,
        );
      }
    }
  });

  it('tracks write vs read pass indices accurately on a deferred render pipeline', () => {
    const deferred: RdgGraphSnapshot = {
      passes: [
        { id: 'cull', name: 'GPU Cull', queue: 'compute', timeMs: 0.42, reads: ['SceneBuffer', 'HiZPrev'], writes: ['VisibleClusters'] },
        { id: 'vis', name: 'Visibility Buffer', queue: 'graphics', timeMs: 1.18, reads: ['VisibleClusters'], writes: ['VisibilityTex', 'Depth'] },
        { id: 'hzb', name: 'HZB Build', queue: 'compute', timeMs: 0.28, reads: ['Depth'], writes: ['HiZ'] },
        { id: 'vsm', name: 'VSM', queue: 'graphics', timeMs: 1.45, reads: ['Depth', 'VisibleClusters'], writes: ['VsmPhysicalPages'] },
        { id: 'gtao', name: 'GTAO', queue: 'compute', timeMs: 0.64, reads: ['Depth', 'VisibilityTex'], writes: ['AoTex'] },
        { id: 'shading', name: 'Shading', queue: 'compute', timeMs: 1.32, reads: ['VisibilityTex', 'VsmPhysicalPages', 'AoTex'], writes: ['HdrColor'] },
        { id: 'taa', name: 'TAA', queue: 'compute', timeMs: 0.51, reads: ['HdrColor', 'Depth'], writes: ['ResolvedHdr'] },
        { id: 'post', name: 'Post', queue: 'compute', timeMs: 0.48, reads: ['ResolvedHdr'], writes: ['ViewportFinal'] },
        { id: 'comp', name: 'Composite', queue: 'graphics', timeMs: 0.14, reads: ['ViewportFinal', 'CefUiTexture'], writes: ['Swapchain'] },
      ],
      edges: [
        { id: 'e1', source: 'cull', target: 'vis', resource: 'VisibleClusters' },
        { id: 'e2', source: 'vis', target: 'hzb', resource: 'Depth' },
        { id: 'e3', source: 'vis', target: 'vsm', resource: 'Depth' },
        { id: 'e4', source: 'vis', target: 'gtao', resource: 'Depth + Vis' },
        { id: 'e5', source: 'vsm', target: 'shading', resource: 'VsmPhysicalPages' },
        { id: 'e6', source: 'gtao', target: 'shading', resource: 'AoTex' },
        { id: 'e7', source: 'vis', target: 'shading', resource: 'VisibilityTex' },
        { id: 'e8', source: 'shading', target: 'taa', resource: 'HdrColor' },
        { id: 'e9', source: 'taa', target: 'post', resource: 'ResolvedHdr' },
        { id: 'e10', source: 'post', target: 'comp', resource: 'ViewportFinal' },
      ],
    };

    const layout = computeRdgLayout(deferred);
    const summary = computeResourceLifetimes(deferred, layout.topologicalOrder);

    // Depth is written by vis (index 1) and read by hzb, vsm, gtao, taa (index 6).
    const depth = summary.byName.Depth;
    expect(depth.writePassIndices).toEqual([1]);
    expect(depth.readPassIndices.length).toBe(4);
    expect(depth.firstPassIndex).toBe(1);
    expect(depth.lastPassIndex).toBe(6);
    expect(depth.spanLength).toBe(6);

    // Optimal interval coloring achieves lane count == peak concurrency with positive aliasing savings.
    expect(summary.transientCount).toBe(8);
    expect(summary.aliasingLanes.length).toBe(summary.peakConcurrentTransients);
    expect(summary.aliasedSlotSavings).toBeGreaterThan(0);
  });

  it('derives lifetimes from edges when passes omit reads/writes declarations', () => {
    const edgeOnly: RdgGraphSnapshot = {
      passes: [
        { id: 'a', name: 'A', queue: 'compute', timeMs: 0.5, reads: [], writes: [] },
        { id: 'b', name: 'B', queue: 'graphics', timeMs: 1.0, reads: [], writes: [] },
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b', resource: 'ShadowMap' }],
    };

    const summary = computeResourceLifetimes(edgeOnly);
    expect(summary.byName.ShadowMap).toBeDefined();
    expect(summary.byName.ShadowMap.kind).toBe('transient');
    expect(summary.byName.ShadowMap.firstPassIndex).toBe(0);
    expect(summary.byName.ShadowMap.lastPassIndex).toBe(1);
    expect(summary.byName.ShadowMap.aliasingLane).toBe(0);
  });
});
