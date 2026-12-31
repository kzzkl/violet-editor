import { describe, expect, it, vi } from 'vitest';
import {
  computeStructLayout,
  consumePendingStructLayoutInspect,
  generateCppStruct,
  generateHlslStruct,
  generateStaticAsserts,
  getStructPresetById,
  parseStructFields,
  publishStructLayoutInspect,
  subscribeStructLayoutInspect,
} from '../index';

describe('structLayout/parser', () => {
  it('parses HLSL struct/cbuffer snippets including comments, semantics, arrays, and nested blocks', () => {
    const hlsl = `
      // Violet PBR shader snippet
      struct custom_pbr_material
      {
          struct varying
          {
              float4 position_cs : SV_POSITION;
          };

          float3 albedo; // offset 0
          uint albedo_texture; /* bindless index */
          float weights[4];
          float4x4 transform : packoffset(c2);

          varying evaluate_varying(material_context context)
          {
              varying v;
              return v;
          }
      };
    `;

    const result = parseStructFields(hlsl);
    expect(result.ok).toBe(true);
    expect(result.detectedLanguage).toBe('hlsl');
    expect(result.structName).toBe('custom_pbr_material');
    expect(result.fields).toEqual([
      { id: 'parsed_0', name: 'albedo', type: 'float3', arrayLength: undefined, alignAs16: undefined },
      { id: 'parsed_1', name: 'albedo_texture', type: 'uint', arrayLength: undefined, alignAs16: undefined },
      { id: 'parsed_2', name: 'weights', type: 'float', arrayLength: 4, alignAs16: undefined },
      { id: 'parsed_3', name: 'transform', type: 'float4x4', arrayLength: undefined, alignAs16: undefined },
    ]);
    // Nested varying struct + evaluate_varying method skipped cleanly with a warning.
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('parses Violet C++20 struct snippets with violet::vec3f, std::uint32_t, alignas(16), brace initializers, and std::array', () => {
    const cpp = `
      #pragma once
      #include "math/types.hpp"
      #include <cstdint>

      namespace violet
      {
      struct pbr_material_constant
      {
          violet::vec3f albedo{1.0f, 1.0f, 1.0f};
          std::uint32_t albedo_texture{0u};
          alignas(16) violet::vec3f emissive{0.0f, 0.0f, 0.0f};
          std::array<violet::vec4f, 4> cascade_planes{};
          float roughness = 0.5f, metallic = 0.0f;
          static_assert(sizeof(float) == 4);
      };
      }
    `;

    const result = parseStructFields(cpp);
    expect(result.ok).toBe(true);
    expect(result.detectedLanguage).toBe('cpp');
    expect(result.structName).toBe('pbr_material_constant');
    expect(result.fields).toEqual([
      { id: 'parsed_0', name: 'albedo', type: 'float3', arrayLength: undefined, alignAs16: undefined },
      { id: 'parsed_1', name: 'albedo_texture', type: 'uint', arrayLength: undefined, alignAs16: undefined },
      { id: 'parsed_2', name: 'emissive', type: 'float3', arrayLength: undefined, alignAs16: true },
      { id: 'parsed_3', name: 'cascade_planes', type: 'float4', arrayLength: 4, alignAs16: undefined },
      { id: 'parsed_4', name: 'roughness', type: 'float', arrayLength: undefined, alignAs16: undefined },
      { id: 'parsed_5', name: 'metallic', type: 'float', arrayLength: undefined, alignAs16: undefined },
    ]);
  });

  it('returns clear error on empty or non-struct input', () => {
    const empty = parseStructFields('   ');
    expect(empty.ok).toBe(false);
    expect(empty.errors.length).toBeGreaterThan(0);

    const invalid = parseStructFields('hello world without types');
    expect(invalid.ok).toBe(false);
    expect(invalid.fields).toEqual([]);
  });
});

describe('structLayout/codegen', () => {
  it('generates synchronized HLSL and C++20 structs with exact offset comments and static_assert guards', () => {
    const preset = getStructPresetById('pbr_material_constant')!;

    const hlsl = generateHlslStruct(preset.structName, preset.fields, 'hlsl_byte_address');
    expect(hlsl).toContain('struct pbr_material_constant');
    expect(hlsl).toContain('float3 albedo; // offset: 0, size: 12');
    expect(hlsl).toContain('uint albedo_texture; // offset: 12, size: 4');
    expect(hlsl).toContain('float3 emissive; // offset: 32, size: 12');
    expect(hlsl).toContain('uint emissive_texture; // offset: 44, size: 4');

    const cpp = generateCppStruct(preset.structName, preset.fields, {
      includeStaticAsserts: true,
      assertReferenceTarget: 'hlsl_byte_address',
    });
    expect(cpp).toContain('violet::vec3f albedo{0.0f, 0.0f, 0.0f}; // offset: 0, size: 12');
    expect(cpp).toContain('std::uint32_t albedo_texture{0u}; // offset: 12, size: 4');
    expect(cpp).toContain('static_assert(sizeof(pbr_material_constant) == 48');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, albedo) == 0');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, albedo_texture) == 12');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, roughness) == 16');
    expect(cpp).toContain(
      'static_assert(offsetof(pbr_material_constant, roughness_metallic_texture) == 20',
    );
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, metallic) == 24');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, normal_texture) == 28');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, emissive) == 32');
    expect(cpp).toContain('static_assert(offsetof(pbr_material_constant, emissive_texture) == 44');

    const assertsOnly = generateStaticAsserts(preset.structName, preset.fields, {
      referenceTarget: 'hlsl_cbuffer',
    });
    expect(assertsOnly).toContain('static_assert(sizeof(pbr_material_constant) == 48');
  });

  it('round-trips generated HLSL and C++20 code back through parseStructFields with identical layout', () => {
    const preset = getStructPresetById('camera_cbuffer')!;
    const fieldsWithAlignAndArray = [
      ...preset.fields,
      { id: 'extra_arr', name: 'frustum_planes', type: 'float4' as const, arrayLength: 6 },
      { id: 'extra_a16', name: 'exposure', type: 'float' as const, alignAs16: true },
    ];

    const cppSource = generateCppStruct('camera_extended', fieldsWithAlignAndArray, {
      includeStaticAsserts: true,
    });
    const parsedCpp = parseStructFields(cppSource);
    expect(parsedCpp.ok).toBe(true);
    expect(parsedCpp.structName).toBe('camera_extended');
    expect(parsedCpp.fields.map((f) => ({ name: f.name, type: f.type, arrayLength: f.arrayLength, alignAs16: f.alignAs16 }))).toEqual(
      fieldsWithAlignAndArray.map((f) => ({
        name: f.name,
        type: f.type,
        arrayLength: f.arrayLength,
        alignAs16: f.alignAs16,
      })),
    );
    expect(computeStructLayout(parsedCpp.fields, 'cpp_msvc').totalSize).toBe(
      computeStructLayout(fieldsWithAlignAndArray, 'cpp_msvc').totalSize,
    );

    const hlslSource = generateHlslStruct('camera_extended', preset.fields, 'hlsl_cbuffer');
    const parsedHlsl = parseStructFields(hlslSource);
    expect(parsedHlsl.ok).toBe(true);
    expect(parsedHlsl.structName).toBe('camera_extended');
    expect(computeStructLayout(parsedHlsl.fields, 'hlsl_cbuffer').totalSize).toBe(224);
  });
});

describe('structLayout/externalLink', () => {
  it('publishes and delivers inspect payloads to subscribers and pending consumers', () => {
    const listener = vi.fn();
    const unsub = subscribeStructLayoutInspect(listener);

    publishStructLayoutInspect({
      structName: 'linked_material_constant',
      fields: [{ id: 'f0', name: 'albedo', type: 'float3' }],
      leftTarget: 'hlsl_byte_address',
      rightTarget: 'cpp_msvc',
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].structName).toBe('linked_material_constant');

    const pending = consumePendingStructLayoutInspect();
    expect(pending?.structName).toBe('linked_material_constant');
    expect(consumePendingStructLayoutInspect()).toBeNull();

    unsub();
  });
});
