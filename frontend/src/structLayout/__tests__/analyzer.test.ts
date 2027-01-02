import { describe, expect, it } from 'vitest';
import {
  analyzeStructLayout,
  autoPackFields,
  computeStructLayout,
  getStructPresetById,
  type StructField,
} from '../index';

describe('structLayout/analyzer', () => {
  it('reports zero errors, zero warnings, and no-op autoPack on pbr_material_constant', () => {
    const preset = getStructPresetById('pbr_material_constant')!;

    const scalarReport = analyzeStructLayout(preset.fields, 'hlsl_byte_address', 'cpp_msvc');
    expect(scalarReport.hasErrors).toBe(false);
    expect(scalarReport.hasWarnings).toBe(false);
    expect(scalarReport.mismatchedFieldIds).toEqual([]);
    expect(scalarReport.totalSizeMismatch).toBe(false);
    expect(scalarReport.diagnostics).toEqual([]);

    const cbufferReport = analyzeStructLayout(preset.fields, 'hlsl_cbuffer', 'cpp_msvc');
    expect(cbufferReport.hasErrors).toBe(false);
    expect(cbufferReport.hasWarnings).toBe(false);
    expect(cbufferReport.mismatchedFieldIds).toEqual([]);

    const pack = autoPackFields(preset.fields, 'hlsl_cbuffer', 'cpp_msvc');
    expect(pack.changed).toBe(false);
    expect(pack.bytesSavedCbuffer).toBe(0);
    expect(pack.fields.map((f) => f.id)).toEqual(preset.fields.map((f) => f.id));
  });

  it('detects offset mismatches, padding holes, and straddle hazards on unpacked_pbr_example', () => {
    const preset = getStructPresetById('unpacked_pbr_example')!;
    const report = analyzeStructLayout(preset.fields, 'hlsl_cbuffer', 'cpp_msvc');

    expect(report.hasErrors).toBe(true);
    expect(report.hasWarnings).toBe(true);
    expect(report.totalSizeMismatch).toBe(true);
    expect(report.leftLayout.totalSize).toBe(64);
    expect(report.rightLayout.totalSize).toBe(48);

    // Every field after `albedo` shifts by +4B in hlsl_cbuffer compared to cpp_msvc.
    expect(report.mismatchedFieldIds.length).toBe(7);

    const codes = new Set(report.diagnostics.map((d) => d.code));
    expect(codes.has('OFFSET_MISMATCH')).toBe(true);
    expect(codes.has('TOTAL_SIZE_MISMATCH')).toBe(true);
    expect(codes.has('PADDING_HOLE')).toBe(true);
    expect(codes.has('STRADDLE_HAZARD')).toBe(true);
    expect(codes.has('PACKING_OPPORTUNITY')).toBe(true);
  });

  it('autoPackFields compresses unpacked_pbr_example from 64B to 48B and fixes all 7 mismatches', () => {
    const preset = getStructPresetById('unpacked_pbr_example')!;
    const result = autoPackFields(preset.fields, 'hlsl_cbuffer', 'cpp_msvc');

    expect(result.changed).toBe(true);
    expect(result.beforeCbufferSize).toBe(64);
    expect(result.afterCbufferSize).toBe(48);
    expect(result.bytesSavedCbuffer).toBe(16);
    expect(result.beforeMismatches).toBe(7);
    expect(result.afterMismatches).toBe(0);
    expect(result.mismatchesFixed).toBe(7);
    expect(result.afterWastedBytes).toBe(0);

    // Must preserve exact set of field IDs (lossless reorder).
    expect(result.fields.map((f) => f.id).sort()).toEqual(
      preset.fields.map((f) => f.id).sort(),
    );

    // Semantic prefix pairing pairs albedo + albedo_texture and emissive + emissive_texture!
    const names = result.fields.map((f) => f.name);
    expect(names.indexOf('albedo_texture')).toBe(names.indexOf('albedo') + 1);
    expect(names.indexOf('emissive_texture')).toBe(names.indexOf('emissive') + 1);

    // Verify post-pack report is completely clean across all targets.
    const postReport = analyzeStructLayout(result.fields, 'hlsl_cbuffer', 'cpp_msvc');
    expect(postReport.hasErrors).toBe(false);
    expect(postReport.hasWarnings).toBe(false);
    expect(postReport.mismatchedFieldIds).toEqual([]);
  });

  it('autoPackFields optimizes complex mixed float4x4/float3/float2/scalar structs losslessly', () => {
    const messy: StructField[] = [
      { id: 'f1', name: 'scale', type: 'float' },
      { id: 'f2', name: 'world_mat', type: 'float4x4' },
      { id: 'f3', name: 'uv_offset', type: 'float2' },
      { id: 'f4', name: 'dir_a', type: 'float3' },
      { id: 'f5', name: 'dir_b', type: 'float3' },
      { id: 'f6', name: 'uv_scale', type: 'float2' },
      { id: 'f7', name: 'flags', type: 'uint' },
    ];

    const beforeCbuf = computeStructLayout(messy, 'hlsl_cbuffer');
    const packed = autoPackFields(messy, 'hlsl_cbuffer', 'cpp_msvc');
    const afterCbuf = computeStructLayout(packed.fields, 'hlsl_cbuffer');

    // Payload = 4 + 64 + 8 + 12 + 12 + 8 + 4 = 112 bytes (exact 7 x 16B registers!)
    expect(beforeCbuf.totalSize).toBeGreaterThan(112);
    expect(packed.changed).toBe(true);
    expect(afterCbuf.totalSize).toBe(112);
    expect(afterCbuf.wastedPaddingBytes).toBe(0);
    expect(packed.afterMismatches).toBe(0);
    expect(packed.fields.map((f) => f.id).sort()).toEqual(messy.map((f) => f.id).sort());
  });

  it('flags array stride size mismatches and warnings under HLSL cbuffer vs C++', () => {
    const fields: StructField[] = [
      { id: 'a', name: 'samples', type: 'float2', arrayLength: 3 },
      { id: 'b', name: 'gain', type: 'float' },
    ];

    const report = analyzeStructLayout(fields, 'hlsl_cbuffer', 'cpp_msvc');
    expect(report.hasErrors).toBe(true);
    expect(report.fieldComparisons[0].sizeMismatch).toBe(true);
    expect(report.fieldComparisons[1].offsetMismatch).toBe(true);

    const codes = new Set(report.diagnostics.map((d) => d.code));
    expect(codes.has('SIZE_MISMATCH')).toBe(true);
    expect(codes.has('OFFSET_MISMATCH')).toBe(true);
    expect(codes.has('ARRAY_CBUFFER_STRIDE')).toBe(true);
  });

  it('flags total size mismatch on unlit_material_constant only when comparing against hlsl_cbuffer', () => {
    const preset = getStructPresetById('unlit_material_constant')!;

    const scalarVsCpp = analyzeStructLayout(preset.fields, 'hlsl_byte_address', 'cpp_msvc');
    expect(scalarVsCpp.hasErrors).toBe(false);
    expect(scalarVsCpp.totalSizeMismatch).toBe(false);

    const cbufVsCpp = analyzeStructLayout(preset.fields, 'hlsl_cbuffer', 'cpp_msvc');
    expect(cbufVsCpp.hasErrors).toBe(true);
    expect(cbufVsCpp.totalSizeMismatch).toBe(true);
    expect(cbufVsCpp.mismatchedFieldIds).toEqual([]);
  });
});
