import { createDefaultConstantField, createMaterialNode } from './nodeRegistry';
import type { MaterialGraph } from './types';

export type MaterialPresetId =
  | 'standard_pbr'
  | 'emissive_fresnel_rim'
  | 'alpha_cutoff_dissolve'
  | 'triplanar_detail';

export interface MaterialPreset {
  id: MaterialPresetId;
  label: string;
  description: string;
  createGraph: () => MaterialGraph;
}

export function createStandardPbrPreset(): MaterialGraph {
  return {
    materialName: 'standard_pbr_material',
    nodes: [
      createMaterialNode('material_constant', 'p_constants', { x: 20, y: 90 }, {
        constantFields: [
          createDefaultConstantField('f_albedo', 'albedo', 'color3', {
            color3: [0.82, 0.84, 0.88],
          }),
          createDefaultConstantField('f_albedo_tex', 'albedo_texture', 'uint', {
            uintValue: 0,
          }),
          createDefaultConstantField('f_roughness', 'roughness', 'float', {
            scalar: 0.38,
          }),
          createDefaultConstantField('f_metallic', 'metallic', 'float', {
            scalar: 0.15,
          }),
          createDefaultConstantField('f_normal_tex', 'normal_texture', 'uint', {
            uintValue: 0,
          }),
        ],
      }),
      createMaterialNode('sample_texture2d', 'p_sample_albedo', { x: 350, y: 110 }, {
        sampler: 'linear_repeat',
        fallbackColor: [1.0, 1.0, 1.0, 1.0],
      }),
      createMaterialNode('math_mul', 'p_albedo_mul', { x: 610, y: 50 }),
      createMaterialNode('sample_texture2d', 'p_sample_normal', { x: 350, y: 340 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.5, 0.5, 1.0, 1.0],
      }),
      createMaterialNode('util_normal_unpack', 'p_normal_unpack', { x: 610, y: 350 }, {
        strength: 1.0,
      }),
      createMaterialNode('pbr_output', 'p_output', { x: 890, y: 180 }),
    ],
    edges: [
      {
        id: 'e_pbr_albedo_c',
        source: 'p_constants',
        sourceHandle: 'f_albedo',
        target: 'p_albedo_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_pbr_albedo_tex',
        source: 'p_constants',
        sourceHandle: 'f_albedo_tex',
        target: 'p_sample_albedo',
        targetHandle: 'tex',
      },
      {
        id: 'e_pbr_albedo_t',
        source: 'p_sample_albedo',
        sourceHandle: 'rgb',
        target: 'p_albedo_mul',
        targetHandle: 'b',
      },
      {
        id: 'e_pbr_albedo_out',
        source: 'p_albedo_mul',
        sourceHandle: 'out',
        target: 'p_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_pbr_roughness',
        source: 'p_constants',
        sourceHandle: 'f_roughness',
        target: 'p_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_pbr_metallic',
        source: 'p_constants',
        sourceHandle: 'f_metallic',
        target: 'p_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_pbr_normal_tex',
        source: 'p_constants',
        sourceHandle: 'f_normal_tex',
        target: 'p_sample_normal',
        targetHandle: 'tex',
      },
      {
        id: 'e_pbr_normal_in',
        source: 'p_sample_normal',
        sourceHandle: 'rgb',
        target: 'p_normal_unpack',
        targetHandle: 'packed',
      },
      {
        id: 'e_pbr_normal_out',
        source: 'p_normal_unpack',
        sourceHandle: 'out',
        target: 'p_output',
        targetHandle: 'normal_ts',
      },
    ],
  };
}

