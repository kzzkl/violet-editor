import { createDefaultConstantField, createMaterialNode } from './nodeRegistry';
import type { MaterialGraph } from './types';

/**
 * Default Violet PBR Material graph:
 * Material Constant (uint bindless handles + scalars/colors) -> Sample Texture2D -> PBR Surface Output.
 */
export function createDefaultMaterialGraph(): MaterialGraph {
  return {
    materialName: 'custom_pbr_material',
    nodes: [
      createMaterialNode('material_constant', 'n_constants', { x: 20, y: 70 }, {
        constantFields: [
          createDefaultConstantField('f_albedo', 'albedo', 'color3', {
            color3: [0.85, 0.85, 0.9],
          }),
          createDefaultConstantField('f_albedo_tex', 'albedo_texture', 'uint', {
            uintValue: 0,
          }),
          createDefaultConstantField('f_roughness', 'roughness', 'float', {
            scalar: 0.35,
          }),
          createDefaultConstantField('f_metallic', 'metallic', 'float', {
            scalar: 0.1,
          }),
          createDefaultConstantField('f_normal_tex', 'normal_texture', 'uint', {
            uintValue: 0,
          }),
          createDefaultConstantField('f_emissive', 'emissive_tint', 'color3', {
            color3: [0.55, 0.32, 0.98],
          }),
        ],
      }),
      createMaterialNode('sample_texture2d', 'n_sample_albedo', { x: 350, y: 90 }, {
        sampler: 'linear_repeat',
        fallbackColor: [1.0, 1.0, 1.0, 1.0],
      }),
      createMaterialNode('math_mul', 'n_albedo_mul', { x: 610, y: 30 }),
      createMaterialNode('sample_texture2d', 'n_sample_normal', { x: 350, y: 320 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.5, 0.5, 1.0, 1.0],
      }),
      createMaterialNode('util_normal_unpack', 'n_normal_unpack', { x: 610, y: 340 }, {
        strength: 1.0,
      }),
      createMaterialNode('util_fresnel', 'n_fresnel', { x: 350, y: 530 }, {
        power: 4.0,
      }),
      createMaterialNode('math_mul', 'n_emissive_mul', { x: 610, y: 520 }),
      createMaterialNode('pbr_output', 'n_output', { x: 890, y: 190 }),
    ],
    edges: [
      {
        id: 'e_albedo_c',
        source: 'n_constants',
        sourceHandle: 'f_albedo',
        target: 'n_albedo_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_albedo_tex',
        source: 'n_constants',
        sourceHandle: 'f_albedo_tex',
        target: 'n_sample_albedo',
        targetHandle: 'tex',
      },
      {
        id: 'e_albedo_t',
        source: 'n_sample_albedo',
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
        source: 'n_constants',
        sourceHandle: 'f_roughness',
        target: 'n_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_metallic_out',
        source: 'n_constants',
        sourceHandle: 'f_metallic',
        target: 'n_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_normal_tex',
        source: 'n_constants',
        sourceHandle: 'f_normal_tex',
        target: 'n_sample_normal',
        targetHandle: 'tex',
      },
      {
        id: 'e_normal_unpack',
        source: 'n_sample_normal',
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
        source: 'n_constants',
        sourceHandle: 'f_emissive',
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
