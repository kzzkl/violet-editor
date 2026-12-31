import { describe, expect, it } from 'vitest';
import type { RdgGraphSnapshot } from '@/protocol/types';
import {
  formatRdgExportFilename,
  parseRdgSnapshotJson,
  serializeRdgSnapshot,
  validateRdgSnapshot,
} from '../snapshotIo';

const VALID_SNAPSHOT: RdgGraphSnapshot = {
  passes: [
    {
      id: 'cull',
      name: 'Cluster Cull',
      queue: 'compute',
      timeMs: 0.35,
      reads: ['SceneBuffer'],
      writes: ['VisibleClusters'],
    },
    {
      id: 'vis',
      name: 'Visibility Pass',
      queue: 'graphics',
      timeMs: 1.12,
      reads: ['VisibleClusters'],
      writes: ['Depth', 'VisibilityTex'],
    },
    {
      id: 'copy',
      name: 'Readback Copy',
      queue: 'transfer',
      timeMs: 0.08,
      reads: ['Depth'],
      writes: ['CpuReadback'],
    },
  ],
  edges: [
    { id: 'e1', source: 'cull', target: 'vis', resource: 'VisibleClusters' },
    { id: 'e2', source: 'vis', target: 'copy', resource: 'Depth' },
  ],
};

describe('RDG snapshot JSON I/O and validation', () => {
  it('round-trips a valid snapshot cleanly with pretty-printed JSON', () => {
    const serialized = serializeRdgSnapshot(VALID_SNAPSHOT);
    expect(serialized).toContain('\n  "passes": [');

    const parsed = parseRdgSnapshotJson(serialized);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.snapshot).toEqual(VALID_SNAPSHOT);
    }
  });

  it('returns defensive copies on validation success', () => {
    const mutable = structuredClone(VALID_SNAPSHOT);
    const result = validateRdgSnapshot(mutable);
    expect(result.ok).toBe(true);
    if (result.ok) {
      mutable.passes[0].reads.push('Mutated');
      expect(result.snapshot.passes[0].reads).toEqual(['SceneBuffer']);
    }
  });

  it('formats export filenames with .rdg.json suffix', () => {
    expect(formatRdgExportFilename()).toBe('violet-rdg-snapshot.rdg.json');
    expect(formatRdgExportFilename('frame_0042.json')).toBe('frame_0042.rdg.json');
    expect(formatRdgExportFilename('frame_0042.rdg.json')).toBe('frame_0042.rdg.json');
    expect(formatRdgExportFilename('sponza capture #1')).toBe('sponza-capture-1.rdg.json');
  });

  it('rejects malformed JSON syntax with a clear error', () => {
    const result = parseRdgSnapshotJson('{ "passes": [');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].path).toBe('$');
      expect(result.errors[0].message).toContain('Invalid JSON syntax');
    }
  });

  it('rejects non-object roots and missing top-level arrays', () => {
    const nullRes = validateRdgSnapshot(null);
    expect(nullRes.ok).toBe(false);

    const arrRes = validateRdgSnapshot([]);
    expect(arrRes.ok).toBe(false);

    const missingRes = validateRdgSnapshot({ passes: 'nope' });
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) {
      expect(missingRes.errors.map((e) => e.path)).toEqual(['passes', 'edges']);
    }
  });

  it('catches duplicate pass IDs, invalid queues, bad timings, and invalid read/write arrays', () => {
    const malformed = {
      passes: [
        {
          id: 'p1',
          name: 'Pass 1',
          queue: 'graphics',
          timeMs: 1.0,
          reads: ['A'],
          writes: ['B'],
        },
        {
          id: 'p1',
          name: '',
          queue: 'async_raytrace',
          timeMs: -2.5,
          reads: 'not-an-array',
          writes: [123],
        },
      ],
      edges: [],
    };

    const result = validateRdgSnapshot(malformed);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = result.errors.map((e) => e.path);
      expect(paths).toContain('passes[1].id');
      expect(paths).toContain('passes[1].name');
      expect(paths).toContain('passes[1].queue');
      expect(paths).toContain('passes[1].timeMs');
      expect(paths).toContain('passes[1].reads');
      expect(paths).toContain('passes[1].writes[0]');
    }
  });

  it('catches edges referencing unknown pass IDs, duplicate edge IDs, and blank resources', () => {
    const malformed = {
      passes: [
        { id: 'p1', name: 'P1', queue: 'compute', timeMs: 0.5, reads: [], writes: ['X'] },
      ],
      edges: [
        { id: 'e1', source: 'p1', target: 'missing_target', resource: 'X' },
        { id: 'e1', source: 'missing_source', target: 'p1', resource: '   ' },
      ],
    };

    const result = validateRdgSnapshot(malformed);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = result.errors.map((e) => e.path);
      expect(paths).toContain('edges[0].target');
      expect(paths).toContain('edges[1].id');
      expect(paths).toContain('edges[1].source');
      expect(paths).toContain('edges[1].resource');
    }
  });

  it('rejects non-finite timeMs values such as NaN and Infinity', () => {
    const nanSnapshot = {
      passes: [
        { id: 'p1', name: 'P1', queue: 'graphics', timeMs: Number.NaN, reads: [], writes: [] },
        { id: 'p2', name: 'P2', queue: 'compute', timeMs: Number.POSITIVE_INFINITY, reads: [], writes: [] },
      ],
      edges: [],
    };

    const result = validateRdgSnapshot(nanSnapshot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.path)).toEqual(['passes[0].timeMs', 'passes[1].timeMs']);
    }
  });
});
