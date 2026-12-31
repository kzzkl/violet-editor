import { describe, expect, it } from 'vitest';
import type { RdgGraphSnapshot } from '@/protocol/types';
import { computeRdgLayout } from '../layout';

const SAMPLE_DEFERRED_RDG: RdgGraphSnapshot = {
  passes: [
    { id: 'cull', name: 'GPU Cull', queue: 'compute', timeMs: 0.42, reads: ['SceneBuffer'], writes: ['VisibleClusters'] },
    { id: 'vis', name: 'Visibility Buffer', queue: 'graphics', timeMs: 1.18, reads: ['VisibleClusters'], writes: ['VisibilityTex', 'Depth'] },
    { id: 'hzb', name: 'HZB Build', queue: 'compute', timeMs: 0.28, reads: ['Depth'], writes: ['HiZ'] },
    { id: 'vsm', name: 'VSM Page Render', queue: 'graphics', timeMs: 1.45, reads: ['Depth', 'VisibleClusters'], writes: ['VsmPhysicalPages'] },
    { id: 'gtao', name: 'GTAO Compute', queue: 'compute', timeMs: 0.64, reads: ['Depth', 'VisibilityTex'], writes: ['AoTex'] },
    { id: 'shading', name: 'Deferred Shading', queue: 'compute', timeMs: 1.32, reads: ['VisibilityTex', 'VsmPhysicalPages', 'AoTex'], writes: ['HdrColor'] },
    { id: 'taa', name: 'TAA Resolve', queue: 'compute', timeMs: 0.51, reads: ['HdrColor', 'Depth'], writes: ['ResolvedHdr'] },
    { id: 'post', name: 'Post Process', queue: 'compute', timeMs: 0.48, reads: ['ResolvedHdr'], writes: ['ViewportFinal'] },
    { id: 'comp', name: 'CEF Composite', queue: 'graphics', timeMs: 0.14, reads: ['ViewportFinal'], writes: ['Swapchain'] },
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

describe('computeRdgLayout', () => {
  it('handles empty snapshots gracefully', () => {
    const result = computeRdgLayout({ passes: [], edges: [] });
    expect(result.layerCount).toBe(0);
    expect(result.layers).toEqual([]);
    expect(result.topologicalOrder).toEqual([]);
    expect(result.totalTimeMs).toBe(0);
    expect(result.criticalPathPassIds).toEqual([]);
    expect(result.hasCycles).toBe(false);
  });

  it('assigns strict left-to-right topological layers and computes critical path metrics', () => {
    const result = computeRdgLayout(SAMPLE_DEFERRED_RDG);

    expect(result.hasCycles).toBe(false);
    expect(result.brokenEdgeIds).toEqual([]);
    expect(result.layerCount).toBe(7);
    expect(result.totalTimeMs).toBeCloseTo(6.42, 3);
    expect(result.maxPassTimeMs).toBeCloseTo(1.45, 3);

    // Every edge must flow strictly left-to-right in both layer index and x-coordinate.
    for (const edge of SAMPLE_DEFERRED_RDG.edges) {
      const src = result.nodes[edge.source];
      const dst = result.nodes[edge.target];
      expect(src).toBeDefined();
      expect(dst).toBeDefined();
      expect(src.layer).toBeLessThan(dst.layer);
      expect(src.x).toBeLessThan(dst.x);
    }

    // Critical path goes through VSM (1.45ms) rather than GTAO (0.64ms) or HZB (0.28ms).
    expect(result.criticalPathPassIds).toEqual([
      'cull',
      'vis',
      'vsm',
      'shading',
      'taa',
      'post',
      'comp',
    ]);
    expect(result.criticalPathTimeMs).toBeCloseTo(5.5, 3);
    expect(result.criticalPathEdgeIds).toContain('e1');
    expect(result.criticalPathEdgeIds).toContain('e3');
    expect(result.criticalPathEdgeIds).toContain('e5');

    // Deterministic output across repeated runs.
    const secondRun = computeRdgLayout(SAMPLE_DEFERRED_RDG);
    expect(secondRun).toEqual(result);
  });

  it('reduces edge crossings via barycenter ordering within layers', () => {
    const crossingGraph: RdgGraphSnapshot = {
      passes: [
        { id: 'a', name: 'A', queue: 'compute', timeMs: 1, reads: [], writes: ['r1'] },
        { id: 'b', name: 'B', queue: 'compute', timeMs: 1, reads: [], writes: ['r2'] },
        { id: 'c', name: 'C', queue: 'graphics', timeMs: 1, reads: ['r2'], writes: [] },
        { id: 'd', name: 'D', queue: 'graphics', timeMs: 1, reads: ['r1'], writes: [] },
      ],
      edges: [
        { id: 'e_ad', source: 'a', target: 'd', resource: 'r1' },
        { id: 'e_bc', source: 'b', target: 'c', resource: 'r2' },
      ],
    };

    const result = computeRdgLayout(crossingGraph);
    expect(result.layerCount).toBe(2);

    // Since A -> D and B -> C, the vertical ordering of (A, B) must match (D, C) with zero crossings.
    const aAboveB = result.nodes.a.y < result.nodes.b.y;
    const dAboveC = result.nodes.d.y < result.nodes.c.y;
    expect(dAboveC).toBe(aAboveB);
  });

  it('places disconnected nodes cleanly without coordinate overlap', () => {
    const disconnected: RdgGraphSnapshot = {
      passes: [
        { id: 'p1', name: 'Pass 1', queue: 'graphics', timeMs: 0.5, reads: [], writes: ['a'] },
        { id: 'iso1', name: 'Isolated 1', queue: 'transfer', timeMs: 0.2, reads: [], writes: [] },
        { id: 'p2', name: 'Pass 2', queue: 'compute', timeMs: 0.8, reads: ['a'], writes: [] },
        { id: 'iso2', name: 'Isolated 2', queue: 'transfer', timeMs: 0.1, reads: [], writes: [] },
      ],
      edges: [{ id: 'e1', source: 'p1', target: 'p2', resource: 'a' }],
    };

    const result = computeRdgLayout(disconnected);
    expect(result.layerCount).toBe(2);
    expect(result.nodes.p1.layer).toBe(0);
    expect(result.nodes.p2.layer).toBe(1);
    expect(result.nodes.iso1.layer).toBe(0);
    expect(result.nodes.iso2.layer).toBe(0);

    // Connected source p1 should appear above isolated nodes in layer 0.
    expect(result.nodes.p1.y).toBeLessThan(result.nodes.iso1.y);
    expect(result.nodes.iso1.y).toBeLessThan(result.nodes.iso2.y);

    // All positions must be unique.
    const coords = new Set(Object.values(result.nodes).map((n) => `${n.x},${n.y}`));
    expect(coords.size).toBe(4);
  });

  it('breaks cycles and self-loops gracefully without hanging', () => {
    const cyclicGraph: RdgGraphSnapshot = {
      passes: [
        { id: 'a', name: 'Pass A', queue: 'compute', timeMs: 0.5, reads: ['c_out'], writes: ['a_out'] },
        { id: 'b', name: 'Pass B', queue: 'graphics', timeMs: 1.0, reads: ['a_out'], writes: ['b_out'] },
        { id: 'c', name: 'Pass C', queue: 'compute', timeMs: 0.7, reads: ['b_out'], writes: ['c_out'] },
      ],
      edges: [
        { id: 'e_ab', source: 'a', target: 'b', resource: 'a_out' },
        { id: 'e_bc', source: 'b', target: 'c', resource: 'b_out' },
        { id: 'e_ca', source: 'c', target: 'a', resource: 'c_out' },
        { id: 'e_self', source: 'b', target: 'b', resource: 'self_feedback' },
      ],
    };

    const result = computeRdgLayout(cyclicGraph);
    expect(result.hasCycles).toBe(true);
    expect(result.brokenEdgeIds).toContain('e_self');
    expect(result.brokenEdgeIds).toContain('e_ca');
    expect(result.topologicalOrder).toEqual(['a', 'b', 'c']);
    expect(result.nodes.a.layer).toBe(0);
    expect(result.nodes.b.layer).toBe(1);
    expect(result.nodes.c.layer).toBe(2);
    expect(result.criticalPathPassIds).toEqual(['a', 'b', 'c']);
    expect(result.criticalPathTimeMs).toBeCloseTo(2.2, 3);
  });
});
