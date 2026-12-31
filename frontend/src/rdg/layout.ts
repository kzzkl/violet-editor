import type { RdgEdge, RdgGraphSnapshot, RdgPassNode } from '@/protocol/types';

export interface RdgLayoutOptions {
  nodeWidth: number;
  nodeHeight: number;
  columnGap: number;
  rowGap: number;
  paddingX: number;
  paddingY: number;
  barycenterSweeps: number;
}

export const DEFAULT_RDG_LAYOUT_OPTIONS: RdgLayoutOptions = {
  nodeWidth: 232,
  nodeHeight: 88,
  columnGap: 112,
  rowGap: 40,
  paddingX: 32,
  paddingY: 32,
  barycenterSweeps: 4,
};

export interface RdgLayoutNode {
  passId: string;
  layer: number;
  orderInLayer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RdgLayoutResult {
  nodes: Record<string, RdgLayoutNode>;
  layers: string[][];
  topologicalOrder: string[];
  layerCount: number;
  totalTimeMs: number;
  maxPassTimeMs: number;
  criticalPathPassIds: string[];
  criticalPathEdgeIds: string[];
  criticalPathTimeMs: number;
  hasCycles: boolean;
  brokenEdgeIds: string[];
}

function breakCycles(
  passes: readonly RdgPassNode[],
  validEdges: readonly RdgEdge[],
  originalIndex: ReadonlyMap<string, number>,
): { dagEdges: RdgEdge[]; brokenEdgeIds: string[] } {
  const outgoing = new Map<string, RdgEdge[]>();
  const inDegree = new Map<string, number>();

  for (const pass of passes) {
    outgoing.set(pass.id, []);
    inDegree.set(pass.id, 0);
  }

  const brokenEdgeIds: string[] = [];
  const candidateEdges: RdgEdge[] = [];

  for (const edge of validEdges) {
    if (edge.source === edge.target) {
      brokenEdgeIds.push(edge.id);
      continue;
    }
    candidateEdges.push(edge);
    outgoing.get(edge.source)?.push(edge);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  // Visit root passes (in-degree 0) first in snapshot order, then remaining passes
  // so cycle breaking is deterministic and prefers preserving forward flow.
  const startOrder = [...passes]
    .sort((a, b) => {
      const aRoot = (inDegree.get(a.id) ?? 0) === 0 ? 0 : 1;
      const bRoot = (inDegree.get(b.id) ?? 0) === 0 ? 0 : 1;
      if (aRoot !== bRoot) return aRoot - bRoot;
      return (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0);
    })
    .map((p) => p.id);

  // 0 = unvisited, 1 = on recursion stack, 2 = completed
  const state = new Map<string, 0 | 1 | 2>();
  for (const pass of passes) {
    state.set(pass.id, 0);
  }

  const brokenSet = new Set<string>(brokenEdgeIds);

  const dfs = (u: string): void => {
    state.set(u, 1);
    const edges = outgoing.get(u) ?? [];
    for (const edge of edges) {
      const vState = state.get(edge.target) ?? 0;
      if (vState === 1) {
        brokenSet.add(edge.id);
      } else if (vState === 0) {
        dfs(edge.target);
      }
    }
    state.set(u, 2);
  };

  for (const id of startOrder) {
    if (state.get(id) === 0) {
      dfs(id);
    }
  }

  const dagEdges: RdgEdge[] = [];
  const orderedBroken: string[] = [...brokenEdgeIds];
  for (const edge of candidateEdges) {
    if (brokenSet.has(edge.id)) {
      orderedBroken.push(edge.id);
    } else {
      dagEdges.push(edge);
    }
  }

  return { dagEdges, brokenEdgeIds: orderedBroken };
}

function kahnTopologicalSort(
  passes: readonly RdgPassNode[],
  dagEdges: readonly RdgEdge[],
  originalIndex: ReadonlyMap<string, number>,
): string[] {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, Set<string>>();

  for (const pass of passes) {
    inDegree.set(pass.id, 0);
    adjacency.set(pass.id, new Set<string>());
  }

  for (const edge of dagEdges) {
    const targets = adjacency.get(edge.source);
    if (targets && !targets.has(edge.target)) {
      targets.add(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  const ready: string[] = [];
  for (const pass of passes) {
    if ((inDegree.get(pass.id) ?? 0) === 0) {
      ready.push(pass.id);
    }
  }
  ready.sort((a, b) => (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0));

  const order: string[] = [];
  while (ready.length > 0) {
    const u = ready.shift();
    if (u === undefined) break;
    order.push(u);

    const neighbors = adjacency.get(u);
    if (!neighbors) continue;
    let added = false;
    for (const v of neighbors) {
      const nextDeg = (inDegree.get(v) ?? 1) - 1;
      inDegree.set(v, nextDeg);
      if (nextDeg === 0) {
        ready.push(v);
        added = true;
      }
    }
    if (added) {
      ready.sort((a, b) => (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0));
    }
  }

  // Defensive fallback if anything remained unvisited.
  if (order.length < passes.length) {
    const visited = new Set(order);
    for (const pass of passes) {
      if (!visited.has(pass.id)) {
        order.push(pass.id);
      }
    }
  }

  return order;
}

function buildNormalizedPosMap(layers: readonly string[][]): Map<string, number> {
  const map = new Map<string, number>();
  for (const layer of layers) {
    const count = Math.max(layer.length, 1);
    for (let i = 0; i < layer.length; i++) {
      map.set(layer[i], (i + 0.5) / count);
    }
  }
  return map;
}

export function computeRdgLayout(
  snapshot: RdgGraphSnapshot,
  options?: Partial<RdgLayoutOptions>,
): RdgLayoutResult {
  const opts: RdgLayoutOptions = { ...DEFAULT_RDG_LAYOUT_OPTIONS, ...options };
  const passes = snapshot.passes;

  if (passes.length === 0) {
    return {
      nodes: {},
      layers: [],
      topologicalOrder: [],
      layerCount: 0,
      totalTimeMs: 0,
      maxPassTimeMs: 0,
      criticalPathPassIds: [],
      criticalPathEdgeIds: [],
      criticalPathTimeMs: 0,
      hasCycles: false,
      brokenEdgeIds: [],
    };
  }

  const passMap = new Map<string, RdgPassNode>();
  const originalIndex = new Map<string, number>();
  let totalTimeMs = 0;
  let maxPassTimeMs = 0;

  passes.forEach((pass, idx) => {
    passMap.set(pass.id, pass);
    originalIndex.set(pass.id, idx);
    const safeTime = Math.max(0, pass.timeMs);
    totalTimeMs += safeTime;
    if (safeTime > maxPassTimeMs) {
      maxPassTimeMs = safeTime;
    }
  });

  const validEdges = snapshot.edges.filter(
    (edge) => passMap.has(edge.source) && passMap.has(edge.target),
  );

  // 1. Gracefully break any cycles so topological layout always terminates cleanly.
  const { dagEdges, brokenEdgeIds } = breakCycles(passes, validEdges, originalIndex);

  // 2. Build deduplicated DAG adjacency sets.
  const predecessors = new Map<string, Set<string>>();
  const successors = new Map<string, Set<string>>();
  for (const pass of passes) {
    predecessors.set(pass.id, new Set<string>());
    successors.set(pass.id, new Set<string>());
  }
  for (const edge of dagEdges) {
    successors.get(edge.source)?.add(edge.target);
    predecessors.get(edge.target)?.add(edge.source);
  }

  // 3. Initial Kahn topological order + longest-path layer assignment.
  const kahnOrder = kahnTopologicalSort(passes, dagEdges, originalIndex);
  const layerOf = new Map<string, number>();
  for (const id of kahnOrder) {
    layerOf.set(id, 0);
  }

  let maxLayer = 0;
  for (const u of kahnOrder) {
    const uLayer = layerOf.get(u) ?? 0;
    const succs = successors.get(u);
    if (!succs) continue;
    for (const v of succs) {
      const nextLayer = Math.max(layerOf.get(v) ?? 0, uLayer + 1);
      layerOf.set(v, nextLayer);
      if (nextLayer > maxLayer) {
        maxLayer = nextLayer;
      }
    }
  }

  const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const pass of passes) {
    const l = layerOf.get(pass.id) ?? 0;
    layers[l].push(pass.id);
  }

  const isIsolated = (id: string): boolean =>
    (predecessors.get(id)?.size ?? 0) === 0 && (successors.get(id)?.size ?? 0) === 0;

  // Keep isolated (disconnected) passes below connected passes in layer 0.
  if (layers.length > 0) {
    layers[0].sort((a, b) => {
      const aIso = isIsolated(a) ? 1 : 0;
      const bIso = isIsolated(b) ? 1 : 0;
      if (aIso !== bIso) return aIso - bIso;
      return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
    });
  }

  // 4. Barycenter crossing-reduction sweeps (forward & backward).
  const sweeps = Math.max(0, opts.barycenterSweeps);
  for (let sweep = 0; sweep < sweeps; sweep++) {
    // Forward sweep: order each layer by average normalized position of predecessors.
    for (let l = 1; l < layers.length; l++) {
      const posMap = buildNormalizedPosMap(layers);
      const weights = new Map<string, number>();
      for (const id of layers[l]) {
        const preds = predecessors.get(id);
        if (preds && preds.size > 0) {
          let sum = 0;
          for (const p of preds) {
            sum += posMap.get(p) ?? 0.5;
          }
          weights.set(id, sum / preds.size);
        } else {
          weights.set(id, posMap.get(id) ?? 0.5);
        }
      }
      layers[l].sort((a, b) => {
        const diff = (weights.get(a) ?? 0) - (weights.get(b) ?? 0);
        if (Math.abs(diff) > 1e-6) return diff;
        return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
      });
    }

    // Backward sweep: order each layer by average normalized position of successors.
    for (let l = layers.length - 2; l >= 0; l--) {
      const posMap = buildNormalizedPosMap(layers);
      const weights = new Map<string, number>();
      for (const id of layers[l]) {
        const succs = successors.get(id);
        if (succs && succs.size > 0) {
          let sum = 0;
          for (const s of succs) {
            sum += posMap.get(s) ?? 0.5;
          }
          weights.set(id, sum / succs.size);
        } else {
          weights.set(id, posMap.get(id) ?? 0.5);
        }
      }
      layers[l].sort((a, b) => {
        if (l === 0) {
          const aIso = isIsolated(a) ? 1 : 0;
          const bIso = isIsolated(b) ? 1 : 0;
          if (aIso !== bIso) return aIso - bIso;
        }
        const diff = (weights.get(a) ?? 0) - (weights.get(b) ?? 0);
        if (Math.abs(diff) > 1e-6) return diff;
        return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
      });
    }
  }

  // Because every DAG edge strictly increases layer (layer[v] >= layer[u] + 1),
  // flattening layers left-to-right is guaranteed to be a valid topological order
  // that visually matches the DAG layout.
  const topologicalOrder = layers.flat();

  // 5. Assign 2D coordinates with vertically centered columns.
  let maxLayerHeight = 0;
  for (const layer of layers) {
    const h = layer.length * opts.nodeHeight + Math.max(0, layer.length - 1) * opts.rowGap;
    if (h > maxLayerHeight) {
      maxLayerHeight = h;
    }
  }

  const nodes: Record<string, RdgLayoutNode> = {};
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    const layerHeight =
      layer.length * opts.nodeHeight + Math.max(0, layer.length - 1) * opts.rowGap;
    const startY = opts.paddingY + (maxLayerHeight - layerHeight) / 2;
    const x = Math.round(opts.paddingX + l * (opts.nodeWidth + opts.columnGap));

    for (let idx = 0; idx < layer.length; idx++) {
      const passId = layer[idx];
      const y = Math.round(startY + idx * (opts.nodeHeight + opts.rowGap));
      nodes[passId] = {
        passId,
        layer: l,
        orderInLayer: idx,
        x,
        y,
        width: opts.nodeWidth,
        height: opts.nodeHeight,
      };
    }
  }

  // 6. Critical path computation (longest GPU-time path in the DAG).
  const bestDist = new Map<string, number>();
  const bestPrev = new Map<string, string | null>();

  for (const id of topologicalOrder) {
    const passTime = Math.max(0, passMap.get(id)?.timeMs ?? 0);
    let maxPredDist = 0;
    let chosenPred: string | null = null;
    const preds = predecessors.get(id);
    if (preds) {
      for (const p of preds) {
        const d = bestDist.get(p) ?? 0;
        if (
          chosenPred === null ||
          d > maxPredDist + 1e-9 ||
          (Math.abs(d - maxPredDist) <= 1e-9 &&
            (originalIndex.get(p) ?? 0) < (originalIndex.get(chosenPred) ?? 0))
        ) {
          maxPredDist = d;
          chosenPred = p;
        }
      }
    }
    bestDist.set(id, maxPredDist + passTime);
    bestPrev.set(id, chosenPred);
  }

  let endNodeId: string | null = null;
  let criticalPathTimeMs = -1;
  for (const id of topologicalOrder) {
    const d = bestDist.get(id) ?? 0;
    if (
      endNodeId === null ||
      d > criticalPathTimeMs + 1e-9 ||
      (Math.abs(d - criticalPathTimeMs) <= 1e-9 &&
        (originalIndex.get(id) ?? 0) < (originalIndex.get(endNodeId) ?? 0))
    ) {
      criticalPathTimeMs = d;
      endNodeId = id;
    }
  }

  const criticalPathPassIds: string[] = [];
  let cursor = endNodeId;
  while (cursor !== null) {
    criticalPathPassIds.push(cursor);
    cursor = bestPrev.get(cursor) ?? null;
  }
  criticalPathPassIds.reverse();

  const criticalPathEdgeIds: string[] = [];
  for (let i = 0; i + 1 < criticalPathPassIds.length; i++) {
    const src = criticalPathPassIds[i];
    const dst = criticalPathPassIds[i + 1];
    for (const edge of dagEdges) {
      if (edge.source === src && edge.target === dst) {
        criticalPathEdgeIds.push(edge.id);
      }
    }
  }

  return {
    nodes,
    layers,
    topologicalOrder,
    layerCount: layers.length,
    totalTimeMs: Number(totalTimeMs.toFixed(4)),
    maxPassTimeMs: Number(maxPassTimeMs.toFixed(4)),
    criticalPathPassIds,
    criticalPathEdgeIds,
    criticalPathTimeMs: Number(Math.max(0, criticalPathTimeMs).toFixed(4)),
    hasCycles: brokenEdgeIds.length > 0,
    brokenEdgeIds,
  };
}
