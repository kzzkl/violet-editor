import type { ProfilerFrame, ProfilerNode } from '@/protocol/types';

export interface FlattenedPassEntry {
  path: string;
  name: string;
  depth: number;
  timeMs: number;
  selfMs: number;
  occurrences: number;
}

export type ComparisonStatus = 'regression' | 'improvement' | 'unchanged' | 'added' | 'removed';

export interface PassComparisonRow {
  path: string;
  name: string;
  depth: number;
  timeAMs: number | null;
  timeBMs: number | null;
  selfAMs: number | null;
  selfBMs: number | null;
  deltaMs: number;
  /** Percentage change relative to Frame A, or `null` when Frame A had no / zero baseline. */
  deltaPct: number | null;
  status: ComparisonStatus;
}

export type ComparisonSortBy =
  | 'absDelta'
  | 'deltaDesc'
  | 'deltaAsc'
  | 'timeB'
  | 'timeA'
  | 'name';

export interface FrameComparisonSummary {
  frameAIndex: number;
  frameBIndex: number;
  frameATimeMs: number;
  frameBTimeMs: number;
  deltaMs: number;
  deltaPct: number | null;
  rows: PassComparisonRow[];
}

const UNCHANGED_EPSILON_MS = 0.005;

function cloneNode(node: ProfilerNode): ProfilerNode {
  return {
    name: node.name,
    timeMs: node.timeMs,
    children: node.children.map(cloneNode),
  };
}

/**
 * Produces an immutable deep clone of a `ProfilerFrame` for pinning as Frame A or Frame B.
 */
export function cloneProfilerFrame(frame: ProfilerFrame): ProfilerFrame {
  return {
    frameIndex: frame.frameIndex,
    frameTimeMs: frame.frameTimeMs,
    fps: frame.fps,
    root: cloneNode(frame.root),
  };
}

/**
 * Flattens a frame's hierarchical pass tree into a map keyed by full pass path.
 * Duplicate sibling paths under the same parent are aggregated by summing time and self time.
 */
export function flattenProfilerFrame(frame: ProfilerFrame): Map<string, FlattenedPassEntry> {
  const map = new Map<string, FlattenedPassEntry>();

  const visit = (node: ProfilerNode, depth: number, parentPath: string): void => {
    const path = parentPath.length > 0 ? `${parentPath} > ${node.name}` : node.name;
    const childrenSum = node.children.reduce((acc, child) => acc + Math.max(0, child.timeMs), 0);
    const timeMs = Math.max(0, node.timeMs);
    const selfMs = Math.max(0, timeMs - childrenSum);

    const existing = map.get(path);
    if (existing) {
      existing.timeMs += timeMs;
      existing.selfMs += selfMs;
      existing.occurrences += 1;
    } else {
      map.set(path, {
        path,
        name: node.name,
        depth,
        timeMs,
        selfMs,
        occurrences: 1,
      });
    }

    for (const child of node.children) {
      visit(child, depth + 1, path);
    }
  };

  visit(frame.root, 0, '');
  return map;
}

function classifyStatus(
  timeAMs: number | null,
  timeBMs: number | null,
  deltaMs: number,
): ComparisonStatus {
  if (timeAMs === null && timeBMs !== null) {
    return 'added';
  }
  if (timeAMs !== null && timeBMs === null) {
    return 'removed';
  }
  if (Math.abs(deltaMs) < UNCHANGED_EPSILON_MS) {
    return 'unchanged';
  }
  return deltaMs > 0 ? 'regression' : 'improvement';
}

export function sortComparisonRows(
  rows: readonly PassComparisonRow[],
  sortBy: ComparisonSortBy,
): PassComparisonRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'absDelta': {
        const diff = Math.abs(b.deltaMs) - Math.abs(a.deltaMs);
        if (Math.abs(diff) > 1e-6) return diff;
        if (Math.abs(b.deltaMs - a.deltaMs) > 1e-6) return b.deltaMs - a.deltaMs;
        return a.path.localeCompare(b.path);
      }
      case 'deltaDesc': {
        const diff = b.deltaMs - a.deltaMs;
        if (Math.abs(diff) > 1e-6) return diff;
        return a.path.localeCompare(b.path);
      }
      case 'deltaAsc': {
        const diff = a.deltaMs - b.deltaMs;
        if (Math.abs(diff) > 1e-6) return diff;
        return a.path.localeCompare(b.path);
      }
      case 'timeB': {
        const diff = (b.timeBMs ?? -1) - (a.timeBMs ?? -1);
        if (Math.abs(diff) > 1e-6) return diff;
        return a.path.localeCompare(b.path);
      }
      case 'timeA': {
        const diff = (b.timeAMs ?? -1) - (a.timeAMs ?? -1);
        if (Math.abs(diff) > 1e-6) return diff;
        return a.path.localeCompare(b.path);
      }
      case 'name':
        return a.path.localeCompare(b.path);
    }
  });
  return copy;
}

/**
 * Compares baseline Frame A against target/spike Frame B, producing per-pass delta metrics
 * including added and removed passes.
 */
export function compareProfilerFrames(
  frameA: ProfilerFrame,
  frameB: ProfilerFrame,
  sortBy: ComparisonSortBy = 'absDelta',
): FrameComparisonSummary {
  const mapA = flattenProfilerFrame(frameA);
  const mapB = flattenProfilerFrame(frameB);

  const allPaths = new Set<string>([...mapA.keys(), ...mapB.keys()]);
  const rows: PassComparisonRow[] = [];

  for (const path of allPaths) {
    const entryA = mapA.get(path);
    const entryB = mapB.get(path);
    const refEntry = entryB ?? entryA;
    if (!refEntry) continue;

    const timeAMs = entryA ? entryA.timeMs : null;
    const timeBMs = entryB ? entryB.timeMs : null;
    const selfAMs = entryA ? entryA.selfMs : null;
    const selfBMs = entryB ? entryB.selfMs : null;
    const deltaMs = (timeBMs ?? 0) - (timeAMs ?? 0);
    const deltaPct =
      timeAMs !== null && timeAMs > 0 ? (deltaMs / timeAMs) * 100 : null;
    const status = classifyStatus(timeAMs, timeBMs, deltaMs);

    rows.push({
      path,
      name: refEntry.name,
      depth: refEntry.depth,
      timeAMs,
      timeBMs,
      selfAMs,
      selfBMs,
      deltaMs,
      deltaPct,
      status,
    });
  }

  const frameDeltaMs = frameB.frameTimeMs - frameA.frameTimeMs;
  const frameDeltaPct =
    frameA.frameTimeMs > 0 ? (frameDeltaMs / frameA.frameTimeMs) * 100 : null;

  return {
    frameAIndex: frameA.frameIndex,
    frameBIndex: frameB.frameIndex,
    frameATimeMs: frameA.frameTimeMs,
    frameBTimeMs: frameB.frameTimeMs,
    deltaMs: frameDeltaMs,
    deltaPct: frameDeltaPct,
    rows: sortComparisonRows(rows, sortBy),
  };
}
