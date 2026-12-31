import { describe, expect, it } from 'vitest';
import type { RdgGraphSnapshot } from '@/protocol/types';
import {
  applyRdgAutoLayoutPositions,
  applyRdgNodeChanges,
  buildRdgFlowEdges,
  syncRdgFlowNodes,
} from '@/panels/rdg/rdgFlowState';
import { computeRdgHighlight } from '../analysis';
import { computeRdgLayout } from '../layout';

const MINI_SNAPSHOT: RdgGraphSnapshot = {
  passes: [
    { id: 'a', name: 'Pass A', queue: 'compute', timeMs: 0.5, reads: [], writes: ['Res1'] },
    { id: 'b', name: 'Pass B', queue: 'graphics', timeMs: 1.5, reads: ['Res1'], writes: ['Out'] },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'b', resource: 'Res1' }],
};

describe('rdgFlowState (P-008 ReactFlow v12 resilience)', () => {
  it('preserves node.measured across drag, snapshot refresh, and auto-layout', () => {
    const layout = computeRdgLayout(MINI_SNAPSHOT);
    let nodes = syncRdgFlowNodes(MINI_SNAPSHOT, layout, [], true);

    // Simulate @xyflow/react v12 measuring node DOM dimensions.
    nodes = applyRdgNodeChanges(
      [
        { type: 'dimensions', id: 'a', dimensions: { width: 232, height: 88 } },
        { type: 'dimensions', id: 'b', dimensions: { width: 232, height: 88 } },
      ],
      nodes,
    );
    expect(nodes[0].measured).toEqual({ width: 232, height: 88 });

    // Simulate user dragging node 'a' to a custom position.
    nodes = applyRdgNodeChanges(
      [{ type: 'position', id: 'a', position: { x: 500, y: 300 } }],
      nodes,
    );
    expect(nodes[0].position).toEqual({ x: 500, y: 300 });
    expect(nodes[0].measured).toEqual({ width: 232, height: 88 });

    // Snapshot timing refresh without topology change keeps both measured AND dragged position.
    const refreshedSnapshot: RdgGraphSnapshot = {
      ...MINI_SNAPSHOT,
      passes: [
        { ...MINI_SNAPSHOT.passes[0], timeMs: 0.75 },
        MINI_SNAPSHOT.passes[1],
      ],
    };
    const refreshedLayout = computeRdgLayout(refreshedSnapshot);
    nodes = syncRdgFlowNodes(refreshedSnapshot, refreshedLayout, nodes, false);
    expect(nodes[0].position).toEqual({ x: 500, y: 300 });
    expect(nodes[0].data.pass.timeMs).toBe(0.75);
    expect(nodes[0].measured).toEqual({ width: 232, height: 88 });

    // Auto-layout resets position back to topological coordinates while preserving measured.
    nodes = applyRdgAutoLayoutPositions(nodes, refreshedLayout);
    expect(nodes[0].position).toEqual({
      x: refreshedLayout.nodes.a.x,
      y: refreshedLayout.nodes.a.y,
    });
    expect(nodes[0].measured).toEqual({ width: 232, height: 88 });
  });

  it('builds highlighted, dimmed, and broken-cycle edge styles accurately', () => {
    const cyclic: RdgGraphSnapshot = {
      passes: [
        { id: 'a', name: 'A', queue: 'compute', timeMs: 0.5, reads: [], writes: ['r1'] },
        { id: 'b', name: 'B', queue: 'graphics', timeMs: 1.5, reads: ['r1'], writes: ['r2'] },
        { id: 'c', name: 'C', queue: 'transfer', timeMs: 0.2, reads: [], writes: [] },
      ],
      edges: [
        { id: 'e_ab', source: 'a', target: 'b', resource: 'r1' },
        { id: 'e_ba', source: 'b', target: 'a', resource: 'r2' },
      ],
    };

    const layout = computeRdgLayout(cyclic);
    const hlC = computeRdgHighlight(cyclic, { kind: 'pass', passId: 'c' });
    const edgesWhenCIsolated = buildRdgFlowEdges(cyclic, layout, hlC, 'queue');

    // Selecting isolated pass 'c' dims both edges between 'a' and 'b'.
    expect(edgesWhenCIsolated.every((e) => e.style?.opacity === 0.16)).toBe(true);

    // Broken cycle back-edge should carry dashed styling.
    const backEdge = edgesWhenCIsolated.find((e) => e.id === 'e_ba');
    expect(backEdge?.style?.strokeDasharray).toBe('5 4');
  });
});
