import { describe, expect, it } from 'vitest';
import {
  distancePointToSvgPath,
  pickClosestEdgeId,
  sampleSvgEdgePath,
} from '@/panels/material/edgeHitTest';

describe('edgeHitTest geometry', () => {
  it('samples ReactFlow cubic Bezier SVG paths accurately', () => {
    const pts = sampleSvgEdgePath('M0,0 C50,0 50,100 100,100', 10);
    expect(pts).toHaveLength(11);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[10]).toEqual({ x: 100, y: 100 });
    // Midpoint of symmetric S-curve should be at (50, 50)
    expect(pts[5].x).toBeCloseTo(50, 3);
    expect(pts[5].y).toBeCloseTo(50, 3);
  });

  it('always picks the geometrically closest parallel wire regardless of DOM order', () => {
    // Two parallel horizontal Bezier edges spaced 14px apart vertically.
    // edge_top is earlier in DOM; edge_bottom is later in DOM (so SVG would let edge_bottom steal clicks).
    const candidates = [
      { id: 'edge_top', pathD: 'M0,100 C80,100 120,100 200,100' },
      { id: 'edge_bottom', pathD: 'M0,114 C80,114 120,114 200,114' },
    ];

    // Cursor at y=103 is 3px from edge_top and 11px from edge_bottom -> must pick edge_top.
    expect(pickClosestEdgeId({ x: 100, y: 103 }, candidates, 12)).toBe('edge_top');

    // Cursor at y=111 is 3px from edge_bottom and 11px from edge_top -> must pick edge_bottom.
    expect(pickClosestEdgeId({ x: 100, y: 111 }, candidates, 12)).toBe('edge_bottom');

    // Even in reversed order, results are identical.
    expect(pickClosestEdgeId({ x: 100, y: 103 }, [...candidates].reverse(), 12)).toBe('edge_top');
  });

  it('picks the closest wire near a crossing point and respects maxDistance threshold', () => {
    const candidates = [
      { id: 'diag_down', pathD: 'M0,0 L100,100' },
      { id: 'diag_up', pathD: 'M0,100 L100,0' },
    ];

    expect(pickClosestEdgeId({ x: 20, y: 22 }, candidates, 12)).toBe('diag_down');
    expect(pickClosestEdgeId({ x: 20, y: 78 }, candidates, 12)).toBe('diag_up');
    expect(pickClosestEdgeId({ x: 50, y: 0 }, candidates, 10)).toBeNull();
    expect(distancePointToSvgPath({ x: 50, y: 50 }, 'M0,0 L100,100')).toBeCloseTo(0, 4);
  });
});
