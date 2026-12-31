import { describe, expect, it } from 'vitest';
import {
  computeMultiEntityDiff,
  formatPropertyValueSummary,
} from '@/hierarchy/multiSelectDiff';
import type { InspectedEntityBundle } from '@/hierarchy/multiSelectDiff';

const MESH_A: InspectedEntityBundle = {
  id: 4,
  name: 'Atrium Arches',
  components: [
    {
      component: 'transform_component',
      label: 'Transform',
      properties: [
        { key: 'position', label: 'Position', kind: 'vec3', value: [0, 0, 0] },
        { key: 'scale', label: 'Scale', kind: 'vec3', value: [1, 1, 1] },
      ],
    },
    {
      component: 'mesh_component',
      label: 'Mesh & PBR Material',
      properties: [
        { key: 'static', label: 'Static Mesh', kind: 'bool', value: true },
        { key: 'roughness', label: 'Roughness', kind: 'float', value: 0.30000000000000004 },
        {
          key: 'albedo_map',
          label: 'Albedo Map',
          kind: 'texture',
          value: 'assets/textures/sponza_arch_albedo.ktx2',
        },
        {
          key: 'render_layers',
          label: 'Render Layers',
          kind: 'bitmask',
          flags: ['MainPass', 'ShadowCaster', 'Reflection'],
          value: 0b111,
        },
      ],
    },
  ],
};

const MESH_B: InspectedEntityBundle = {
  id: 5,
  name: 'Lion Head Fountains',
  components: [
    {
      component: 'transform_component',
      label: 'Transform',
      properties: [
        { key: 'position', label: 'Position', kind: 'vec3', value: [4.2, 0, 1.5] },
        { key: 'scale', label: 'Scale', kind: 'vec3', value: [1, 1, 1] },
      ],
    },
    {
      component: 'mesh_component',
      label: 'Mesh & PBR Material',
      properties: [
        { key: 'static', label: 'Static Mesh', kind: 'bool', value: true },
        { key: 'roughness', label: 'Roughness', kind: 'float', value: 0.3 },
        {
          key: 'albedo_map',
          label: 'Albedo Map',
          kind: 'texture',
          value: 'assets/textures/sponza_lion_albedo.ktx2',
        },
        {
          key: 'render_layers',
          label: 'Render Layers',
          kind: 'bitmask',
          flags: ['MainPass', 'ShadowCaster', 'Reflection'],
          value: 0b101,
        },
      ],
    },
  ],
};

const LIGHT_C: InspectedEntityBundle = {
  id: 2,
  name: 'Sky & Sun',
  components: [
    {
      component: 'transform_component',
      label: 'Transform',
      properties: [{ key: 'position', label: 'Position', kind: 'vec3', value: [0, 50, 0] }],
    },
    {
      component: 'light_component',
      label: 'Directional Light',
      properties: [{ key: 'intensity', label: 'Intensity', kind: 'float', value: 10 }],
    },
  ],
};

describe('multiSelectDiff', () => {
  it('computes shared components, identifies mixed vs equal properties with float epsilon, and captures per-entity samples', () => {
    const diffs = computeMultiEntityDiff([MESH_A, MESH_B]);
    expect(diffs.map((c) => c.component)).toEqual(['transform_component', 'mesh_component']);

    const transform = diffs[0];
    expect(transform.mixedCount).toBe(1);
    const pos = transform.properties.find((p) => p.prop.key === 'position');
    const scale = transform.properties.find((p) => p.prop.key === 'scale');
    expect(pos?.isMixed).toBe(true);
    expect(pos?.samples.map((s) => s.entityId)).toEqual([4, 5]);
    expect(scale?.isMixed).toBe(false);

    const mesh = diffs[1];
    // roughness 0.30000000000000004 vs 0.3 should be considered equal; albedo_map & render_layers are mixed.
    expect(mesh.mixedCount).toBe(2);
    expect(mesh.properties.find((p) => p.prop.key === 'roughness')?.isMixed).toBe(false);
    expect(mesh.properties.find((p) => p.prop.key === 'albedo_map')?.isMixed).toBe(true);
    expect(mesh.properties.find((p) => p.prop.key === 'render_layers')?.isMixed).toBe(true);
  });

  it('intersects components and property keys across heterogeneous entities', () => {
    const diffs = computeMultiEntityDiff([MESH_A, LIGHT_C]);
    expect(diffs).toHaveLength(1);
    expect(diffs[0].component).toBe('transform_component');
    // LIGHT_C does not have `scale`, so only `position` is shared.
    expect(diffs[0].properties.map((p) => p.prop.key)).toEqual(['position']);
    expect(diffs[0].properties[0].isMixed).toBe(true);

    expect(computeMultiEntityDiff([])).toEqual([]);
  });

  it('formats human-readable summaries across all PropertyKinds', () => {
    expect(formatPropertyValueSummary('bool', true)).toBe('true');
    expect(formatPropertyValueSummary('int', 24)).toBe('24');
    expect(formatPropertyValueSummary('float', 0.65)).toBe('0.65');
    expect(formatPropertyValueSummary('vec3', [1, 2.5, -3])).toBe('(1.00, 2.50, -3.00)');
    expect(formatPropertyValueSummary('color3', [1, 0, 0.5])).toContain('#ff0080');
    expect(formatPropertyValueSummary('enum', 'AgX')).toBe('AgX');
    expect(formatPropertyValueSummary('string', '')).toBe('(empty)');
    expect(formatPropertyValueSummary('texture', 'assets/textures/sponza_arch_albedo.ktx2')).toBe(
      'sponza_arch_albedo.ktx2',
    );
    expect(
      formatPropertyValueSummary('bitmask', 0b101, ['Main', 'Shadow', 'GI']),
    ).toBe('0x05 [2/3]');
    expect(
      formatPropertyValueSummary('curve', [
        [0, 0],
        [0.5, 0.7],
        [1, 1],
      ]),
    ).toBe('3 pts');
  });
});