export function createEmissiveFresnelRimPreset(): MaterialGraph {
  return {
    materialName: 'emissive_fresnel_rim',
    nodes: [
      createMaterialNode('material_constant', 'f_constants', { x: 20, y: 60 }, {
        constantFields: [
          createDefaultConstantField('f_base_color', 'base_albedo', 'color3', {
            color3: [0.12, 0.14, 0.22],
          }),
          createDefaultConstantField('f_roughness', 'roughness', 'float', {
            scalar: 0.22,
          }),
          createDefaultConstantField('f_metallic', 'metallic', 'float', {
            scalar: 0.78,
          }),
          createDefaultConstantField('f_rim_power', 'rim_power', 'float', {
            scalar: 3.4,
          }),
          createDefaultConstantField('f_rim_color', 'rim_color', 'color3', {
            color3: [0.38, 0.74, 1.0],
          }),
          createDefaultConstantField('f_rim_intensity', 'rim_intensity', 'float', {
            scalar: 2.6,
          }),
        ],
      }),
      createMaterialNode('input_world_normal', 'f_world_n', { x: 350, y: 260 }),
      createMaterialNode('input_view_dir', 'f_view_dir', { x: 350, y: 350 }),
      createMaterialNode('util_fresnel', 'f_fresnel', { x: 610, y: 310 }, {
        power: 3.4,
      }),
      createMaterialNode('math_mul', 'f_rim_boost', { x: 350, y: 490 }),
      createMaterialNode('math_mul', 'f_emissive_mul', { x: 610, y: 490 }),
      createMaterialNode('pbr_output', 'f_output', { x: 890, y: 170 }),
    ],
    edges: [
      {
        id: 'e_fr_albedo',
        source: 'f_constants',
        sourceHandle: 'f_base_color',
        target: 'f_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_fr_rough',
        source: 'f_constants',
        sourceHandle: 'f_roughness',
        target: 'f_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_fr_metal',
        source: 'f_constants',
        sourceHandle: 'f_metallic',
        target: 'f_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_fr_n',
        source: 'f_world_n',
        sourceHandle: 'out',
        target: 'f_fresnel',
        targetHandle: 'normal',
      },
      {
        id: 'e_fr_v',
        source: 'f_view_dir',
        sourceHandle: 'out',
        target: 'f_fresnel',
        targetHandle: 'view_dir',
      },
      {
        id: 'e_fr_pow',
        source: 'f_constants',
        sourceHandle: 'f_rim_power',
        target: 'f_fresnel',
        targetHandle: 'power',
      },
      {
        id: 'e_fr_col',
        source: 'f_constants',
        sourceHandle: 'f_rim_color',
        target: 'f_rim_boost',
        targetHandle: 'a',
      },
      {
        id: 'e_fr_int',
        source: 'f_constants',
        sourceHandle: 'f_rim_intensity',
        target: 'f_rim_boost',
        targetHandle: 'b',
      },
      {
        id: 'e_fr_em_a',
        source: 'f_fresnel',
        sourceHandle: 'out',
        target: 'f_emissive_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_fr_em_b',
        source: 'f_rim_boost',
        sourceHandle: 'out',
        target: 'f_emissive_mul',
        targetHandle: 'b',
      },
      {
        id: 'e_fr_em_out',
        source: 'f_emissive_mul',
        sourceHandle: 'out',
        target: 'f_output',
        targetHandle: 'emissive',
      },
    ],
  };
}

