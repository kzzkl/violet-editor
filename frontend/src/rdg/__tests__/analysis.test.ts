import { describe, expect, it } from 'vitest';
import type { RdgGraphSnapshot } from '@/protocol/types';
import {
  computeRdgHighlight,
  getHeatmapStyle,
  getPassRole,
  inspectRdgPass,
  inspectRdgResource,
  resolveEdgeResources,
} from '../analysis';
import { computeRdgLayout } from '../layout';
import { computeResourceLifetimes } from '../lifetime';

const PIPELINE_RDG: RdgGraphSnapshot = {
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

describe('RDG dependency chain analysis & inspection', () => {
  it('returns inactive highlight when selection is none', () => {
    const hl = computeRdgHighlight(PIPELINE_RDG, { kind: 'none' });
    expect(hl.active).toBe(false);
    expect(getPassRole('vis', hl)).toBe('normal');
  });

  it('highlights all upstream producers and downstream consumers for a selected pass', () => {
    const hl = computeRdgHighlight(PIPELINE_RDG, { kind: 'pass', passId: 'shading' });

    expect(hl.active).toBe(true);
    expect(hl.selectedPassId).toBe('shading');
    expect(Array.from(hl.upstreamPassIds).sort()).toEqual(['cull', 'gtao', 'vis', 'vsm']);
    expect(Array.from(hl.downstreamPassIds).sort()).toEqual(['comp', 'post', 'taa']);

    // Unrelated sibling branch (`hzb`) must be dimmed and its edge excluded.
    expect(getPassRole('shading', hl)).toBe('selected');
    expect(getPassRole('vsm', hl)).toBe('upstream');
    expect(getPassRole('taa', hl)).toBe('downstream');
    expect(getPassRole('hzb', hl)).toBe('dimmed');
    expect(hl.highlightedEdgeIds.has('e2')).toBe(false);
    expect(hl.highlightedEdgeIds.has('e5')).toBe(true);
    expect(hl.highlightedEdgeIds.has('e8')).toBe(true);
  });

  it('handles cycles safely during upstream/downstream traversal', () => {
    const cyclic: RdgGraphSnapshot = {
      passes: [
        { id: 'a', name: 'A', queue: 'compute', timeMs: 1, reads: ['x'], writes: ['y'] },
        { id: 'b', name: 'B', queue: 'compute', timeMs: 1, reads: ['y'], writes: ['x'] },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b', resource: 'y' },
        { id: 'e2', source: 'b', target: 'a', resource: 'x' },
      ],
    };

    const hl = computeRdgHighlight(cyclic, { kind: 'pass', passId: 'a' });
    expect(hl.upstreamPassIds.has('b')).toBe(true);
    expect(hl.downstreamPassIds.has('b')).toBe(true);
    expect(hl.highlightedEdgeIds.has('e1')).toBe(true);
    expect(hl.highlightedEdgeIds.has('e2')).toBe(true);
  });

  it('highlights all producers, consumers, and carrying edges for a selected resource', () => {
    const hl = computeRdgHighlight(PIPELINE_RDG, { kind: 'resource', resource: 'Depth' });

    expect(hl.active).toBe(true);
    expect(hl.selectedResource).toBe('Depth');
    expect(Array.from(hl.producerPassIds)).toEqual(['vis']);
    expect(Array.from(hl.consumerPassIds).sort()).toEqual(['gtao', 'hzb', 'taa', 'vsm']);
    // Includes exact "Depth" edges (e2, e3) and composite edge "Depth + Vis" (e4).
    expect(Array.from(hl.highlightedEdgeIds).sort()).toEqual(['e2', 'e3', 'e4']);
    expect(getPassRole('vis', hl)).toBe('producer');
    expect(getPassRole('vsm', hl)).toBe('consumer');
    expect(getPassRole('comp', hl)).toBe('dimmed');
  });

  it('resolves composite edge labels and highlights associated writers/readers', () => {
    const compositeEdge = PIPELINE_RDG.edges.find((e) => e.id === 'e4');
    expect(compositeEdge).toBeDefined();
    if (!compositeEdge) return;

    const resolved = resolveEdgeResources(compositeEdge, PIPELINE_RDG);
    expect(resolved.sort()).toEqual(['Depth', 'VisibilityTex']);

    const hl = computeRdgHighlight(PIPELINE_RDG, { kind: 'edge', edgeId: 'e4' });
    expect(hl.selectedEdgeId).toBe('e4');
    expect(hl.producerPassIds.has('vis')).toBe(true);
    expect(hl.consumerPassIds.has('gtao')).toBe(true);
    expect(hl.consumerPassIds.has('shading')).toBe(true);
    expect(hl.highlightedEdgeIds.has('e4')).toBe(true);
    expect(hl.highlightedEdgeIds.has('e7')).toBe(true);
  });

  it('computes pass and resource inspection summaries accurately', () => {
    const layout = computeRdgLayout(PIPELINE_RDG);
    const lifetimes = computeResourceLifetimes(PIPELINE_RDG, layout.topologicalOrder);

    const passInfo = inspectRdgPass(PIPELINE_RDG, layout, 'vsm');
    expect(passInfo).not.toBeNull();
    expect(passInfo?.isCriticalPath).toBe(true);
    expect(passInfo?.timeSharePct).toBeCloseTo((1.45 / 6.42) * 100, 2);
    expect(passInfo?.directProducerIds).toEqual(['vis']);
    expect(passInfo?.directConsumerIds).toEqual(['shading']);

    const resInfo = inspectRdgResource(PIPELINE_RDG, lifetimes, 'VisibilityTex');
    expect(resInfo).not.toBeNull();
    expect(resInfo?.producerPassIds).toEqual(['vis']);
    expect(resInfo?.consumerPassIds.sort()).toEqual(['gtao', 'shading']);
    expect(resInfo?.kind).toBe('transient');
    expect(resInfo?.aliasingLane).not.toBeNull();
    expect(resInfo?.spanLength).toBeGreaterThanOrEqual(3);
  });

  it('produces monotonic heatmap intensity from cool blue to warm crimson', () => {
    const zero = getHeatmapStyle(0, 10, 4);
    const low = getHeatmapStyle(0.2, 10, 4);
    const mid = getHeatmapStyle(1.5, 10, 4);
    const hot = getHeatmapStyle(4.0, 10, 4);

    expect(zero.color).toBe('#3b82f6');
    expect(zero.intensity).toBe(0);
    expect(low.intensity).toBeLessThan(mid.intensity);
    expect(mid.intensity).toBeLessThan(hot.intensity);
    expect(hot.intensity).toBe(1);
    expect(hot.color).toBe('#ef4444');

    // Defensive zero-total check (no NaN).
    const empty = getHeatmapStyle(0, 0, 0);
    expect(Number.isNaN(empty.sharePct)).toBe(false);
    expect(empty.color).toBe('#3b82f6');
  });
});
