import { describe, expect, it } from 'vitest';
import {
  buildChromeTraceDocument,
  exportChromeTraceJson,
  exportVioletProfilerJson,
  parseProfilerImport,
} from '@/profiler/traceIo';
import type { ProfilerFrame } from '@/protocol/types';

function createSampleFrames(): ProfilerFrame[] {
  return [
    {
      frameIndex: 10,
      frameTimeMs: 6.42,
      fps: 155.8,
      root: {
        name: 'GPU Frame',
        timeMs: 6.42,
        children: [
          {
            name: 'Geometry & Culling',
            timeMs: 1.88,
            children: [
              { name: 'Instance & Cluster Cull', timeMs: 0.42, children: [] },
              { name: 'Visibility Buffer', timeMs: 1.18, children: [] },
              { name: 'HZB Build', timeMs: 0.28, children: [] },
            ],
          },
          { name: 'Virtual Shadow Maps', timeMs: 1.45, children: [] },
          {
            name: 'Lighting & GI',
            timeMs: 1.96,
            children: [
              { name: 'GTAO', timeMs: 0.64, children: [] },
              { name: 'SSGI', timeMs: 0.0, children: [] },
              { name: 'Deferred Material Shading', timeMs: 1.32, children: [] },
            ],
          },
          { name: 'TAA Resolve', timeMs: 0.51, children: [] },
          { name: 'Post Process', timeMs: 0.48, children: [] },
          { name: 'Editor CEF Composite', timeMs: 0.14, children: [] },
        ],
      },
    },
    {
      frameIndex: 11,
      frameTimeMs: 11.2,
      fps: 89.3,
      root: {
        name: 'GPU Frame',
        timeMs: 11.2,
        children: [
          { name: 'Path Tracing Dispatch', timeMs: 10.5, children: [] },
          { name: 'Post Process', timeMs: 0.7, children: [] },
        ],
      },
    },
  ];
}

describe('traceIo (Chrome Trace & Violet Profiler JSON)', () => {
  it('round-trips Violet Profiler JSON cleanly', () => {
    const original = createSampleFrames();
    const json = exportVioletProfilerJson(original, '2026-01-01T00:00:00.000Z');
    const parsed = parseProfilerImport(json);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.format).toBe('violet-profiler');
    expect(parsed.frames).toEqual(original);
  });

  it('exports standard Chrome Trace Complete Events (ph: X, microseconds) and round-trips hierarchies', () => {
    const original = createSampleFrames();
    const doc = buildChromeTraceDocument(original, '2026-01-01T00:00:00.000Z');

    const completeEvents = doc.traceEvents.filter((e) => e.ph === 'X');
    expect(completeEvents.length).toBeGreaterThan(0);
    expect(completeEvents[0]).toMatchObject({
      name: 'GPU Frame',
      ph: 'X',
      ts: 0,
      dur: 6420,
      pid: 1,
      tid: 1,
    });

    const json = exportChromeTraceJson(original, '2026-01-01T00:00:00.000Z');
    const parsed = parseProfilerImport(json);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.format).toBe('chrome-trace');
    expect(parsed.frames).toHaveLength(2);
    expect(parsed.frames[0].frameIndex).toBe(10);
    expect(parsed.frames[0].frameTimeMs).toBeCloseTo(6.42, 3);
    expect(parsed.frames[0].fps).toBeCloseTo(155.8, 1);

    // Sibling ordering including 0ms SSGI pass is preserved cleanly
    const lighting = parsed.frames[0].root.children[2];
    expect(lighting.name).toBe('Lighting & GI');
    expect(lighting.children.map((c) => c.name)).toEqual([
      'GTAO',
      'SSGI',
      'Deferred Material Shading',
    ]);
    expect(lighting.children[2].timeMs).toBeCloseTo(1.32, 3);

    expect(parsed.frames[1].frameIndex).toBe(11);
    expect(parsed.frames[1].root.children.map((c) => c.name)).toEqual([
      'Path Tracing Dispatch',
      'Post Process',
    ]);
  });

  it('imports external Chrome Trace top-level arrays with paired B/E duration events', () => {
    const externalTrace = JSON.stringify([
      { name: 'thread_name', ph: 'M', pid: 4, tid: 2, ts: 0, args: { name: 'Vulkan Queue' } },
      { name: 'RenderFrame', ph: 'B', pid: 4, tid: 2, ts: 10000 },
      { name: 'DepthPrepass', ph: 'B', pid: 4, tid: 2, ts: 10000 },
      { name: 'DepthPrepass', ph: 'E', pid: 4, tid: 2, ts: 11500 },
      { name: 'MainPass', ph: 'X', pid: 4, tid: 2, ts: 11500, dur: 4500 },
      { name: 'RenderFrame', ph: 'E', pid: 4, tid: 2, ts: 16000 },
    ]);

    const parsed = parseProfilerImport(externalTrace);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.format).toBe('chrome-trace');
    expect(parsed.frames).toHaveLength(1);
    expect(parsed.frames[0].frameIndex).toBe(1);
    expect(parsed.frames[0].frameTimeMs).toBeCloseTo(6.0, 3);
    expect(parsed.frames[0].root.name).toBe('RenderFrame');
    expect(parsed.frames[0].root.children.map((c) => [c.name, c.timeMs])).toEqual([
      ['DepthPrepass', 1.5],
      ['MainPass', 4.5],
    ]);
  });

  it('rejects malformed JSON and invalid profiler payloads with clear error messages', () => {
    expect(parseProfilerImport('')).toMatchObject({ ok: false });
    expect(parseProfilerImport('{ not valid json')).toMatchObject({ ok: false });
    expect(parseProfilerImport('{"foo":"bar"}')).toMatchObject({ ok: false });
    expect(parseProfilerImport('[]')).toMatchObject({ ok: false });

    // Unsupported Violet format version
    expect(
      parseProfilerImport(JSON.stringify({ format: 'violet-profiler', version: 2, frames: [] })),
    ).toMatchObject({ ok: false });

    // Negative timeMs inside Violet node
    expect(
      parseProfilerImport(
        JSON.stringify({
          format: 'violet-profiler',
          version: 1,
          frames: [
            {
              frameIndex: 1,
              frameTimeMs: 5,
              fps: 200,
              root: { name: 'GPU Frame', timeMs: -2, children: [] },
            },
          ],
        }),
      ),
    ).toMatchObject({ ok: false });

    // Chrome Trace with only metadata and no duration events
    expect(
      parseProfilerImport(
        JSON.stringify({
          traceEvents: [{ name: 'process_name', ph: 'M', pid: 1, tid: 0, ts: 0 }],
        }),
      ),
    ).toMatchObject({ ok: false });

    // Chrome Trace with negative duration
    expect(
      parseProfilerImport(
        JSON.stringify({
          traceEvents: [{ name: 'BadPass', ph: 'X', pid: 1, tid: 1, ts: 100, dur: -50 }],
        }),
      ),
    ).toMatchObject({ ok: false });

    // Chrome Trace with E timestamp before B
    expect(
      parseProfilerImport(
        JSON.stringify({
          traceEvents: [
            { name: 'Broken', ph: 'B', pid: 1, tid: 1, ts: 500 },
            { name: 'Broken', ph: 'E', pid: 1, tid: 1, ts: 400 },
          ],
        }),
      ),
    ).toMatchObject({ ok: false });
  });
});
