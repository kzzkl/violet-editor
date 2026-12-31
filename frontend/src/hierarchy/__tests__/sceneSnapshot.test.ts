import { describe, expect, it } from 'vitest';
import {
  SCENE_SNAPSHOT_FORMAT,
  SCENE_SNAPSHOT_VERSION,
  buildSceneSnapshot,
  parseSceneSnapshotJson,
  serializeSceneSnapshot,
  validateSceneSnapshot,
} from '@/hierarchy/sceneSnapshot';
import type { ComponentSchema, SceneNode } from '@/protocol/types';

const TEST_SCENE: SceneNode[] = [
  {
    id: 1,
    name: 'Root',
    parentId: null,
    components: ['transform_component'],
    children: [
      {
        id: 2,
        name: 'Child Mesh',
        parentId: 1,
        components: ['transform_component', 'mesh_component'],
        children: [],
      },
    ],
  },
];

const TEST_COMPONENTS: Record<number, ComponentSchema[]> = {
  1: [
    {
      component: 'transform_component',
      label: 'Transform',
      properties: [{ key: 'position', label: 'Position', kind: 'vec3', value: [0, 0, 0] }],
    },
  ],
  2: [
    {
      component: 'mesh_component',
      label: 'Mesh',
      properties: [
        { key: 'albedo_map', label: 'Albedo Map', kind: 'texture', value: 'assets/textures/a.ktx2' },
        { key: 'render_layers', label: 'Layers', kind: 'bitmask', flags: ['A', 'B'], value: 3 },
        {
          key: 'falloff',
          label: 'Falloff',
          kind: 'curve',
          value: [
            [0, 1],
            [1, 0],
          ],
        },
      ],
    },
  ],
};

describe('sceneSnapshot serialization & validation', () => {
  it('round-trips a full scene snapshot cleanly via pretty JSON without mutating inputs', () => {
    const snapshot = buildSceneSnapshot(
      TEST_SCENE,
      TEST_COMPONENTS,
      [2],
      '2026-12-31T00:00:00.000Z',
    );
    expect(snapshot.format).toBe(SCENE_SNAPSHOT_FORMAT);
    expect(snapshot.version).toBe(SCENE_SNAPSHOT_VERSION);

    const json = serializeSceneSnapshot(snapshot);
    expect(json).toContain('\n  "format": "violet-scene-snapshot"');

    const parsed = parseSceneSnapshotJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.snapshot).toEqual(snapshot);
    }
  });

  it('rejects malformed JSON, invalid format/version, duplicate entity IDs, and bad property kinds', () => {
    const badJson = parseSceneSnapshotJson('{not-json');
    expect(badJson.ok).toBe(false);

    const badFormat = validateSceneSnapshot({
      format: 'wrong',
      version: 99,
      exportedAt: '',
      scene: [
        { id: 1, name: 'A', parentId: null, components: [], children: [] },
        { id: 1, name: 'Dup', parentId: null, components: [], children: [] },
      ],
      componentsByEntityId: {
        notANumber: [],
        '1': [
          {
            component: 'broken',
            label: 'Broken',
            properties: [{ key: 'k', label: 'K', kind: 'invalid_kind', value: 1 }],
          },
        ],
      },
      hiddenEntityIds: ['bad'],
    });

    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.errors.some((e) => e.includes('Unsupported snapshot format'))).toBe(true);
      expect(badFormat.errors.some((e) => e.includes('Unsupported snapshot version'))).toBe(true);
      expect(badFormat.errors.some((e) => e.includes('Duplicate entity id 1'))).toBe(true);
      expect(badFormat.errors.some((e) => e.includes('invalid PropertyDesc shape'))).toBe(true);
      expect(badFormat.errors.some((e) => e.includes('hiddenEntityIds'))).toBe(true);
    }
  });
});
