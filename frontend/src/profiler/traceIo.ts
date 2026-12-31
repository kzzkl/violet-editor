import type { ProfilerFrame, ProfilerNode } from '@/protocol/types';

export interface VioletProfilerDocument {
  format: 'violet-profiler';
  version: 1;
  exportedAt: string;
  frames: ProfilerFrame[];
}

export interface ChromeTraceEvent {
  name: string;
  cat: string;
  ph: 'X' | 'B' | 'E' | 'M';
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: Record<string, unknown>;
}

export interface ChromeTraceDocument {
  traceEvents: ChromeTraceEvent[];
  displayTimeUnit: 'ms';
  metadata: {
    source: string;
    exportedAt: string;
    frameCount: number;
  };
}

export type ProfilerImportFormat = 'violet-profiler' | 'chrome-trace';

export type ProfilerImportResult =
  | {
      ok: true;
      format: ProfilerImportFormat;
      frames: ProfilerFrame[];
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
    };

function roundMicros(ms: number): number {
  return Number((Math.max(0, ms) * 1000).toFixed(3));
}

function microsToMs(us: number): number {
  return Number((Math.max(0, us) / 1000).toFixed(4));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Serializes frames to Violet Profiler native JSON format (`violet-profiler` v1).
 */
export function exportVioletProfilerJson(
  frames: readonly ProfilerFrame[],
  exportedAt: string = new Date().toISOString(),
): string {
  const doc: VioletProfilerDocument = {
    format: 'violet-profiler',
    version: 1,
    exportedAt,
    frames: frames.map((f) => ({
      frameIndex: f.frameIndex,
      frameTimeMs: f.frameTimeMs,
      fps: f.fps,
      root: f.root,
    })),
  };
  return JSON.stringify(doc, null, 2);
}

/**
 * Converts Violet `ProfilerFrame[]` into a standard Chrome Trace Event JSON document
 * (`{ traceEvents: [...] }` using `ph: 'X'` Complete Events in microseconds) loadable
 * in `chrome://tracing` and Perfetto.
 */
export function buildChromeTraceDocument(
  frames: readonly ProfilerFrame[],
  exportedAt: string = new Date().toISOString(),
): ChromeTraceDocument {
  const traceEvents: ChromeTraceEvent[] = [
    {
      name: 'process_name',
      cat: '__metadata',
      ph: 'M',
      ts: 0,
      pid: 1,
      tid: 0,
      args: { name: 'Violet Engine' },
    },
    {
      name: 'thread_name',
      cat: '__metadata',
      ph: 'M',
      ts: 0,
      pid: 1,
      tid: 1,
      args: { name: 'GPU Queue' },
    },
  ];

  let frameStartUs = 0;

  for (const frame of frames) {
    const emitNode = (node: ProfilerNode, startUs: number, depth: number, availableUs: number): void => {
      const rawDurUs = roundMicros(node.timeMs);
      const durUs = Math.min(rawDurUs, availableUs);

      const args: Record<string, unknown> =
        depth === 0
          ? {
              violetFrameIndex: frame.frameIndex,
              frameTimeMs: frame.frameTimeMs,
              fps: frame.fps,
              depth: 0,
            }
          : {
              violetFrameIndex: frame.frameIndex,
              depth,
            };

      traceEvents.push({
        name: node.name,
        cat: 'gpu,violet',
        ph: 'X',
        ts: Number(startUs.toFixed(3)),
        dur: Number(durUs.toFixed(3)),
        pid: 1,
        tid: 1,
        args,
      });

      if (node.children.length === 0) {
        return;
      }

      const childRawSumUs = node.children.reduce((acc, c) => acc + roundMicros(c.timeMs), 0);
      const scale = childRawSumUs > durUs && childRawSumUs > 0 ? durUs / childRawSumUs : 1;
      let cursorUs = startUs;

      for (const child of node.children) {
        const childSpanUs = roundMicros(child.timeMs) * scale;
        emitNode(child, cursorUs, depth + 1, childSpanUs);
        cursorUs += childSpanUs;
      }
    };

    const rootSpanUs = Math.max(roundMicros(frame.root.timeMs), roundMicros(frame.frameTimeMs));
    emitNode(frame.root, frameStartUs, 0, rootSpanUs);
    frameStartUs += Math.max(rootSpanUs, 1);
  }

  return {
    traceEvents,
    displayTimeUnit: 'ms',
    metadata: {
      source: 'violet-editor',
      exportedAt,
      frameCount: frames.length,
    },
  };
}

export function exportChromeTraceJson(
  frames: readonly ProfilerFrame[],
  exportedAt: string = new Date().toISOString(),
): string {
  return JSON.stringify(buildChromeTraceDocument(frames, exportedAt), null, 2);
}

function validateProfilerNode(raw: unknown, path: string): ProfilerNode | string {
  if (!isRecord(raw)) {
    return `${path}: expected object`;
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    return `${path}.name: expected non-empty string`;
  }
  if (!isFiniteNonNegative(raw.timeMs)) {
    return `${path}.timeMs: expected finite non-negative number`;
  }
  if (!Array.isArray(raw.children)) {
    return `${path}.children: expected array`;
  }

  const children: ProfilerNode[] = [];
  for (let i = 0; i < raw.children.length; i += 1) {
    const child = validateProfilerNode(raw.children[i], `${path}.children[${i}]`);
    if (typeof child === 'string') {
      return child;
    }
    children.push(child);
  }

  return {
    name: raw.name,
    timeMs: raw.timeMs,
    children,
  };
}

function validateProfilerFrame(raw: unknown, index: number): ProfilerFrame | string {
  const prefix = `frames[${index}]`;
  if (!isRecord(raw)) {
    return `${prefix}: expected object`;
  }
  if (typeof raw.frameIndex !== 'number' || !Number.isInteger(raw.frameIndex) || raw.frameIndex < 0) {
    return `${prefix}.frameIndex: expected non-negative integer`;
  }
  if (!isFiniteNonNegative(raw.frameTimeMs)) {
    return `${prefix}.frameTimeMs: expected finite non-negative number`;
  }
  if (!isFiniteNonNegative(raw.fps)) {
    return `${prefix}.fps: expected finite non-negative number`;
  }
  const root = validateProfilerNode(raw.root, `${prefix}.root`);
  if (typeof root === 'string') {
    return root;
  }

  return {
    frameIndex: raw.frameIndex,
    frameTimeMs: raw.frameTimeMs,
    fps: raw.fps,
    root,
  };
}

interface NormalizedDurationSpan {
  name: string;
  tsUs: number;
  endUs: number;
  durUs: number;
  pid: number;
  tid: number;
  order: number;
  depthHint: number | null;
  violetFrameIndex: number | null;
  frameTimeMsHint: number | null;
  fpsHint: number | null;
}

interface SpanTreeNode {
  span: NormalizedDurationSpan;
  children: SpanTreeNode[];
}

function parseChromeTraceEvents(rawEvents: unknown[]): ProfilerImportResult {
  const warnings: string[] = [];
  const completeSpans: NormalizedDurationSpan[] = [];
  const beginStacks = new Map<string, Array<{ name: string; tsUs: number; pid: number; tid: number; order: number; args?: Record<string, unknown> }>>();

  for (let i = 0; i < rawEvents.length; i += 1) {
    const entry = rawEvents[i];
    if (!isRecord(entry)) {
      return { ok: false, error: `traceEvents[${i}]: expected event object` };
    }
    const ph = entry.ph;
    if (typeof ph !== 'string') {
      return { ok: false, error: `traceEvents[${i}].ph: missing event phase` };
    }

    if (ph === 'M' || ph === 'i' || ph === 'I' || ph === 'C') {
      continue;
    }

    if (ph !== 'X' && ph !== 'B' && ph !== 'E') {
      continue;
    }

    const pid = typeof entry.pid === 'number' && Number.isFinite(entry.pid) ? entry.pid : 1;
    const tid = typeof entry.tid === 'number' && Number.isFinite(entry.tid) ? entry.tid : 1;
    const ts = entry.ts;
    if (!isFiniteNonNegative(ts)) {
      return { ok: false, error: `traceEvents[${i}].ts: expected finite non-negative microsecond timestamp` };
    }
    const args = isRecord(entry.args) ? entry.args : undefined;

    if (ph === 'X') {
      if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
        return { ok: false, error: `traceEvents[${i}].name: expected non-empty string` };
      }
      const dur = entry.dur;
      if (!isFiniteNonNegative(dur)) {
        return { ok: false, error: `traceEvents[${i}].dur: expected finite non-negative microsecond duration` };
      }
      completeSpans.push({
        name: entry.name,
        tsUs: ts,
        endUs: ts + dur,
        durUs: dur,
        pid,
        tid,
        order: i,
        depthHint: typeof args?.depth === 'number' && Number.isInteger(args.depth) ? args.depth : null,
        violetFrameIndex:
          typeof args?.violetFrameIndex === 'number' && Number.isInteger(args.violetFrameIndex) && args.violetFrameIndex >= 0
            ? args.violetFrameIndex
            : null,
        frameTimeMsHint: isFiniteNonNegative(args?.frameTimeMs) ? args.frameTimeMs : null,
        fpsHint: isFiniteNonNegative(args?.fps) ? args.fps : null,
      });
    } else if (ph === 'B') {
      if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
        return { ok: false, error: `traceEvents[${i}].name: expected non-empty string for B event` };
      }
      const key = `${pid}:${tid}`;
      const stack = beginStacks.get(key) ?? [];
      stack.push({ name: entry.name, tsUs: ts, pid, tid, order: i, args });
      beginStacks.set(key, stack);
    } else if (ph === 'E') {
      const key = `${pid}:${tid}`;
      const stack = beginStacks.get(key);
      const open = stack?.pop();
      if (!open) {
        warnings.push(`Ignored unmatched 'E' event at traceEvents[${i}]`);
        continue;
      }
      if (ts < open.tsUs) {
        return { ok: false, error: `traceEvents[${i}]: 'E' timestamp precedes matching 'B' timestamp` };
      }
      const dur = ts - open.tsUs;
      const mergedArgs = open.args ?? args;
      completeSpans.push({
        name: open.name,
        tsUs: open.tsUs,
        endUs: ts,
        durUs: dur,
        pid,
        tid,
        order: open.order,
        depthHint:
          typeof mergedArgs?.depth === 'number' && Number.isInteger(mergedArgs.depth)
            ? mergedArgs.depth
            : null,
        violetFrameIndex:
          typeof mergedArgs?.violetFrameIndex === 'number' &&
          Number.isInteger(mergedArgs.violetFrameIndex) &&
          mergedArgs.violetFrameIndex >= 0
            ? mergedArgs.violetFrameIndex
            : null,
        frameTimeMsHint: isFiniteNonNegative(mergedArgs?.frameTimeMs)
          ? mergedArgs.frameTimeMs
          : null,
        fpsHint: isFiniteNonNegative(mergedArgs?.fps) ? mergedArgs.fps : null,
      });
    }
  }

  if (completeSpans.length === 0) {
    return {
      ok: false,
      error: 'Chrome Trace contains no valid duration events (ph: "X" or paired "B"/"E").',
    };
  }

  // Group spans by thread (pid:tid) to reconstruct nested call/pass trees.
  const byThread = new Map<string, NormalizedDurationSpan[]>();
  for (const span of completeSpans) {
    const key = `${span.pid}:${span.tid}`;
    const list = byThread.get(key) ?? [];
    list.push(span);
    byThread.set(key, list);
  }

  const rootNodes: SpanTreeNode[] = [];

  for (const spans of byThread.values()) {
    spans.sort((a, b) => {
      if (Math.abs(a.tsUs - b.tsUs) > 1e-3) {
        return a.tsUs - b.tsUs;
      }
      if (a.depthHint !== null && b.depthHint !== null) {
        if (a.depthHint !== b.depthHint) {
          return a.depthHint - b.depthHint;
        }
        return a.order - b.order;
      }
      if (Math.abs(b.durUs - a.durUs) > 1e-3) {
        return b.durUs - a.durUs;
      }
      return a.order - b.order;
    });

    const stack: SpanTreeNode[] = [];
    for (const span of spans) {
      const node: SpanTreeNode = { span, children: [] };

      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        // Tolerance of 0.5µs handles microsecond rounding at sibling boundaries.
        const sameFrame =
          top.span.violetFrameIndex === null ||
          span.violetFrameIndex === null ||
          top.span.violetFrameIndex === span.violetFrameIndex;
        const enclosed =
          sameFrame &&
          span.tsUs >= top.span.tsUs - 0.5 &&
          span.endUs <= top.span.endUs + 0.5 &&
          (top.span.depthHint === null ||
            span.depthHint === null ||
            span.depthHint > top.span.depthHint);

        if (enclosed) {
          break;
        }
        stack.pop();
      }

      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      } else {
        rootNodes.push(node);
      }
      stack.push(node);
    }
  }

  rootNodes.sort((a, b) => {
    if (Math.abs(a.span.tsUs - b.span.tsUs) > 1e-3) {
      return a.span.tsUs - b.span.tsUs;
    }
    return a.span.order - b.span.order;
  });

  const toProfilerNode = (tree: SpanTreeNode): ProfilerNode => ({
    name: tree.span.name,
    timeMs: microsToMs(tree.span.durUs),
    children: tree.children.map(toProfilerNode),
  });

  const frames: ProfilerFrame[] = rootNodes.map((rootTree, idx) => {
    const root = toProfilerNode(rootTree);
    const frameTimeMs =
      rootTree.span.frameTimeMsHint !== null ? rootTree.span.frameTimeMsHint : root.timeMs;
    const fps =
      rootTree.span.fpsHint !== null
        ? rootTree.span.fpsHint
        : frameTimeMs > 0
          ? Number((1000 / frameTimeMs).toFixed(1))
          : 0;
    const frameIndex =
      rootTree.span.violetFrameIndex !== null ? rootTree.span.violetFrameIndex : idx + 1;

    return {
      frameIndex,
      frameTimeMs,
      fps,
      root,
    };
  });

  return {
    ok: true,
    format: 'chrome-trace',
    frames,
    warnings,
  };
}

