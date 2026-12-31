import { describe, expect, it } from 'vitest';
import { compileMaterialGraph } from '@/material/compiler';
import { createDefaultMaterialGraph } from '@/material/defaultGraph';
import { MATERIAL_PRESETS } from '@/material/presets';
import {
  VMAT_FORMAT,
  VMAT_STORAGE_KEY,
  VMAT_VERSION,
  clearMaterialGraphStorage,
  loadMaterialGraphFromStorage,
  parseMaterialGraphJson,
  saveMaterialGraphToStorage,
  serializeMaterialGraph,
} from '@/material/serialization';

describe('.vmat.json serialization and persistence', () => {
  it('round-trips the default graph and all 4 presets with byte-identical HLSL output', () => {
    const graphs = [createDefaultMaterialGraph(), ...MATERIAL_PRESETS.map((p) => p.createGraph())];

    for (const original of graphs) {
      const json = serializeMaterialGraph(original);
      const rawObj = JSON.parse(json) as Record<string, unknown>;
      expect(rawObj.format).toBe(VMAT_FORMAT);
      expect(rawObj.version).toBe(VMAT_VERSION);
      expect(rawObj.materialName).toBe(original.materialName);

      const parsed = parseMaterialGraphJson(json);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      expect(parsed.graph).toEqual(original);
      expect(compileMaterialGraph(parsed.graph).fullHlsli).toBe(
        compileMaterialGraph(original).fullHlsli,
      );
    }
  });

  it('rejects malformed JSON and schema violations with friendly errors', () => {
    expect(parseMaterialGraphJson('')).toEqual({
      ok: false,
      error: expect.stringContaining('Empty'),
    });

    expect(parseMaterialGraphJson('{not valid json')).toEqual({
      ok: false,
      error: expect.stringContaining('Malformed JSON'),
    });

    expect(parseMaterialGraphJson('[]')).toEqual({
      ok: false,
      error: expect.stringContaining('JSON object'),
    });

    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: 'wrong-format',
          version: 1,
          materialName: 'x',
          nodes: [],
          edges: [],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('Unsupported material file format'),
    });

    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: VMAT_FORMAT,
          version: 99,
          materialName: 'x',
          nodes: [],
          edges: [],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('Unsupported .vmat.json version'),
    });

    // Unknown node kind
    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: VMAT_FORMAT,
          version: 1,
          materialName: 'bad_kind',
          nodes: [{ id: 'n1', kind: 'nonexistent_node', position: { x: 0, y: 0 }, params: {} }],
          edges: [],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('unknown node kind'),
    });

    // Dangling edge reference
    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: VMAT_FORMAT,
          version: 1,
          materialName: 'dangling',
          nodes: [{ id: 'n1', kind: 'pbr_output', position: { x: 0, y: 0 }, params: {} }],
          edges: [
            {
              id: 'e1',
              source: 'missing_node',
              sourceHandle: 'out',
              target: 'n1',
              targetHandle: 'albedo',
            },
          ],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('missing node'),
    });

    // Corrupted custom HLSL pin type
    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: VMAT_FORMAT,
          version: 1,
          materialName: 'bad_custom',
          nodes: [
            {
              id: 'n1',
              kind: 'custom_hlsl',
              position: { x: 0, y: 0 },
              params: {
                customOutputType: 'texture2d',
                customCode: 'a',
              },
            },
          ],
          edges: [],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('customOutputType'),
    });

    // Duplicate node ids
    expect(
      parseMaterialGraphJson(
        JSON.stringify({
          format: VMAT_FORMAT,
          version: 1,
          materialName: 'dup_ids',
          nodes: [
            { id: 'n1', kind: 'pbr_output', position: { x: 0, y: 0 }, params: {} },
            { id: 'n1', kind: 'param_scalar', position: { x: 10, y: 0 }, params: {} },
          ],
          edges: [],
        }),
      ),
    ).toEqual({
      ok: false,
      error: expect.stringContaining('Duplicate node id'),
    });
  });

  it('autosaves and restores gracefully from Storage, handling corrupted/throwing storage safely', () => {
    const map = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: (i) => Array.from(map.keys())[i] ?? null,
      removeItem: (k) => {
        map.delete(k);
      },
      setItem: (k, v) => {
        map.set(k, v);
      },
    };

    const graph = createDefaultMaterialGraph();
    expect(saveMaterialGraphToStorage(graph, mockStorage)).toBe(true);
    expect(map.has(VMAT_STORAGE_KEY)).toBe(true);
    expect(loadMaterialGraphFromStorage(mockStorage)).toEqual(graph);

    // Corrupted payload degrades to null without throwing.
    map.set(VMAT_STORAGE_KEY, '{corrupt');
    expect(loadMaterialGraphFromStorage(mockStorage)).toBeNull();

    clearMaterialGraphStorage(mockStorage);
    expect(map.has(VMAT_STORAGE_KEY)).toBe(false);

    // Throwing storage (e.g. QuotaExceeded / private browsing) fails gracefully.
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(saveMaterialGraphToStorage(graph, throwingStorage)).toBe(false);
    expect(loadMaterialGraphFromStorage(throwingStorage)).toBeNull();
    expect(() => clearMaterialGraphStorage(throwingStorage)).not.toThrow();
  });
});
