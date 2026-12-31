import type { ProfilerFrame, ProfilerNode } from '@/protocol/types';

export interface FlamegraphBlock {
  /** Deterministic structural ID (e.g. "0/1/2") */
  id: string;
  /** Human-readable hierarchy path (e.g. "GPU Frame > Lighting & GI > GTAO") */
  path: string;
  name: string;
  depth: number;
  startMs: number;
  /** Rendered width in ms (clamped/scaled to parent bounds if children exceed parent) */
  durationMs: number;
  /** Original raw `node.timeMs` reported by the profiler */
  rawTimeMs: number;
  /** Exclusive time spent in this pass excluding direct children */
  selfMs: number;
  /** Percentage of total frame duration */
  framePct: number;
  /** Percentage of parent duration (100 for root) */
  parentPct: number;
  color: string;
  borderColor: string;
  hasChildren: boolean;
}

export interface FlamegraphLayout {
  totalMs: number;
  maxDepth: number;
  blocks: FlamegraphBlock[];
}

export interface FlamegraphViewport {
  /** Normalized left bound in [0, 1] of totalMs */
  viewStart: number;
  /** Normalized right bound in [0, 1] of totalMs */
  viewEnd: number;
}

export interface FlamegraphRenderMetrics {
  width: number;
  height: number;
  paddingLeft: number;
  paddingRight: number;
  paddingTop: number;
  rowHeight: number;
  rowGap: number;
}

export interface FlamegraphBlockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_FLAMEGRAPH_VIEWPORT: FlamegraphViewport = {
  viewStart: 0,
  viewEnd: 1,
};

export const DEFAULT_FLAMEGRAPH_METRICS: FlamegraphRenderMetrics = {
  width: 600,
  height: 220,
  paddingLeft: 8,
  paddingRight: 8,
  paddingTop: 24,
  rowHeight: 22,
  rowGap: 3,
};

export const MIN_FLAMEGRAPH_VIEW_SPAN = 0.002; // 500x max horizontal zoom

interface PassColorPair {
  fill: string;
  border: string;
}

