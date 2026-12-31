import type { RdgEdge, RdgGraphSnapshot, RdgPassNode } from '@/protocol/types';
import type { RdgLayoutResult } from './layout';
import type { RdgLifetimeSummary, RdgResourceKind } from './lifetime';

export type RdgColorMode = 'queue' | 'heatmap';

export type RdgSelection =
  | { kind: 'none' }
  | { kind: 'pass'; passId: string }
  | { kind: 'edge'; edgeId: string }
  | { kind: 'resource'; resource: string };

export type RdgPassRole =
  | 'selected'
  | 'upstream'
  | 'downstream'
  | 'producer'
  | 'consumer'
  | 'dimmed'
  | 'normal';

export interface RdgHighlightState {
  active: boolean;
  highlightedPassIds: ReadonlySet<string>;
  upstreamPassIds: ReadonlySet<string>;
  downstreamPassIds: ReadonlySet<string>;
  producerPassIds: ReadonlySet<string>;
  consumerPassIds: ReadonlySet<string>;
  highlightedEdgeIds: ReadonlySet<string>;
  selectedPassId: string | null;
  selectedEdgeId: string | null;
  selectedResource: string | null;
  matchedResources: string[];
}

export interface RdgPassInspection {
  pass: RdgPassNode;
  layer: number;
  totalTimeMs: number;
  timeSharePct: number;
  isCriticalPath: boolean;
  directProducerIds: string[];
  directConsumerIds: string[];
  upstreamPassIds: string[];
  downstreamPassIds: string[];
}

export interface RdgResourceInspection {
  resource: string;
  kind: RdgResourceKind | 'unknown';
  producerPassIds: string[];
  consumerPassIds: string[];
  carryingEdgeIds: string[];
  firstPassIndex: number | null;
  lastPassIndex: number | null;
  spanLength: number;
  aliasingLane: number | null;
  isReadBeforeWrite: boolean;
}

export interface RdgQueueMeta {
  label: string;
  shortLabel: string;
  color: string;
  badgeBg: string;
}

export const RDG_QUEUE_META: Record<RdgPassNode['queue'], RdgQueueMeta> = {
  graphics: {
    label: 'Graphics',
    shortLabel: 'GFX',
    color: '#8b5cf6',
    badgeBg: 'rgba(139, 92, 246, 0.18)',
  },
  compute: {
    label: 'Compute',
    shortLabel: 'CMP',
    color: '#0ea5e9',
    badgeBg: 'rgba(14, 165, 233, 0.18)',
  },
  transfer: {
    label: 'Transfer',
    shortLabel: 'XFER',
    color: '#f59e0b',
    badgeBg: 'rgba(245, 158, 11, 0.18)',
  },
};

export interface RdgHeatmapStyle {
  color: string;
  badgeBg: string;
  sharePct: number;
  intensity: number;
}

interface RgbStop {
  t: number;
  r: number;
  g: number;
  b: number;
}

const HEATMAP_STOPS: readonly RgbStop[] = [
  { t: 0.0, r: 59, g: 130, b: 246 }, // cool blue (#3b82f6)
  { t: 0.3, r: 139, g: 92, b: 246 }, // violet (#8b5cf6)
  { t: 0.6, r: 245, g: 158, b: 11 }, // amber (#f59e0b)
  { t: 0.82, r: 249, g: 115, b: 22 }, // orange (#f97316)
  { t: 1.0, r: 239, g: 68, b: 68 }, // crimson (#ef4444)
];

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function toHexByte(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16)
    .padStart(2, '0');
}

