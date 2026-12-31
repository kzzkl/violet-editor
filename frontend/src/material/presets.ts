import { createMaterialNode } from './nodeRegistry';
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
      createMaterialNode('param_color3', 'p_albedo_color', { x: 40, y: 20 }, {
        paramName: 'albedo',
        color3: [0.82, 0.84, 0.88],
      }),
      createMaterialNode('param_texture2d', 'p_albedo_tex', { x: 40, y: 150 }, {
        paramName: 'albedo_texture',
        sampler: 'linear_repeat',
        fallbackColor: [1.0, 1.0, 1.0, 1.0],
      }),
      createMaterialNode('math_mul', 'p_albedo_mul', { x: 330, y: 80 }),
      createMaterialNode('param_scalar', 'p_roughness', { x: 330, y: 225 }, {
        paramName: 'roughness',
        scalar: 0.38,
      }),
      createMaterialNode('param_scalar', 'p_metallic', { x: 330, y: 335 }, {
        paramName: 'metallic',
        scalar: 0.15,
      }),
      createMaterialNode('param_texture2d', 'p_normal_tex', { x: 40, y: 400 }, {
        paramName: 'normal_texture',
        sampler: 'linear_repeat',
        fallbackColor: [0.5, 0.5, 1.0, 1.0],
      }),
      createMaterialNode('util_normal_unpack', 'p_normal_unpack', { x: 330, y: 445 }, {
        strength: 1.0,
      }),
      createMaterialNode('pbr_output', 'p_output', { x: 640, y: 210 }),
    ],
    edges: [
      {
        id: 'e_pbr_albedo_c',
        source: 'p_albedo_color',
        sourceHandle: 'out',
        target: 'p_albedo_mul',
        targetHandle: 'a',
      },
      {
        id: 'e_pbr_albedo_t',
        source: 'p_albedo_tex',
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
        source: 'p_roughness',
        sourceHandle: 'out',
        target: 'p_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_pbr_metallic',
        source: 'p_metallic',
        sourceHandle: 'out',
        target: 'p_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_pbr_normal_in',
        source: 'p_normal_tex',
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
      createMaterialNode('param_color3', 'f_base_color', { x: 40, y: 20 }, {
        paramName: 'base_albedo',
        color3: [0.12, 0.14, 0.22],
      }),
      createMaterialNode('param_scalar', 'f_roughness', { x: 40, y: 145 }, {
        paramName: 'roughness',
        scalar: 0.22,
      }),
      createMaterialNode('param_scalar', 'f_metallic', { x: 40, y: 255 }, {
        paramName: 'metallic',
        scalar: 0.78,
      }),
      createMaterialNode('input_world_normal', 'f_world_n', { x: 40, y: 375 }),
      createMaterialNode('input_view_dir', 'f_view_dir', { x: 40, y: 465 }),
      createMaterialNode('param_scalar', 'f_rim_power', { x: 40, y: 555 }, {
        paramName: 'rim_power',
        scalar: 3.4,
      }),
      createMaterialNode('util_fresnel', 'f_fresnel', { x: 320, y: 420 }, {
        power: 3.4,
      }),
      createMaterialNode('param_color3', 'f_rim_color', { x: 40, y: 685 }, {
        paramName: 'rim_color',
        color3: [0.38, 0.74, 1.0],
      }),
      createMaterialNode('param_scalar', 'f_rim_intensity', { x: 40, y: 810 }, {
        paramName: 'rim_intensity',
        scalar: 2.6,
      }),
      createMaterialNode('math_mul', 'f_rim_boost', { x: 320, y: 710 }),
      createMaterialNode('math_mul', 'f_emissive_mul', { x: 580, y: 530 }),
      createMaterialNode('pbr_output', 'f_output', { x: 840, y: 240 }),
    ],
    edges: [
      {
        id: 'e_fr_albedo',
        source: 'f_base_color',
        sourceHandle: 'out',
        target: 'f_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_fr_rough',
        source: 'f_roughness',
        sourceHandle: 'out',
        target: 'f_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_fr_metal',
        source: 'f_metallic',
        sourceHandle: 'out',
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
        source: 'f_rim_power',
        sourceHandle: 'out',
        target: 'f_fresnel',
        targetHandle: 'power',
      },
      {
        id: 'e_fr_col',
        source: 'f_rim_color',
        sourceHandle: 'out',
        target: 'f_rim_boost',
        targetHandle: 'a',
      },
      {
        id: 'e_fr_int',
        source: 'f_rim_intensity',
        sourceHandle: 'out',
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
      createMaterialNode('param_color3', 'd_albedo', { x: 40, y: 20 }, {
        paramName: 'base_albedo',
        color3: [0.3, 0.32, 0.38],
      }),
      createMaterialNode('param_scalar', 'd_roughness', { x: 40, y: 145 }, {
        paramName: 'roughness',
        scalar: 0.44,
      }),
      createMaterialNode('param_scalar', 'd_metallic', { x: 40, y: 255 }, {
        paramName: 'metallic',
        scalar: 0.28,
      }),
      createMaterialNode('param_texture2d', 'd_noise_tex', { x: 40, y: 375 }, {
        paramName: 'dissolve_noise_texture',
        sampler: 'linear_repeat',
        fallbackColor: [0.65, 0.65, 0.65, 1.0],
      }),
      createMaterialNode('util_split', 'd_mask_split', { x: 310, y: 375 }, {
        swizzle: 'xxx',
      }),
      createMaterialNode('param_scalar', 'd_threshold', { x: 40, y: 580 }, {
        paramName: 'dissolve_threshold',
        scalar: 0.42,
      }),
      createMaterialNode('param_scalar', 'd_edge_width', { x: 40, y: 695 }, {
        paramName: 'edge_width',
        scalar: 0.08,
      }),
      createMaterialNode('custom_hlsl', 'd_opacity_hlsl', { x: 590, y: 340 }, {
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
      createMaterialNode('custom_hlsl', 'd_edge_hlsl', { x: 590, y: 590 }, {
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
      createMaterialNode('param_color3', 'd_edge_color', { x: 310, y: 740 }, {
        paramName: 'edge_color',
        color3: [1.0, 0.42, 0.08],
      }),
      createMaterialNode('param_scalar', 'd_edge_intensity', { x: 310, y: 865 }, {
        paramName: 'edge_intensity',
        scalar: 3.6,
      }),
      createMaterialNode('math_mul', 'd_edge_tint', { x: 600, y: 830 }),
      createMaterialNode('math_mul', 'd_emissive_mul', { x: 870, y: 660 }),
      createMaterialNode('pbr_output', 'd_output', { x: 1120, y: 240 }),
    ],
    edges: [
      {
        id: 'e_dis_albedo',
        source: 'd_albedo',
        sourceHandle: 'out',
        target: 'd_output',
        targetHandle: 'albedo',
      },
      {
        id: 'e_dis_rough',
        source: 'd_roughness',
        sourceHandle: 'out',
        target: 'd_output',
        targetHandle: 'roughness',
      },
      {
        id: 'e_dis_metal',
        source: 'd_metallic',
        sourceHandle: 'out',
        target: 'd_output',
        targetHandle: 'metallic',
      },
      {
        id: 'e_dis_noise',
        source: 'd_noise_tex',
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
        source: 'd_threshold',
        sourceHandle: 'out',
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
        source: 'd_threshold',
        sourceHandle: 'out',
        target: 'd_edge_hlsl',
        targetHandle: 'b',
      },
      {
        id: 'e_dis_ed_w',
        source: 'd_edge_width',
        sourceHandle: 'out',
        target: 'd_edge_hlsl',
        targetHandle: 'c',
      },
      {
        id: 'e_dis_tint_a',
        source: 'd_edge_color',
        sourceHandle: 'out',
        target: 'd_edge_tint',
        targetHandle: 'a',
      },
      {
        id: 'e_dis_tint_b',
        source: 'd_edge_intensity',
        sourceHandle: 'out',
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
      createMaterialNode('input_world_pos', 't_world_pos', { x: 20, y: 40 }),
      createMaterialNode('param_scalar', 't_scale', { x: 20, y: 135 }, {
        paramName: 'world_scale',
        scalar: 1.5,
      }),
      createMaterialNode('math_mul', 't_scaled_pos', { x: 270, y: 70 }),
      createMaterialNode('util_split', 't_uv_xz', { x: 520, y: 20 }, {
        swizzle: 'xz',
      }),
      createMaterialNode('util_split', 't_uv_yz', { x: 520, y: 245 }, {
        swizzle: 'yz',
      }),
      createMaterialNode('param_texture2d', 't_detail_tex', { x: 270, y: 260 }, {
        paramName: 'detail_texture',
        sampler: 'linear_repeat',
        fallbackColor: [0.92, 0.94, 0.98, 1.0],
      }),
      createMaterialNode('sample_texture2d', 't_sample_yz', { x: 800, y: 20 }, {
        sampler: 'linear_repeat',
      }),
      createMaterialNode('sample_texture2d', 't_sample_xz', { x: 800, y: 185 }, {
        sampler: 'linear_repeat',
      }),
      createMaterialNode('sample_texture2d', 't_sample_xy', { x: 800, y: 350 }, {
        sampler: 'linear_repeat',
      }),
      createMaterialNode('input_world_normal', 't_world_n', { x: 20, y: 500 }),
      createMaterialNode('param_scalar', 't_sharpness', { x: 20, y: 595 }, {
        paramName: 'blend_sharpness',
        scalar: 4.0,
      }),
      createMaterialNode('custom_hlsl', 't_weights_hlsl', { x: 280, y: 510 }, {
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
      createMaterialNode('util_split', 't_weights_split', { x: 560, y: 530 }, {
        swizzle: 'xyz',
      }),
      createMaterialNode('math_mul', 't_mul_x', { x: 1080, y: 50 }),
      createMaterialNode('math_mul', 't_mul_y', { x: 1080, y: 200 }),
      createMaterialNode('math_mul', 't_mul_z', { x: 1080, y: 350 }),
      createMaterialNode('math_add', 't_add_xy', { x: 1320, y: 120 }),
      createMaterialNode('math_add', 't_blend', { x: 1540, y: 200 }),
      createMaterialNode('param_color3', 't_tint', { x: 1320, y: 330 }, {
        paramName: 'albedo_tint',
        color3: [0.76, 0.82, 0.88],
      }),
      createMaterialNode('math_mul', 't_albedo_out', { x: 1780, y: 180 }),
      createMaterialNode('util_split', 't_rough_mask', { x: 1780, y: 340 }, {
        swizzle: 'xxx',
      }),
      createMaterialNode('math_lerp', 't_rough_lerp', { x: 2030, y: 350 }, {
        a: 0.25,
        b: 0.78,
        t: 0.5,
      }),
      createMaterialNode('param_scalar', 't_metallic', { x: 1780, y: 560 }, {
        paramName: 'metallic',
        scalar: 0.08,
      }),
      createMaterialNode('pbr_output', 't_output', { x: 2280, y: 220 }),
    ],
    edges: [
      { id: 'e_tri_pos', source: 't_world_pos', sourceHandle: 'out', target: 't_scaled_pos', targetHandle: 'a' },
      { id: 'e_tri_scale', source: 't_scale', sourceHandle: 'out', target: 't_scaled_pos', targetHandle: 'b' },
      { id: 'e_tri_s1', source: 't_scaled_pos', sourceHandle: 'out', target: 't_uv_xz', targetHandle: 'in' },
      { id: 'e_tri_s2', source: 't_scaled_pos', sourceHandle: 'out', target: 't_uv_yz', targetHandle: 'in' },
      { id: 'e_tri_tex_yz', source: 't_detail_tex', sourceHandle: 'tex', target: 't_sample_yz', targetHandle: 'tex' },
      { id: 'e_tri_uv_yz', source: 't_uv_yz', sourceHandle: 'swizzle', target: 't_sample_yz', targetHandle: 'uv' },
      { id: 'e_tri_tex_xz', source: 't_detail_tex', sourceHandle: 'tex', target: 't_sample_xz', targetHandle: 'tex' },
      { id: 'e_tri_uv_xz', source: 't_uv_xz', sourceHandle: 'swizzle', target: 't_sample_xz', targetHandle: 'uv' },
      { id: 'e_tri_tex_xy', source: 't_detail_tex', sourceHandle: 'tex', target: 't_sample_xy', targetHandle: 'tex' },
      { id: 'e_tri_uv_xy', source: 't_uv_xz', sourceHandle: 'xy', target: 't_sample_xy', targetHandle: 'uv' },
      { id: 'e_tri_wn', source: 't_world_n', sourceHandle: 'out', target: 't_weights_hlsl', targetHandle: 'a' },
      { id: 'e_tri_sh', source: 't_sharpness', sourceHandle: 'out', target: 't_weights_hlsl', targetHandle: 'b' },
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
      { id: 'e_tri_alb', source: 't_tint', sourceHandle: 'out', target: 't_albedo_out', targetHandle: 'b' },
      { id: 'e_tri_al_out', source: 't_albedo_out', sourceHandle: 'out', target: 't_output', targetHandle: 'albedo' },
      { id: 'e_tri_rm', source: 't_blend', sourceHandle: 'out', target: 't_rough_mask', targetHandle: 'in' },
      { id: 'e_tri_rt', source: 't_rough_mask', sourceHandle: 'x', target: 't_rough_lerp', targetHandle: 't' },
      { id: 'e_tri_r_out', source: 't_rough_lerp', sourceHandle: 'out', target: 't_output', targetHandle: 'roughness' },
      { id: 'e_tri_m_out', source: 't_metallic', sourceHandle: 'out', target: 't_output', targetHandle: 'metallic' },
    ],
  };
}

export const MATERIAL_PRESETS: ReadonlyArray<MaterialPreset> = [
  {
    id: 'standard_pbr',
    label: 'Standard PBR',
    description: 'Albedo color + texture, roughness, metallic, and tangent-space normal map.',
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
