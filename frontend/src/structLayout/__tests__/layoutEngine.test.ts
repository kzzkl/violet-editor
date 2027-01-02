import { describe, expect, it } from 'vitest';
import {
  buildMemoryRows,
  computeAllStructLayouts,
  computeStructLayout,
  getStructPresetById,
  type StructField,
} from '../index';

describe('structLayout/layoutEngine', () => {
  it('computes exact 48-byte zero-waste layout for Violet pbr_material_constant across all 3 targets', () => {
    const preset = getStructPresetById('pbr_material_constant');
    expect(preset).toBeDefined();

    const expectedOffsets = [0, 12, 16, 20, 24, 28, 32, 44];
    const expectedSizes = [12, 4, 4, 4, 4, 4, 12, 4];

    const all = computeAllStructLayouts(preset!.fields);
    for (const target of ['hlsl_byte_address', 'hlsl_cbuffer', 'cpp_msvc'] as const) {
      const layout = all[target];
      expect(layout.totalSize).toBe(48);
      expect(layout.tailPadding).toBe(0);
      expect(layout.wastedPaddingBytes).toBe(0);
      expect(layout.usefulPayloadBytes).toBe(48);
      expect(layout.efficiencyPct).toBe(100);
      expect(layout.registerCount).toBe(3);
      expect(layout.fields.map((f) => f.offset)).toEqual(expectedOffsets);
      expect(layout.fields.map((f) => f.size)).toEqual(expectedSizes);
      expect(layout.fields.every((f) => f.paddingBefore === 0)).toBe(true);
      expect(layout.fields.every((f) => !f.crosses16ByteBoundary)).toBe(true);
    }
  });

  it('computes unlit_material_constant as 12B in scalar/C++ and 16B (4B tail pad) in HLSL cbuffer', () => {
    const preset = getStructPresetById('unlit_material_constant')!;
    const all = computeAllStructLayouts(preset.fields);

    expect(all.hlsl_byte_address.totalSize).toBe(12);
    expect(all.hlsl_byte_address.tailPadding).toBe(0);
    expect(all.hlsl_byte_address.wastedPaddingBytes).toBe(0);

    expect(all.cpp_msvc.totalSize).toBe(12);
    expect(all.cpp_msvc.tailPadding).toBe(0);

    expect(all.hlsl_cbuffer.totalSize).toBe(16);
    expect(all.hlsl_cbuffer.tailPadding).toBe(4);
    expect(all.hlsl_cbuffer.wastedPaddingBytes).toBe(4);
    expect(all.hlsl_cbuffer.efficiencyPct).toBe(75);
  });

  it('computes camera_cbuffer as exact 224 bytes with zero waste across all 3 targets', () => {
    const preset = getStructPresetById('camera_cbuffer')!;
    const all = computeAllStructLayouts(preset.fields);
    const expectedOffsets = [0, 64, 128, 192, 204, 208, 212, 220];

    for (const target of ['hlsl_byte_address', 'hlsl_cbuffer', 'cpp_msvc'] as const) {
      expect(all[target].totalSize).toBe(224);
      expect(all[target].wastedPaddingBytes).toBe(0);
      expect(all[target].fields.map((f) => f.offset)).toEqual(expectedOffsets);
    }
  });

  it('enforces HLSL cbuffer 16-byte register straddling rules accurately', () => {
    // float (0..4) + float3 (4..16) fits inside register c0 without padding!
    const fitsFields: StructField[] = [
      { id: 'a', name: 'a', type: 'float' },
      { id: 'b', name: 'b', type: 'float3' },
    ];
    const fitsCbuffer = computeStructLayout(fitsFields, 'hlsl_cbuffer');
    expect(fitsCbuffer.fields.map((f) => f.offset)).toEqual([0, 4]);
    expect(fitsCbuffer.totalSize).toBe(16);
    expect(fitsCbuffer.wastedPaddingBytes).toBe(0);

    // float2 (0..8) + float3 (would be 8..20 -> crosses 16B boundary!) -> padded to offset 16!
    const straddleFields: StructField[] = [
      { id: 'a', name: 'a', type: 'float2' },
      { id: 'b', name: 'b', type: 'float3' },
    ];
    const straddleCbuffer = computeStructLayout(straddleFields, 'hlsl_cbuffer');
    expect(straddleCbuffer.fields.map((f) => f.offset)).toEqual([0, 16]);
    expect(straddleCbuffer.fields[1].paddingBefore).toBe(8);
    expect(straddleCbuffer.fields[1].registerSlot).toBe(1);
    expect(straddleCbuffer.fields[1].crosses16ByteBoundary).toBe(false);
    expect(straddleCbuffer.tailPadding).toBe(4);
    expect(straddleCbuffer.totalSize).toBe(32);
    expect(straddleCbuffer.wastedPaddingBytes).toBe(12);

    // Same fields in C++ MSVC: float3 stays at offset 8 and is flagged as crossing 16B boundary!
    const straddleCpp = computeStructLayout(straddleFields, 'cpp_msvc');
    expect(straddleCpp.fields.map((f) => f.offset)).toEqual([0, 8]);
    expect(straddleCpp.fields[1].crosses16ByteBoundary).toBe(true);
    expect(straddleCpp.totalSize).toBe(20);

    // float + float2 + float packs into a single 16B register in HLSL cbuffer!
    const pack16Fields: StructField[] = [
      { id: 'a', name: 'a', type: 'float' },
      { id: 'b', name: 'b', type: 'float2' },
      { id: 'c', name: 'c', type: 'float' },
    ];
    const pack16 = computeStructLayout(pack16Fields, 'hlsl_cbuffer');
    expect(pack16.fields.map((f) => f.offset)).toEqual([0, 4, 12]);
    expect(pack16.totalSize).toBe(16);
    expect(pack16.wastedPaddingBytes).toBe(0);
  });

  it('enforces HLSL cbuffer 16-byte array alignment and 16-byte element stride vs tight scalar/C++ arrays', () => {
    const fields: StructField[] = [
      { id: 'hdr', name: 'count', type: 'uint' },
      { id: 'arr', name: 'weights', type: 'float', arrayLength: 4 },
    ];

    const cbuffer = computeStructLayout(fields, 'hlsl_cbuffer');
    expect(cbuffer.fields[0].offset).toBe(0);
    expect(cbuffer.fields[1].offset).toBe(16);
    expect(cbuffer.fields[1].paddingBefore).toBe(12);
    expect(cbuffer.fields[1].elementStride).toBe(16);
    // 3 * 16 + 4 = 52 bytes occupied (with 36 bytes internal stride padding), then 12B tail padding -> 80B total
    expect(cbuffer.fields[1].size).toBe(52);
    expect(cbuffer.fields[1].payloadSize).toBe(16);
    expect(cbuffer.fields[1].internalPadding).toBe(36);
    expect(cbuffer.tailPadding).toBe(12);
    expect(cbuffer.totalSize).toBe(80);
    expect(cbuffer.wastedPaddingBytes).toBe(12 + 36 + 12);

    const cpp = computeStructLayout(fields, 'cpp_msvc');
    expect(cpp.fields[1].offset).toBe(4);
    expect(cpp.fields[1].size).toBe(16);
    expect(cpp.fields[1].internalPadding).toBe(0);
    expect(cpp.totalSize).toBe(20);

    const scalar = computeStructLayout(fields, 'hlsl_byte_address');
    expect(scalar.fields[1].offset).toBe(4);
    expect(scalar.fields[1].size).toBe(16);
    expect(scalar.totalSize).toBe(20);
  });

  it('handles float3x3 matrix row stride in HLSL cbuffer vs tight 36B in C++ and ByteAddressBuffer', () => {
    const fields: StructField[] = [
      { id: 'm', name: 'normal_matrix', type: 'float3x3' },
      { id: 's', name: 'scale', type: 'float' },
    ];

    const cbuffer = computeStructLayout(fields, 'hlsl_cbuffer');
    expect(cbuffer.fields[0].offset).toBe(0);
    expect(cbuffer.fields[0].size).toBe(44);
    expect(cbuffer.fields[0].internalPadding).toBe(8);
    expect(cbuffer.fields[0].crosses16ByteBoundary).toBe(false);
    // Trailing scalar packs into c2.w at offset 44 in DXC cbuffer
    expect(cbuffer.fields[1].offset).toBe(44);
    expect(cbuffer.totalSize).toBe(48);
    expect(cbuffer.wastedPaddingBytes).toBe(8);

    const cpp = computeStructLayout(fields, 'cpp_msvc');
    expect(cpp.fields[0].offset).toBe(0);
    expect(cpp.fields[0].size).toBe(36);
    expect(cpp.fields[0].crosses16ByteBoundary).toBe(true);
    expect(cpp.fields[1].offset).toBe(36);
    expect(cpp.totalSize).toBe(40);
  });

  it('applies per-field alignas(16) in cpp_msvc and promotes struct alignment to 16 bytes', () => {
    const fields: StructField[] = [
      { id: 'a', name: 'uv_scale', type: 'float2' },
      { id: 'b', name: 'tint', type: 'float3', alignAs16: true },
    ];

    const cpp = computeStructLayout(fields, 'cpp_msvc');
    const cbuffer = computeStructLayout(fields, 'hlsl_cbuffer');

    expect(cpp.fields.map((f) => f.offset)).toEqual([0, 16]);
    expect(cpp.fields[1].paddingBefore).toBe(8);
    expect(cpp.structAlignment).toBe(16);
    expect(cpp.tailPadding).toBe(4);
    expect(cpp.totalSize).toBe(32);

    // Matches HLSL cbuffer byte-for-byte once alignas(16) is added!
    expect(cpp.totalSize).toBe(cbuffer.totalSize);
    expect(cpp.fields.map((f) => f.offset)).toEqual(cbuffer.fields.map((f) => f.offset));
  });

  it('builds contiguous 16-byte memory rows preserving every byte of payload and padding', () => {
    const fields: StructField[] = [
      { id: 'a', name: 'a', type: 'float2' },
      { id: 'b', name: 'b', type: 'float3' },
      { id: 'c', name: 'arr', type: 'float', arrayLength: 2 },
    ];

    const cbuffer = computeStructLayout(fields, 'hlsl_cbuffer');
    const rows = buildMemoryRows(cbuffer);

    expect(rows.length).toBe(cbuffer.registerCount);
    const totalCoveredBytes = rows.reduce(
      (sum, row) => sum + row.segments.reduce((rowSum, seg) => rowSum + seg.colSpan, 0),
      0,
    );
    expect(totalCoveredBytes).toBe(cbuffer.totalSize);

    // Verify internal array padding and pre-padding segments are explicitly materialized.
    const segmentKinds = new Set(rows.flatMap((r) => r.segments.map((s) => s.kind)));
    expect(segmentKinds.has('field')).toBe(true);
    expect(segmentKinds.has('padding')).toBe(true);
    expect(segmentKinds.has('internal_padding')).toBe(true);
    expect(segmentKinds.has('tail_padding')).toBe(true);
  });

  it('handles empty structs gracefully across all layout targets', () => {
    const all = computeAllStructLayouts([]);
    for (const target of ['hlsl_byte_address', 'hlsl_cbuffer', 'cpp_msvc'] as const) {
      expect(all[target].totalSize).toBe(0);
      expect(all[target].wastedPaddingBytes).toBe(0);
      expect(all[target].efficiencyPct).toBe(100);
      expect(buildMemoryRows(all[target])).toEqual([]);
    }
  });
});