export function getHeatmapStyle(
  timeMs: number,
  totalTimeMs: number,
  maxPassTimeMs: number,
): RdgHeatmapStyle {
  const safeTime = Math.max(0, timeMs);
  const share = totalTimeMs > 0 ? safeTime / totalTimeMs : 0;
  const sharePct = share * 100;

  let intensity = 0;
  if (safeTime > 0 && maxPassTimeMs > 0) {
    const relativeToPeak = safeTime / maxPassTimeMs;
    const shareFactor = Math.min(1, share / 0.25);
    intensity = clamp01(0.6 * relativeToPeak + 0.4 * shareFactor);
  }

  let lower = HEATMAP_STOPS[0];
  let upper = HEATMAP_STOPS[HEATMAP_STOPS.length - 1];
  for (let i = 0; i + 1 < HEATMAP_STOPS.length; i++) {
    if (intensity >= HEATMAP_STOPS[i].t && intensity <= HEATMAP_STOPS[i + 1].t) {
      lower = HEATMAP_STOPS[i];
      upper = HEATMAP_STOPS[i + 1];
      break;
    }
  }

  const span = Math.max(upper.t - lower.t, 1e-6);
  const localT = clamp01((intensity - lower.t) / span);
  const r = Math.round(lower.r + (upper.r - lower.r) * localT);
  const g = Math.round(lower.g + (upper.g - lower.g) * localT);
  const b = Math.round(lower.b + (upper.b - lower.b) * localT);

  return {
    color: `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`,
    badgeBg: `rgba(${r}, ${g}, ${b}, 0.18)`,
    sharePct,
    intensity,
  };
}