/**
 * Parses and strictly validates either Violet Profiler JSON (`violet-profiler` v1)
 * or Chrome Trace Event JSON (`{ traceEvents: [...] }` or top-level trace array).
 */
export function parseProfilerImport(jsonText: string): ProfilerImportResult {
  const trimmed = jsonText.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Input file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Invalid JSON syntax: ${detail}` };
  }

  // Case 1: Chrome Trace top-level array format
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return { ok: false, error: 'Chrome Trace array is empty.' };
    }
    return parseChromeTraceEvents(parsed);
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: 'Expected a Violet Profiler JSON object or Chrome Trace JSON document.',
    };
  }

  // Case 2: Violet Profiler JSON document
  if (parsed.format === 'violet-profiler') {
    if (parsed.version !== 1) {
      return {
        ok: false,
        error: `Unsupported Violet Profiler format version: ${String(parsed.version)}. Expected version 1.`,
      };
    }
    if (!Array.isArray(parsed.frames) || parsed.frames.length === 0) {
      return {
        ok: false,
        error: 'Violet Profiler JSON must contain a non-empty "frames" array.',
      };
    }

    const frames: ProfilerFrame[] = [];
    for (let i = 0; i < parsed.frames.length; i += 1) {
      const validated = validateProfilerFrame(parsed.frames[i], i);
      if (typeof validated === 'string') {
        return { ok: false, error: `Invalid Violet Profiler schema — ${validated}` };
      }
      frames.push(validated);
    }

    return {
      ok: true,
      format: 'violet-profiler',
      frames,
      warnings: [],
    };
  }

  // Case 3: Chrome Trace object format `{ traceEvents: [...] }`
  if ('traceEvents' in parsed) {
    if (!Array.isArray(parsed.traceEvents)) {
      return { ok: false, error: 'Chrome Trace "traceEvents" field must be an array.' };
    }
    if (parsed.traceEvents.length === 0) {
      return { ok: false, error: 'Chrome Trace "traceEvents" array is empty.' };
    }
    return parseChromeTraceEvents(parsed.traceEvents);
  }

  return {
    ok: false,
    error:
      'Unrecognized profiler format. Expected Violet Profiler JSON ({ format: "violet-profiler", version: 1, frames: [...] }) or Chrome Trace JSON ({ traceEvents: [...] }).',
  };
}
