import { createMaterialNode } from './nodeRegistry';
import type { MaterialGraph } from './types';

/**
 * Default Violet PBR Material graph demonstrating bindless texture sampling,
 * scalar/color parameters, tangent-space normal unpacking, and Fresnel rim emissive.
 */
export function createDefaultMaterialGraph(): MaterialGraph {
  return {
    materialName: 'custom_pbr_material',
    nodes: [
      createMaterialNode('param_color3', 'n_albedo_color', { x: 40, y: 20 }, {
        paramName: 'albedo',
        color3: [0.85, 0.85, 0.9],
      }),
      createMaterialNode('param_texture2d', 'n_albedo_tex', { x: 40, y: 150 }, {
        paramName: 'albedo_texture',
        sampler: 'linear_repeat',
        fallbackColor: [1.0, 1.0, 1.0, 1.0],
      }),
      createMaterialNode('math_mul', 'n_albedo_mul', { x: 340, y: 80 }),
      createMaterialNode('param_scalar', 'n_roughness', { x: 340, y: 230 }, {
        paramName: 'roughness',
        scalar: 0.35,
      }),
      createMaterialNode('param_scalar', 'n_metallic', { x: 340, y: 340 }, {
        paramName: 'metallic',
        scalar: 0.1,
      }),
      createMaterialNode('param_texture2d', 'n_normal_tex', { x: 40, y: 410 }, {
        paramName: 'normal_texture',
        sampler: 'linear_repeat',
        fallbackColor: [0.5, 0.5, 1.0, 1.0],
      }),
      createMaterialNode('util_normal_unpack', 'n_normal_unpack', { x: 340, y: 450 }, {
        strength: 1.0,
      }),
      createMaterialNode('param_color3', 'n_emissive_color', { x: 40, y: 630 }, {
        paramName: 'emissive_tint',
        color3: [0.55, 0.32, 0.98],
      }),
      createMaterialNode('util_fresnel', 'n_fresnel', { x: 40, y: 760 }, {
        power: 4.0,
      }),
      createMaterialNode('math_mul', 'n_emissive_mul', { x: 340, y: 670 }),
      createMaterialNode('pbr_output', 'n_output', { x: 660, y: 240 }),
    ],
    edges: [
      {
        id: 'e_albedo_c',
        source: 'n_albedo_color',
        sourceHandle: 'out',
        target: 'n_albedo_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_albedo_t',
        source: 'n_albedo_tex',
        sourceHandle: 'rgb',
        target: 'n_albedo_mul',
        targetHandle: 'b',
      },
      {
        id: 'e_albedo_out',
        source: 'n_albedo_mul',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_roughness_out',
        source: 'n_roughness',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_metallic_out',
        source: 'n_metallic',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_normal_unpack',
        source: 'n_normal_tex',
        sourceHandle: 'rgb',
        target: 'n_normal_unpack',
        targetHandle: 'packed',
      },
      {
        id: 'e_normal_out',
        source: 'n_normal_unpack',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'normal_ts',
      },
      {
        id: 'e_emissive_c',
        source: 'n_emissive_color',
        sourceHandle: 'out',
        target: 'n_emissive_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_emissive_f',
        source: 'n_fresnel',
        sourceHandle: 'out',
        target: 'n_emissive_mul',
        targetHandle: 'b',
      },
      {
        id: 'e_emissive_out',
        source: 'n_emissive_mul',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'emissive',
      },
    ],
  };
}
