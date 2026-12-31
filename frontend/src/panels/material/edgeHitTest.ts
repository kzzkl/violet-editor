export interface Point2D {
  x: number;
  y: number;
}

export interface CubicBezier2D {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  p3: Point2D;
}

export interface EdgePathCandidate {
  id: string;
  pathD: string;
}

const NUMBER_RE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

function extractNumbers(text: string): number[] {
  const matches = text.match(NUMBER_RE);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

/**
 * Parses an SVG `d` path string produced by `@xyflow/react` (`M x0,y0 C c1x,c1y c2x,c2y x1,y1`
 * or `M x0,y0 L x1,y1 ...`) into a polyline approximation in flow coordinates.
 */
export function sampleSvgEdgePath(pathD: string, bezierSamples = 24): Point2D[] {
  const trimmed = pathD.trim();
  if (!trimmed) return [];

  // Fast path for ReactFlow's default single cubic Bezier: "M x0,y0 C x1,y1 x2,y2 x3,y3"
  const cIdx = trimmed.indexOf('C');
  if (trimmed.startsWith('M') && cIdx !== -1 && !trimmed.includes('L') && !trimmed.includes('Q')) {
    const nums = extractNumbers(trimmed);
    if (nums.length >= 8) {
      const bezier: CubicBezier2D = {
        p0: { x: nums[0], y: nums[1] },
        p1: { x: nums[2], y: nums[3] },
        p2: { x: nums[4], y: nums[5] },
        p3: { x: nums[6], y: nums[7] },
      };
      return sampleCubicBezier(bezier, bezierSamples);
    }
  }

  // Fallback for straight/polyline SVG paths (e.g. M x0,y0 L x1,y1 ...)
  const nums = extractNumbers(trimmed);
  const points: Point2D[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    points.push({ x: nums[i], y: nums[i + 1] });
  }
  return points;
}

export function sampleCubicBezier(b: CubicBezier2D, steps = 24): Point2D[] {
  const count = Math.max(4, steps);
  const pts: Point2D[] = [];
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const mt3 = mt2 * mt;
    const t2 = t * t;
    const t3 = t2 * t;
    pts.push({
      x: mt3 * b.p0.x + 3 * mt2 * t * b.p1.x + 3 * mt * t2 * b.p2.x + t3 * b.p3.x,
      y: mt3 * b.p0.y + 3 * mt2 * t * b.p1.y + 3 * mt * t2 * b.p2.y + t3 * b.p3.y,
    });
  }
  return pts;
}

export function distanceSquaredPointToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 1e-9) {
    return apx * apx + apy * apy;
  }
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
  const dx = p.x - (a.x + abx * t);
  const dy = p.y - (a.y + aby * t);
  return dx * dx + dy * dy;
}

export function distancePointToSvgPath(point: Point2D, pathD: string): number {
  const pts = sampleSvgEdgePath(pathD);
  if (pts.length === 0) return Number.POSITIVE_INFINITY;
  if (pts.length === 1) {
    return Math.hypot(point.x - pts[0].x, point.y - pts[0].y);
  }

  let bestSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const dSq = distanceSquaredPointToSegment(point, pts[i], pts[i + 1]);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

/**
 * Returns the edge ID whose geometric curve is strictly closest to `point` within `maxDistance`.
 * Unlike SVG painter's-order hit-testing, this always selects the wire nearest to the cursor
 * even when wires cross or run closely in parallel.
 */
export function pickClosestEdgeId(
  point: Point2D,
  candidates: readonly EdgePathCandidate[],
  maxDistance: number,
): string | null {
  let bestId: string | null = null;
  let bestDist = maxDistance;

  for (const candidate of candidates) {
    const dist = distancePointToSvgPath(point, candidate.pathD);
    if (dist < bestDist) {
      bestDist = dist;
      bestId = candidate.id;
    }
  }

  return bestId;
}

export interface ClosestEdgeDomMatch {
  id: string;
  element: Element;
}

/**
 * Scans rendered `.react-flow__edge` elements inside `container` and finds the edge
 * geometrically closest to `flowPoint` within `maxFlowDistance`.
 */
export function findClosestEdgeInContainer(
  container: HTMLElement | null,
  flowPoint: Point2D,
  maxFlowDistance: number,
): ClosestEdgeDomMatch | null {
  if (!container) return null;

  const edgeEls = container.querySelectorAll('.react-flow__edge[data-id]');
  let bestMatch: ClosestEdgeDomMatch | null = null;
  let bestDist = maxFlowDistance;

  for (const edgeEl of edgeEls) {
    const id = edgeEl.getAttribute('data-id');
    if (!id) continue;
    const pathEl = edgeEl.querySelector('.react-flow__edge-path');
    const pathD = pathEl?.getAttribute('d');
    if (!pathD) continue;

    const dist = distancePointToSvgPath(flowPoint, pathD);
    if (dist < bestDist) {
      bestDist = dist;
      bestMatch = { id, element: edgeEl };
    }
  }

  return bestMatch;
}
