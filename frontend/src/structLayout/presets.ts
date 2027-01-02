import type { StructPreset } from './types';

export const STRUCT_PRESETS: readonly StructPreset[] = [
  {
    id: 'pbr_material_constant',
    label: 'Violet PBR Material (48B)',
    structName: 'pbr_material_constant',
    description:
      'Exact Violet Engine pbr_material_constant (pbr_material.hpp): 48 bytes tightly packed with zero padding waste across ByteAddressBuffer, cbuffer, and C++20.',
    recommendedLeft: 'hlsl_byte_address',
    recommendedRight: 'cpp_msvc',
    fields: [
      { id: 'pbr_albedo', name: 'albedo', type: 'float3' },
      { id: 'pbr_albedo_tex', name: 'albedo_texture', type: 'uint' },
      { id: 'pbr_roughness', name: 'roughness', type: 'float' },
      { id: 'pbr_rm_tex', name: 'roughness_metallic_texture', type: 'uint' },
      { id: 'pbr_metallic', name: 'metallic', type: 'float' },
      { id: 'pbr_normal_tex', name: 'normal_texture', type: 'uint' },
      { id: 'pbr_emissive', name: 'emissive', type: 'float3' },
      { id: 'pbr_emissive_tex', name: 'emissive_texture', type: 'uint' },
    ],
  },
  {
    id: 'unlit_material_constant',
    label: 'Violet Unlit Material (12B)',
    structName: 'unlit_material_constant',
    description:
      'Minimal Violet Engine unlit material constant (vec3f albedo). Zero waste in ByteAddressBuffer vs C++ (12B), while cbuffer pads to 16B.',
    recommendedLeft: 'hlsl_byte_address',
    recommendedRight: 'cpp_msvc',
    fields: [{ id: 'unlit_albedo', name: 'albedo', type: 'float3' }],
  },
  {
    id: 'unpacked_pbr_example',
    label: 'Unpacked PBR (Mismatch Demo)',
    structName: 'unpacked_pbr_constant',
    description:
      'Poorly ordered PBR constant struct with back-to-back float3 fields causing 16B wasted padding and HLSL cbuffer ↔ C++ offset mismatches. Test Auto-Pack here!',
    recommendedLeft: 'hlsl_cbuffer',
    recommendedRight: 'cpp_msvc',
    fields: [
      { id: 'unpacked_albedo', name: 'albedo', type: 'float3' },
      { id: 'unpacked_emissive', name: 'emissive', type: 'float3' },
      { id: 'unpacked_roughness', name: 'roughness', type: 'float' },
      { id: 'unpacked_metallic', name: 'metallic', type: 'float' },
      { id: 'unpacked_albedo_tex', name: 'albedo_texture', type: 'uint' },
      { id: 'unpacked_rm_tex', name: 'roughness_metallic_texture', type: 'uint' },
      { id: 'unpacked_normal_tex', name: 'normal_texture', type: 'uint' },
      { id: 'unpacked_emissive_tex', name: 'emissive_texture', type: 'uint' },
    ],
  },
  {
    id: 'camera_cbuffer',
    label: 'Camera Constant Buffer (224B)',
    structName: 'camera_cbuffer',
    description:
      'Standard camera uniform cbuffer with view/projection matrices, world position, depth planes, viewport resolution, and elapsed time.',
    recommendedLeft: 'hlsl_cbuffer',
    recommendedRight: 'cpp_msvc',
    fields: [
      { id: 'cam_v', name: 'matrix_v', type: 'float4x4' },
      { id: 'cam_p', name: 'matrix_p', type: 'float4x4' },
      { id: 'cam_vp', name: 'matrix_vp', type: 'float4x4' },
      { id: 'cam_pos', name: 'position', type: 'float3' },
      { id: 'cam_near', name: 'near_z', type: 'float' },
      { id: 'cam_far', name: 'far_z', type: 'float' },
      { id: 'cam_res', name: 'resolution', type: 'float2' },
      { id: 'cam_time', name: 'time', type: 'float' },
    ],
  },
];

export function getStructPresetById(id: string): StructPreset | undefined {
  return STRUCT_PRESETS.find((preset) => preset.id === id);
}

export function clonePresetFields(preset: StructPreset) {
  return preset.fields.map((field) => ({ ...field }));
}
