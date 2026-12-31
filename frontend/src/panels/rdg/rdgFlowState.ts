import {
  applyEdgeChanges,
  applyNodeChanges,
  MarkerType,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import type { RdgGraphSnapshot, RdgPassNode } from '@/protocol/types';
import {
  type RdgColorMode,
  type RdgHighlightState,
  RDG_QUEUE_META,
  getHeatmapStyle,
} from '@/rdg/analysis';
import type { RdgLayoutResult } from '@/rdg/layout';

export interface RdgFlowNodeData extends Record<string, unknown> {
  pass: RdgPassNode;
  layer: number;
}

export type RdgFlowNodeType = Node<RdgFlowNodeData, 'rdgPass'>;

/**
 * Reconciles ReactFlow nodes with a new snapshot/layout while preserving `@xyflow/react` v12
 * `measured` dimensions on existing node IDs to prevent 1-frame invisibility flicker (P-008).
 */
export function syncRdgFlowNodes(
  snapshot: RdgGraphSnapshot,
  layout: RdgLayoutResult,
  prevNodes: readonly RdgFlowNodeType[],
  resetPositions: boolean,
): RdgFlowNodeType[] {
  const prevById = new Map<string, RdgFlowNodeType>();
  for (const node of prevNodes) {
    prevById.set(node.id, node);
  }

  return snapshot.passes.map((pass) => {
    const layoutNode = layout.nodes[pass.id];
    const targetPosition = layoutNode
      ? { x: layoutNode.x, y: layoutNode.y }
      : { x: 32, y: 32 };
    const layer = layoutNode?.layer ?? 0;
    const prev = prevById.get(pass.id);

    if (prev) {
      // WHY: Spread `...prev` so `@xyflow/react` v12 keeps `node.measured` intact
      // across snapshot refreshes and re-layout actions, avoiding P-008 flicker.
      return {
        ...prev,
        type: 'rdgPass',
        position: resetPositions ? targetPosition : prev.position,
        data: {
          pass,
          layer,
        },
      };
    }

    return {
      id: pass.id,
      type: 'rdgPass',
      position: targetPosition,
      data: {
        pass,
        layer,
      },
    };
  });
}

/**
 * Resets node positions to the computed layered topological DAG coordinates while preserving
 * `node.measured` and selection metadata (P-008).
 */
export function applyRdgAutoLayoutPositions(
  prevNodes: readonly RdgFlowNodeType[],
  layout: RdgLayoutResult,
): RdgFlowNodeType[] {
  return prevNodes.map((node) => {
    const layoutNode = layout.nodes[node.id];
    if (!layoutNode) return node;
    // WHY: Spread `...node` so `@xyflow/react` v12 preserves `node.measured` (P-008).
    return {
      ...node,
      position: { x: layoutNode.x, y: layoutNode.y },
      data: {
        ...node.data,
        layer: layoutNode.layer,
      },
    };
  });
}

export function applyRdgNodeChanges(
  changes: NodeChange<RdgFlowNodeType>[],
  nodes: RdgFlowNodeType[],
): RdgFlowNodeType[] {
  // WHY: Route all `NodeChange` events (especially `dimensions`, `position`, `select`) through
  // `applyNodeChanges` so `@xyflow/react` v12 maintains `node.measured` without flicker (P-008).
  return applyNodeChanges(changes, nodes);
}

export function applyRdgEdgeChanges(changes: EdgeChange[], edges: Edge[]): Edge[] {
  return applyEdgeChanges(changes, edges);
}

export function buildRdgFlowEdges(
  snapshot: RdgGraphSnapshot,
  layout: RdgLayoutResult,
  highlight: RdgHighlightState,
  colorMode: RdgColorMode,
): Edge[] {
  const passMap = new Map<string, RdgPassNode>();
  for (const pass of snapshot.passes) {
    passMap.set(pass.id, pass);
  }

  const criticalEdgeSet = new Set(layout.criticalPathEdgeIds);
  const brokenEdgeSet = new Set(layout.brokenEdgeIds);

  return snapshot.edges
    .filter((edge) => passMap.has(edge.source) && passMap.has(edge.target))
    .map((edge) => {
      const isBrokenCycle = brokenEdgeSet.has(edge.id);
      const isCritical = criticalEdgeSet.has(edge.id);
      const isDirectlySelected = highlight.selectedEdgeId === edge.id;
      const isHighlighted = highlight.active && highlight.highlightedEdgeIds.has(edge.id);
      const isDimmed = highlight.active && !isHighlighted;

      let stroke = '#6d28d9';
      let strokeWidth = 1.6;
      let animated = false;

      if (isBrokenCycle) {
        stroke = '#f43f5e';
        strokeWidth = 1.8;
      } else if (colorMode === 'heatmap') {
        const srcPass = passMap.get(edge.source);
        const dstPass = passMap.get(edge.target);
        const refTime = Math.max(srcPass?.timeMs ?? 0, dstPass?.timeMs ?? 0);
        stroke = getHeatmapStyle(refTime, layout.totalTimeMs, layout.maxPassTimeMs).color;
        if (isCritical) {
          strokeWidth = 2.2;
          animated = true;
        }
      } else if (isCritical) {
        stroke = '#a78bfa';
        strokeWidth = 2.1;
        animated = true;
      } else {
        const srcPass = passMap.get(edge.source);
        if (srcPass) {
          stroke = RDG_QUEUE_META[srcPass.queue].color;
        }
      }

      if (highlight.active) {
        if (isDirectlySelected) {
          stroke = '#f4f4f5';
          strokeWidth = 3;
          animated = true;
        } else if (isHighlighted) {
          if (highlight.selectedPassId !== null) {
            const isUpstreamEdge =
              highlight.upstreamPassIds.has(edge.source) &&
              (highlight.upstreamPassIds.has(edge.target) ||
                edge.target === highlight.selectedPassId);
            stroke = isUpstreamEdge ? '#38bdf8' : '#34d399';
          } else {
            stroke = '#a78bfa';
          }
          strokeWidth = 2.6;
          animated = true;
        } else {
          stroke = '#3f3f46';
          strokeWidth = 1.2;
          animated = false;
        }
      }

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.resource,
        selectable: true,
        focusable: true,
        selected: isDirectlySelected,
        animated,
        zIndex: isHighlighted ? 10 : isCritical ? 4 : 1,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: stroke,
        },
        style: {
          stroke,
          strokeWidth,
          opacity: isDimmed ? 0.16 : 0.95,
          strokeDasharray: isBrokenCycle ? '5 4' : undefined,
        },
        labelStyle: {
          fill: isDimmed ? '#52525b' : isHighlighted ? '#f4f4f5' : '#cbd5e1',
          fontSize: 10,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontWeight: isHighlighted ? 600 : 400,
        },
        labelBgStyle: {
          fill: isDimmed ? '#141418' : isHighlighted ? '#231d36' : '#16161d',
          fillOpacity: isDimmed ? 0.45 : 0.92,
        },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 3,
      };
    });
}