export function createAlphaCutoffDissolvePreset(): MaterialGraph {
  return {
    materialName: 'alpha_cutoff_dissolve',
    nodes: [
      createMaterialNode('material_constant', 'd_constants', { x: 20, y: 40 }, {
        constantFields: [
          createDefaultConstantField('f_albedo', 'base_albedo', 'color3', {
            color3: [0.3, 0.32, 0.38],
          }),
          createDefaultConstantField('f_roughness', 'roughness', 'float', {
            scalar: 0.44,
          }),
          createDefaultConstantField('f_metallic', 'metallic', 'float', {
            scalar: 0.28,
          }),
          createDefaultConstantField('f_noise_tex', 'dissolve_noise_texture', 'uint', {
            uintValue: 0,
          }),
          createDefaultConstantField('f_threshold', 'dissolve_threshold', 'float', {
            scalar: 0.42,
          }),
          createDefaultConstantField('f_edge_width', 'edge_width', 'float', {
            scalar: 0.08,
          }),
          createDefaultConstantField('f_edge_color', 'edge_color', 'color3', {
            color3: [1.0, 0.42, 0.08],
          }),
          createDefaultConstantField('f_edge_intensity', 'edge_intensity', 'float', {
            scalar: 3.6,
          }),
        ],
      }),
      createMaterialNode('sample_texture2d', 'd_sample_noise', { x: 350, y: 260 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.65, 0.65, 0.65, 1.0],
      }),
      createMaterialNode('util_split', 'd_mask_split', { x: 600, y: 250 }, {
        swizzle: 'xxx',
      }),
      createMaterialNode('custom_hlsl', 'd_opacity_hlsl', { x: 870, y: 220 }, {
        customFnName: 'dissolve_opacity',
        customOutputType: 'float',
        customInputs: [
          { id: 'a', name: 'mask', type: 'float' },
          { id: 'b', name: 'threshold', type: 'float' },
          { id: 'c', name: 'c', type: 'float' },
          { id: 'd', name: 'd', type: 'float' },
        ],
        customCode: 'step(threshold, mask)',
      }),
      createMaterialNode('custom_hlsl', 'd_edge_hlsl', { x: 870, y: 470 }, {
        customFnName: 'dissolve_edge',
        customOutputType: 'float',
        customInputs: [
          { id: 'a', name: 'mask', type: 'float' },
          { id: 'b', name: 'threshold', type: 'float' },
          { id: 'c', name: 'edge_w', type: 'float' },
          { id: 'd', name: 'd', type: 'float' },
        ],
        customCode:
          'step(threshold, mask) * (1.0 - smoothstep(threshold, threshold + max(edge_w, 0.001), mask))',
      }),
      createMaterialNode('math_mul', 'd_edge_tint', { x: 600, y: 650 }),
      createMaterialNode('math_mul', 'd_emissive_mul', { x: 1190, y: 540 }),
      createMaterialNode('pbr_output', 'd_output', { x: 1450, y: 210 }),
    ],
    edges: [
      {
        id: 'e_dis_albedo',
        source: 'd_constants',
        sourceHandle: 'f_albedo',
        target: 'd_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_dis_rough',
        source: 'd_constants',
        sourceHandle: 'f_roughness',
        target: 'd_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_dis_metal',
        source: 'd_constants',
        sourceHandle: 'f_metallic',
        target: 'd_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_dis_noise_tex',
        source: 'd_constants',
        sourceHandle: 'f_noise_tex',
        target: 'd_sample_noise',
        targetHandle: 'tex',
      },
      {
        id: 'e_dis_noise',
        source: 'd_sample_noise',
        sourceHandle: 'rgb',
        target: 'd_mask_split',
        targetHandle: 'in',
      },
      {
        id: 'e_dis_op_m',
        source: 'd_mask_split',
        sourceHandle: 'x',
        target: 'd_opacity_hlsl',
        targetHandle: 'a',
      },
      {
        id: 'e_dis_op_t',
        source: 'd_constants',
        sourceHandle: 'f_threshold',
        target: 'd_opacity_hlsl',
        targetHandle: 'b',
      },
      {
        id: 'e_dis_op_out',
        source: 'd_opacity_hlsl',
        sourceHandle: 'out',
        target: 'd_output',
        targetHandle: 'opacity',
      },
      {
        id: 'e_dis_ed_m',
        source: 'd_mask_split',
        sourceHandle: 'x',
        target: 'd_edge_hlsl',
        targetHandle: 'a',
      },
      {
        id: 'e_dis_ed_t',
        source: 'd_constants',
        sourceHandle: 'f_threshold',
        target: 'd_edge_hlsl',
        targetHandle: 'b',
      },
      {
        id: 'e_dis_ed_w',
        source: 'd_constants',
        sourceHandle: 'f_edge_width',
        target: 'd_edge_hlsl',
        targetHandle: 'c',
      },
      {
        id: 'e_dis_tint_a',
        source: 'd_constants',
        sourceHandle: 'f_edge_color',
        target: 'd_edge_tint',
        targetHandle: 'a',
      },
      {
        id: 'e_dis_tint_b',
        source: 'd_constants',
        sourceHandle: 'f_edge_intensity',
        target: 'd_edge_tint',
        targetHandle: 'b',
      },
      {
        id: 'e_dis_em_a',
        source: 'd_edge_hlsl',
        sourceHandle: 'out',
        target: 'd_emissive_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_dis_em_b',
        source: 'd_edge_tint',
        sourceHandle: 'out',
        target: 'd_emissive_mul',
        targetHandle: 'b',
      },
      {
        id: 'e_dis_em_out',
        source: 'd_emissive_mul',
        sourceHandle: 'out',
        target: 'd_output',
        targetHandle: 'emissive',
      },
    ],
  };
}