function splitResourceLabelTokens(label: string): string[] {
  return label
    .split(/[+,/]/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/**
 * Checks whether an RDG edge carries the specified resource name,
 * handling both exact names and composite edge labels like `"Depth + Vis"`.
 */
export function edgeCarriesResource(
  edge: RdgEdge,
  resource: string,
  passMap: ReadonlyMap<string, RdgPassNode>,
): boolean {
  if (edge.resource === resource) {
    return true;
  }

  const tokens = splitResourceLabelTokens(edge.resource);
  if (tokens.includes(resource)) {
    return true;
  }

  // Handle abbreviated composite labels (e.g. "Depth + Vis" matching "VisibilityTex")
  // only when the edge connects a writer and reader of that resource.
  if (tokens.length > 1) {
    const src = passMap.get(edge.source);
    const dst = passMap.get(edge.target);
    if (src && dst && src.writes.includes(resource) && dst.reads.includes(resource)) {
      const lowerRes = resource.toLowerCase();
      return tokens.some((tok) => lowerRes.startsWith(tok.toLowerCase()));
    }
  }

  return false;
}

/**
 * Resolves the concrete resource name(s) represented by a given edge.
 */
export function resolveEdgeResources(
  edge: RdgEdge,
  snapshot: RdgGraphSnapshot,
): string[] {
  const passMap = new Map<string, RdgPassNode>();
  const allKnown = new Set<string>();
  for (const pass of snapshot.passes) {
    passMap.set(pass.id, pass);
    for (const r of pass.reads) allKnown.add(r);
    for (const w of pass.writes) allKnown.add(w);
  }

  if (allKnown.has(edge.resource)) {
    return [edge.resource];
  }

  const matched = new Set<string>();
  const tokens = splitResourceLabelTokens(edge.resource);
  for (const token of tokens) {
    if (allKnown.has(token)) {
      matched.add(token);
    }
  }

  const src = passMap.get(edge.source);
  const dst = passMap.get(edge.target);
  if (src && dst && tokens.length > 1) {
    for (const res of src.writes) {
      if (dst.reads.includes(res)) {
        const lowerRes = res.toLowerCase();
        if (tokens.some((tok) => lowerRes.startsWith(tok.toLowerCase()))) {
          matched.add(res);
        }
      }
    }
  }

  if (matched.size > 0) {
    return Array.from(matched);
  }
  return edge.resource.trim().length > 0 ? [edge.resource] : [];
}

function emptyHighlight(): RdgHighlightState {
  return {
    active: false,
    highlightedPassIds: new Set<string>(),
    upstreamPassIds: new Set<string>(),
    downstreamPassIds: new Set<string>(),
    producerPassIds: new Set<string>(),
    consumerPassIds: new Set<string>(),
    highlightedEdgeIds: new Set<string>(),
    selectedPassId: null,
    selectedEdgeId: null,
    selectedResource: null,
    matchedResources: [],
  };
}

export function computeRdgHighlight(
  snapshot: RdgGraphSnapshot,
  selection: RdgSelection,
): RdgHighlightState {
  if (selection.kind === 'none') {
    return emptyHighlight();
  }

  const passMap = new Map<string, RdgPassNode>();
  for (const pass of snapshot.passes) {
    passMap.set(pass.id, pass);
  }

  if (selection.kind === 'pass') {
    if (!passMap.has(selection.passId)) {
      return emptyHighlight();
    }

    const incoming = new Map<string, RdgEdge[]>();
    const outgoing = new Map<string, RdgEdge[]>();
    for (const pass of snapshot.passes) {
      incoming.set(pass.id, []);
      outgoing.set(pass.id, []);
    }
    for (const edge of snapshot.edges) {
      if (passMap.has(edge.source) && passMap.has(edge.target)) {
        outgoing.get(edge.source)?.push(edge);
        incoming.get(edge.target)?.push(edge);
      }
    }

    const upstreamPassIds = new Set<string>();
    const downstreamPassIds = new Set<string>();
    const highlightedEdgeIds = new Set<string>();

    // Backward BFS for all upstream producer passes & edges.
    const upQueue: string[] = [selection.passId];
    const upVisited = new Set<string>([selection.passId]);
    while (upQueue.length > 0) {
      const curr = upQueue.shift();
      if (curr === undefined) break;
      for (const edge of incoming.get(curr) ?? []) {
        highlightedEdgeIds.add(edge.id);
        if (!upVisited.has(edge.source)) {
          upVisited.add(edge.source);
          upstreamPassIds.add(edge.source);
          upQueue.push(edge.source);
        }
      }
    }

    // Forward BFS for all downstream consumer passes & edges.
    const downQueue: string[] = [selection.passId];
    const downVisited = new Set<string>([selection.passId]);
    while (downQueue.length > 0) {
      const curr = downQueue.shift();
      if (curr === undefined) break;
      for (const edge of outgoing.get(curr) ?? []) {
        highlightedEdgeIds.add(edge.id);
        if (!downVisited.has(edge.target)) {
          downVisited.add(edge.target);
          downstreamPassIds.add(edge.target);
          downQueue.push(edge.target);
        }
      }
    }

    const highlightedPassIds = new Set<string>([
      selection.passId,
      ...upstreamPassIds,
      ...downstreamPassIds,
    ]);

    return {
      active: true,
      highlightedPassIds,
      upstreamPassIds,
      downstreamPassIds,
      producerPassIds: new Set<string>(),
      consumerPassIds: new Set<string>(),
      highlightedEdgeIds,
      selectedPassId: selection.passId,
      selectedEdgeId: null,
      selectedResource: null,
      matchedResources: [],
    };
  }

  // Edge or Resource selection: highlight all passes writing/reading the resource(s) and all carrying edges.
  let targetResources: string[] = [];
  let selectedEdge: RdgEdge | null = null;

  if (selection.kind === 'edge') {
    selectedEdge = snapshot.edges.find((e) => e.id === selection.edgeId) ?? null;
    if (!selectedEdge) {
      return emptyHighlight();
    }
    targetResources = resolveEdgeResources(selectedEdge, snapshot);
  } else {
    if (selection.resource.trim().length === 0) {
      return emptyHighlight();
    }
    targetResources = [selection.resource];
  }

  const producerPassIds = new Set<string>();
  const consumerPassIds = new Set<string>();
  const highlightedEdgeIds = new Set<string>();

  for (const res of targetResources) {
    for (const pass of snapshot.passes) {
      if (pass.writes.includes(res)) {
        producerPassIds.add(pass.id);
      }
      if (pass.reads.includes(res)) {
        consumerPassIds.add(pass.id);
      }
    }
    for (const edge of snapshot.edges) {
      if (edgeCarriesResource(edge, res, passMap)) {
        highlightedEdgeIds.add(edge.id);
      }
    }
  }

  if (selectedEdge) {
    highlightedEdgeIds.add(selectedEdge.id);
    if (passMap.has(selectedEdge.source)) {
      producerPassIds.add(selectedEdge.source);
    }
    if (passMap.has(selectedEdge.target)) {
      consumerPassIds.add(selectedEdge.target);
    }
  }

  const highlightedPassIds = new Set<string>([...producerPassIds, ...consumerPassIds]);

  return {
    active: true,
    highlightedPassIds,
    upstreamPassIds: new Set<string>(),
    downstreamPassIds: new Set<string>(),
    producerPassIds,
    consumerPassIds,
    highlightedEdgeIds,
    selectedPassId: null,
    selectedEdgeId: selectedEdge?.id ?? null,
    selectedResource: targetResources[0] ?? null,
    matchedResources: targetResources,
  };
}

export function getPassRole(passId: string, highlight: RdgHighlightState): RdgPassRole {
  if (!highlight.active) {
    return 'normal';
  }
  if (highlight.selectedPassId === passId) {
    return 'selected';
  }
  if (highlight.producerPassIds.has(passId)) {
    return 'producer';
  }
  if (highlight.consumerPassIds.has(passId)) {
    return 'consumer';
  }
  if (highlight.upstreamPassIds.has(passId)) {
    return 'upstream';
  }
  if (highlight.downstreamPassIds.has(passId)) {
    return 'downstream';
  }
  return 'dimmed';
}

export function inspectRdgPass(
  snapshot: RdgGraphSnapshot,
  layout: RdgLayoutResult,
  passId: string,
): RdgPassInspection | null {
  const pass = snapshot.passes.find((p) => p.id === passId);
  if (!pass) {
    return null;
  }

  const highlight = computeRdgHighlight(snapshot, { kind: 'pass', passId });
  const passSet = new Set(snapshot.passes.map((p) => p.id));

  const directProducerIds = Array.from(
    new Set(
      snapshot.edges
        .filter((e) => e.target === passId && passSet.has(e.source))
        .map((e) => e.source),
    ),
  );

  const directConsumerIds = Array.from(
    new Set(
      snapshot.edges
        .filter((e) => e.source === passId && passSet.has(e.target))
        .map((e) => e.target),
    ),
  );

  const timeSharePct =
    layout.totalTimeMs > 0 ? (Math.max(0, pass.timeMs) / layout.totalTimeMs) * 100 : 0;

  return {
    pass,
    layer: layout.nodes[passId]?.layer ?? 0,
    totalTimeMs: layout.totalTimeMs,
    timeSharePct,
    isCriticalPath: layout.criticalPathPassIds.includes(passId),
    directProducerIds,
    directConsumerIds,
    upstreamPassIds: Array.from(highlight.upstreamPassIds),
    downstreamPassIds: Array.from(highlight.downstreamPassIds),
  };
}

export function inspectRdgResource(
  snapshot: RdgGraphSnapshot,
  lifetimes: RdgLifetimeSummary,
  resource: string,
): RdgResourceInspection | null {
  if (resource.trim().length === 0) {
    return null;
  }

  const passMap = new Map<string, RdgPassNode>();
  for (const pass of snapshot.passes) {
    passMap.set(pass.id, pass);
  }

  const lifetime = lifetimes.byName[resource];
  const carryingEdgeIds = snapshot.edges
    .filter((edge) => edgeCarriesResource(edge, resource, passMap))
    .map((edge) => edge.id);

  const producerPassIds = lifetime
    ? lifetime.producerPassIds
    : snapshot.passes.filter((p) => p.writes.includes(resource)).map((p) => p.id);
  const consumerPassIds = lifetime
    ? lifetime.consumerPassIds
    : snapshot.passes.filter((p) => p.reads.includes(resource)).map((p) => p.id);

  if (
    !lifetime &&
    producerPassIds.length === 0 &&
    consumerPassIds.length === 0 &&
    carryingEdgeIds.length === 0
  ) {
    return null;
  }

  return {
    resource,
    kind: lifetime?.kind ?? 'unknown',
    producerPassIds,
    consumerPassIds,
    carryingEdgeIds,
    firstPassIndex: lifetime?.firstPassIndex ?? null,
    lastPassIndex: lifetime?.lastPassIndex ?? null,
    spanLength: lifetime?.spanLength ?? 0,
    aliasingLane: lifetime?.aliasingLane ?? null,
    isReadBeforeWrite: lifetime?.isReadBeforeWrite ?? false,
  };
}