const SEMANTIC_PASS_COLORS: Array<{ pattern: RegExp; pair: PassColorPair }> = [
  { pattern: /^gpu frame$|^frame$/i, pair: { fill: '#3b3556', border: '#6d5ea8' } },
  { pattern: /cull|geometry|visibility|hzb|gbuffer|depth|prepass/i, pair: { fill: '#1d4f73', border: '#38bdf8' } },
  { pattern: /shadow|vsm/i, pair: { fill: '#7c4a15', border: '#f59e0b' } },
  { pattern: /light|gi|shading|gtao|ssgi|path tracing|tlas|ray/i, pair: { fill: '#52348f', border: '#a78bfa' } },
  { pattern: /taa|post|bloom|tone|agx|adaptation|fxaa/i, pair: { fill: '#185e54', border: '#34d399' } },
  { pattern: /composite|cef|ui|present|swapchain|editor/i, pair: { fill: '#7a284c', border: '#fb7185' } },
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getPassColor(name: string): PassColorPair {
  for (const entry of SEMANTIC_PASS_COLORS) {
    if (entry.pattern.test(name)) {
      return entry.pair;
    }
  }
  const hue = hashString(name) % 360;
  return {
    fill: `hsl(${hue}, 42%, 32%)`,
    border: `hsl(${hue}, 68%, 62%)`,
  };
}

function sumPositiveChildren(node: ProfilerNode): number {
  let sum = 0;
  for (const child of node.children) {
    if (child.timeMs > 0) {
      sum += child.timeMs;
    }
  }
  return sum;
}

/**
 * Builds deterministic, flat flamegraph blocks from a hierarchical `ProfilerFrame`.
 * Zero-duration leaf/branch passes are excluded from the visual timeline because they have
 * zero width; children whose summed duration exceeds their parent are proportionally scaled
 * so they remain strictly inside the parent's horizontal interval.
 */
export function buildFlamegraphBlocks(frame: ProfilerFrame): FlamegraphLayout {
  const rootChildrenSum = sumPositiveChildren(frame.root);
  const rawRootMs = Math.max(0, frame.root.timeMs);
  const totalMs = Math.max(rawRootMs, rootChildrenSum, 0);

  if (totalMs <= 0) {
    return {
      totalMs: 0,
      maxDepth: 0,
      blocks: [],
    };
  }

  const blocks: FlamegraphBlock[] = [];
  let maxDepth = 0;

  const visit = (
    node: ProfilerNode,
    depth: number,
    id: string,
    parentPath: string,
    startMs: number,
    allocatedWidthMs: number,
    parentRawMs: number,
  ): void => {
    const rawTimeMs = Math.max(0, node.timeMs);
    if (allocatedWidthMs <= 0) {
      return;
    }

    if (depth > maxDepth) {
      maxDepth = depth;
    }

    const childrenSum = sumPositiveChildren(node);
    const selfMs = Math.max(0, rawTimeMs - childrenSum);
    const path = parentPath.length > 0 ? `${parentPath} > ${node.name}` : node.name;
    const colors = getPassColor(node.name);
    const positiveChildren = node.children.filter((c) => c.timeMs > 0);

    blocks.push({
      id,
      path,
      name: node.name,
      depth,
      startMs,
      durationMs: allocatedWidthMs,
      rawTimeMs,
      selfMs,
      framePct: (rawTimeMs / totalMs) * 100,
      parentPct: parentRawMs > 0 ? Math.min(100, (rawTimeMs / parentRawMs) * 100) : 100,
      color: colors.fill,
      borderColor: colors.border,
      hasChildren: positiveChildren.length > 0,
    });

    if (positiveChildren.length === 0) {
      return;
    }

    const scale = childrenSum > allocatedWidthMs ? allocatedWidthMs / childrenSum : 1;
    let cursorMs = startMs;

    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (child.timeMs <= 0) {
        continue;
      }
      const childWidth = child.timeMs * scale;
      visit(
        child,
        depth + 1,
        `${id}/${i}`,
        path,
        cursorMs,
        childWidth,
        Math.max(rawTimeMs, childrenSum),
      );
      cursorMs += childWidth;
    }
  };

  visit(frame.root, 0, '0', '', 0, totalMs, totalMs);

  return {
    totalMs,
    maxDepth,
    blocks,
  };
}

export function clampFlamegraphViewport(viewport: FlamegraphViewport): FlamegraphViewport {
  const rawSpan = viewport.viewEnd - viewport.viewStart;
  const span = Math.min(1, Math.max(MIN_FLAMEGRAPH_VIEW_SPAN, Number.isFinite(rawSpan) ? rawSpan : 1));
  let start = Number.isFinite(viewport.viewStart) ? viewport.viewStart : 0;
  let end = start + span;

  if (start < 0) {
    start = 0;
    end = span;
  }
  if (end > 1) {
    end = 1;
    start = Math.max(0, 1 - span);
  }

  return { viewStart: start, viewEnd: end };
}

/**
 * Zooms the normalized horizontal viewport around `anchorRatio` (`[0, 1]` across plot width).
 * `zoomFactor < 1` zooms in; `zoomFactor > 1` zooms out.
 */
export function zoomFlamegraphViewport(
  viewport: FlamegraphViewport,
  anchorRatio: number,
  zoomFactor: number,
): FlamegraphViewport {
  const clamped = clampFlamegraphViewport(viewport);
  const ratio = Math.min(1, Math.max(0, anchorRatio));
  const currentSpan = clamped.viewEnd - clamped.viewStart;
  const nextSpan = Math.min(1, Math.max(MIN_FLAMEGRAPH_VIEW_SPAN, currentSpan * zoomFactor));
  const anchorNormalized = clamped.viewStart + ratio * currentSpan;
  const nextStart = anchorNormalized - ratio * nextSpan;
  return clampFlamegraphViewport({
    viewStart: nextStart,
    viewEnd: nextStart + nextSpan,
  });
}

/**
 * Pans the normalized horizontal viewport by `deltaPixels` (dragging right moves window left).
 */