export function createTriplanarDetailPreset(): MaterialGraph {
  return {
    materialName: 'triplanar_detail',
    nodes: [
      createMaterialNode('material_constant', 't_constants', { x: 20, y: 120 }, {
        constantFields: [
          createDefaultConstantField('f_scale', 'world_scale', 'float', {
            scalar: 1.5,
          }),
          createDefaultConstantField('f_detail_tex', 'detail_texture', 'uint', {
            uintValue: 0,
          }),
          createDefaultConstantField('f_sharpness', 'blend_sharpness', 'float', {
            scalar: 4.0,
          }),
          createDefaultConstantField('f_tint', 'albedo_tint', 'color3', {
            color3: [0.76, 0.82, 0.88],
          }),
          createDefaultConstantField('f_metallic', 'metallic', 'float', {
            scalar: 0.08,
          }),
        ],
      }),
      createMaterialNode('input_world_pos', 't_world_pos', { x: 350, y: 20 }),
      createMaterialNode('math_mul', 't_scaled_pos', { x: 600, y: 50 }),
      createMaterialNode('util_split', 't_uv_xz', { x: 840, y: 10 }, {
        swizzle: 'xz',
      }),
      createMaterialNode('util_split', 't_uv_yz', { x: 840, y: 230 }, {
        swizzle: 'yz',
      }),
      createMaterialNode('sample_texture2d', 't_sample_yz', { x: 1120, y: 20 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.92, 0.94, 0.98, 1.0],
      }),
      createMaterialNode('sample_texture2d', 't_sample_xz', { x: 1120, y: 185 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.92, 0.94, 0.98, 1.0],
      }),
      createMaterialNode('sample_texture2d', 't_sample_xy', { x: 1120, y: 350 }, {
        sampler: 'linear_repeat',
        fallbackColor: [0.92, 0.94, 0.98, 1.0],
      }),
      createMaterialNode('input_world_normal', 't_world_n', { x: 350, y: 490 }),
      createMaterialNode('custom_hlsl', 't_weights_hlsl', { x: 600, y: 490 }, {
        customFnName: 'triplanar_weights',
        customOutputType: 'float3',
        customInputs: [
          { id: 'a', name: 'world_n', type: 'float3' },
          { id: 'b', name: 'sharpness', type: 'float' },
          { id: 'c', name: 'c', type: 'float' },
          { id: 'd', name: 'd', type: 'float' },
        ],
        customCode:
          'float3 w = pow(max(abs(world_n), float3(1e-4, 1e-4, 1e-4)), float3(sharpness, sharpness, sharpness));\nreturn w / max(w.x + w.y + w.z, 1e-4);',
      }),
      createMaterialNode('util_split', 't_weights_split', { x: 900, y: 510 }, {
        swizzle: 'xyz',
      }),
      createMaterialNode('math_mul', 't_mul_x', { x: 1390, y: 50 }),
      createMaterialNode('math_mul', 't_mul_y', { x: 1390, y: 200 }),
      createMaterialNode('math_mul', 't_mul_z', { x: 1390, y: 350 }),
      createMaterialNode('math_add', 't_add_xy', { x: 1630, y: 120 }),
      createMaterialNode('math_add', 't_blend', { x: 1850, y: 200 }),
      createMaterialNode('math_mul', 't_albedo_out', { x: 2090, y: 180 }),
      createMaterialNode('util_split', 't_rough_mask', { x: 2090, y: 340 }, {
        swizzle: 'xxx',
      }),
      createMaterialNode('math_lerp', 't_rough_lerp', { x: 2340, y: 350 }, {
        a: 0.25,
        b: 0.78,
        t: 0.5,
      }),
      createMaterialNode('pbr_output', 't_output', { x: 2590, y: 220 }),
    ],
    edges: [
      { id: 'e_tri_pos', source: 't_world_pos', sourceHandle: 'out', target: 't_scaled_pos', targetHandle: 'a' },
      { id: 'e_tri_scale', source: 't_constants', sourceHandle: 'f_scale', target: 't_scaled_pos', targetHandle: 'b' },
      { id: 'e_tri_s1', source: 't_scaled_pos', sourceHandle: 'out', target: 't_uv_xz', targetHandle: 'in' },
      { id: 'e_tri_s2', source: 't_scaled_pos', sourceHandle: 'out', target: 't_uv_yz', targetHandle: 'in' },
      { id: 'e_tri_tex_yz', source: 't_constants', sourceHandle: 'f_detail_tex', target: 't_sample_yz', targetHandle: 'tex' },
      { id: 'e_tri_uv_yz', source: 't_uv_yz', sourceHandle: 'swizzle', target: 't_sample_yz', targetHandle: 'uv' },
      { id: 'e_tri_tex_xz', source: 't_constants', sourceHandle: 'f_detail_tex', target: 't_sample_xz', targetHandle: 'tex' },
      { id: 'e_tri_uv_xz', source: 't_uv_xz', sourceHandle: 'swizzle', target: 't_sample_xz', targetHandle: 'uv' },
      { id: 'e_tri_tex_xy', source: 't_constants', sourceHandle: 'f_detail_tex', target: 't_sample_xy', targetHandle: 'tex' },
      { id: 'e_tri_uv_xy', source: 't_uv_xz', sourceHandle: 'xy', target: 't_sample_xy', targetHandle: 'uv' },
      { id: 'e_tri_wn', source: 't_world_n', sourceHandle: 'out', target: 't_weights_hlsl', targetHandle: 'a' },
      { id: 'e_tri_sh', source: 't_constants', sourceHandle: 'f_sharpness', target: 't_weights_hlsl', targetHandle: 'b' },
      { id: 'e_tri_wsp', source: 't_weights_hlsl', sourceHandle: 'out', target: 't_weights_split', targetHandle: 'in' },
      { id: 'e_tri_mx_a', source: 't_sample_yz', sourceHandle: 'rgb', target: 't_mul_x', targetHandle: 'a' },
      { id: 'e_tri_mx_b', source: 't_weights_split', sourceHandle: 'x', target: 't_mul_x', targetHandle: 'b' },
      { id: 'e_tri_my_a', source: 't_sample_xz', sourceHandle: 'rgb', target: 't_mul_y', targetHandle: 'a' },
      { id: 'e_tri_my_b', source: 't_weights_split', sourceHandle: 'y', target: 't_mul_y', targetHandle: 'b' },
      { id: 'e_tri_mz_a', source: 't_sample_xy', sourceHandle: 'rgb', target: 't_mul_z', targetHandle: 'a' },
      { id: 'e_tri_mz_b', source: 't_weights_split', sourceHandle: 'z', target: 't_mul_z', targetHandle: 'b' },
      { id: 'e_tri_ax', source: 't_mul_x', sourceHandle: 'out', target: 't_add_xy', targetHandle: 'a' },
      { id: 'e_tri_ay', source: 't_mul_y', sourceHandle: 'out', target: 't_add_xy', targetHandle: 'b' },
      { id: 'e_tri_ba', source: 't_add_xy', sourceHandle: 'out', target: 't_blend', targetHandle: 'a' },
      { id: 'e_tri_bb', source: 't_mul_z', sourceHandle: 'out', target: 't_blend', targetHandle: 'b' },
      { id: 'e_tri_ala', source: 't_blend', sourceHandle: 'out', target: 't_albedo_out', targetHandle: 'a' },
      { id: 'e_tri_alb', source: 't_constants', sourceHandle: 'f_tint', target: 't_albedo_out', targetHandle: 'b' },
      { id: 'e_tri_al_out', source: 't_albedo_out', sourceHandle: 'out', target: 't_output', targetHandle: 'albedo' },
      { id: 'e_tri_rm', source: 't_blend', sourceHandle: 'out', target: 't_rough_mask', targetHandle: 'in' },
      { id: 'e_tri_rt', source: 't_rough_mask', sourceHandle: 'x', target: 't_rough_lerp', targetHandle: 't' },
      { id: 'e_tri_r_out', source: 't_rough_lerp', sourceHandle: 'out', target: 't_output', targetHandle: 'roughness' },
      { id: 'e_tri_m_out', source: 't_constants', sourceHandle: 'f_metallic', target: 't_output', targetHandle: 'metallic' },
    ],
  };
}

export const MATERIAL_PRESETS: ReadonlyArray<MaterialPreset> = [
  {
    id: 'standard_pbr',
    label: 'Standard PBR',
    description: 'Albedo color + bindless texture, roughness, metallic, and tangent-space normal map.',
    createGraph: createStandardPbrPreset,
  },
  {
    id: 'emissive_fresnel_rim',
    label: 'Emissive Fresnel Rim',
    description: 'Sleek metallic body with customizable Fresnel grazing-angle rim glow.',
    createGraph: createEmissiveFresnelRimPreset,
  },
  {
    id: 'alpha_cutoff_dissolve',
    label: 'Alpha Cutoff Dissolve',
    description: 'Noise-masked dissolve opacity with molten glowing burn edge via Custom HLSL.',
    createGraph: createAlphaCutoffDissolvePreset,
  },
  {
    id: 'triplanar_detail',
    label: 'Triplanar Detail',
    description: 'World-space XY/XZ/YZ triplanar detail blending driving albedo and roughness.',
    createGraph: createTriplanarDetailPreset,
  },
];

export function getMaterialPreset(id: MaterialPresetId): MaterialPreset {
  const found = MATERIAL_PRESETS.find((p) => p.id === id);
  return found ?? MATERIAL_PRESETS[0];
}