export function panFlamegraphViewport(
  viewport: FlamegraphViewport,
  deltaPixels: number,
  plotWidth: number,
): FlamegraphViewport {
  if (plotWidth <= 0) {
    return clampFlamegraphViewport(viewport);
  }
  const clamped = clampFlamegraphViewport(viewport);
  const span = clamped.viewEnd - clamped.viewStart;
  const deltaNormalized = -(deltaPixels / plotWidth) * span;
  return clampFlamegraphViewport({
    viewStart: clamped.viewStart + deltaNormalized,
    viewEnd: clamped.viewEnd + deltaNormalized,
  });
}

/**
 * Focuses the viewport tightly onto a selected block with a subtle 2% breathing margin.
 */
export function focusBlockViewport(
  block: FlamegraphBlock,
  totalMs: number,
): FlamegraphViewport {
  if (totalMs <= 0 || block.durationMs <= 0) {
    return DEFAULT_FLAMEGRAPH_VIEWPORT;
  }
  const start = block.startMs / totalMs;
  const end = (block.startMs + block.durationMs) / totalMs;
  const margin = (end - start) * 0.02;
  return clampFlamegraphViewport({
    viewStart: start - margin,
    viewEnd: end + margin,
  });
}

export function getFlamegraphZoomFactor(viewport: FlamegraphViewport): number {
  const clamped = clampFlamegraphViewport(viewport);
  return 1 / Math.max(MIN_FLAMEGRAPH_VIEW_SPAN, clamped.viewEnd - clamped.viewStart);
}

/**
 * Computes pixel rectangle of a block within the flamegraph plot area, or `null` if culled.
 */
export function getFlamegraphBlockRect(
  block: FlamegraphBlock,
  totalMs: number,
  viewport: FlamegraphViewport,
  metrics: FlamegraphRenderMetrics,
): FlamegraphBlockRect | null {
  if (totalMs <= 0) {
    return null;
  }

  const plotWidth = metrics.width - metrics.paddingLeft - metrics.paddingRight;
  if (plotWidth <= 0) {
    return null;
  }

  const clamped = clampFlamegraphViewport(viewport);
  const viewSpan = clamped.viewEnd - clamped.viewStart;
  const normStart = block.startMs / totalMs;
  const normEnd = (block.startMs + block.durationMs) / totalMs;

  if (normEnd <= clamped.viewStart || normStart >= clamped.viewEnd) {
    return null;
  }

  const visStart = Math.max(normStart, clamped.viewStart);
  const visEnd = Math.min(normEnd, clamped.viewEnd);

  const x = metrics.paddingLeft + ((visStart - clamped.viewStart) / viewSpan) * plotWidth;
  const width = Math.max(1, ((visEnd - visStart) / viewSpan) * plotWidth);
  const y = metrics.paddingTop + block.depth * (metrics.rowHeight + metrics.rowGap);

  if (y + metrics.rowHeight < 0 || y > metrics.height) {
    return null;
  }

  return {
    x,
    y,
    width,
    height: metrics.rowHeight,
  };
}

/**
 * Deterministic point hit-test against a computed flamegraph layout under the active zoom/pan.
 */
export function hitTestFlamegraph(
  layout: FlamegraphLayout,
  viewport: FlamegraphViewport,
  x: number,
  y: number,
  metrics: FlamegraphRenderMetrics,
): FlamegraphBlock | null {
  if (layout.totalMs <= 0 || layout.blocks.length === 0) {
    return null;
  }
  if (
    x < metrics.paddingLeft ||
    x > metrics.width - metrics.paddingRight ||
    y < metrics.paddingTop
  ) {
    return null;
  }

  const rowStride = metrics.rowHeight + metrics.rowGap;
  const relativeY = y - metrics.paddingTop;
  const targetDepth = Math.floor(relativeY / rowStride);
  const offsetWithinRow = relativeY - targetDepth * rowStride;
  if (targetDepth < 0 || targetDepth > layout.maxDepth || offsetWithinRow > metrics.rowHeight) {
    return null;
  }

  for (const block of layout.blocks) {
    if (block.depth !== targetDepth) {
      continue;
    }
    const rect = getFlamegraphBlockRect(block, layout.totalMs, viewport, metrics);
    if (!rect) {
      continue;
    }
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return block;
    }
  }

  return null;
}
