import { computeAllStructLayouts, computeStructLayout, normalizeArrayLength } from './layoutEngine';
import {
  LAYOUT_TARGETS,
  STRUCT_TYPE_META,
  type AutoPackResult,
  type FieldComparison,
  type LayoutDiagnostic,
  type LayoutTarget,
  type StructAnalysisReport,
  type StructField,
} from './types';

function countMismatches(
  fields: readonly StructField[],
  leftTarget: LayoutTarget,
  rightTarget: LayoutTarget,
): number {
  const left = computeStructLayout(fields, leftTarget);
  const right = computeStructLayout(fields, rightTarget);
  let count = 0;
  for (let i = 0; i < left.fields.length; i += 1) {
    if (left.fields[i].offset !== right.fields[i].offset || left.fields[i].size !== right.fields[i].size) {
      count += 1;
    }
  }
  return count;
}

/**
 * Finds the best matching 4-byte scalar to pair into the `.w` lane of a 12-byte `vec3` field.
 * Prefers a scalar sharing the same semantic prefix (e.g. `albedo` + `albedo_texture`,
 * `emissive` + `emissive_texture`), falling back to the first remaining scalar in original order.
 */
function pickBestScalarForVec3(vec3Field: StructField, scalars: StructField[]): StructField | null {
  if (scalars.length === 0) return null;

  const baseName = vec3Field.name.toLowerCase();
  if (baseName.length > 0) {
    const prefixIdx = scalars.findIndex((s) => {
      const candidate = s.name.toLowerCase();
      return candidate.startsWith(`${baseName}_`) || candidate.startsWith(baseName);
    });
    if (prefixIdx >= 0) {
      return scalars.splice(prefixIdx, 1)[0];
    }
  }

  return scalars.shift() ?? null;
}

/**
 * Builds a 16-byte register-aligned candidate field ordering:
 * 1. Exact 16-byte-multiple full-lane items (`float4x4`, `float4`/`int4`/`uint4`, and arrays thereof).
 * 2. Explicitly `alignas(16)` fields paired with trailing scalars/vec2s to fill their 16B lane.
 * 3. `vec3` (12B) + scalar (4B) exact 16-byte lane pairs.
 * 4. `vec2` (8B) + `vec2` (8B) exact 16-byte lane pairs (and `vec2` + 2 scalars).
 * 5. Remaining 4-byte scalars grouped in 4s (16B lanes).
 * 6. Non-16B-multiple arrays & `float3x3` matrices, plus any remaining partial lane at the tail.
 */
function buildPackedCandidate(fields: readonly StructField[]): StructField[] {
  const full16Multiples: StructField[] = [];
  const aligned16Custom: StructField[] = [];
  const vec3s: StructField[] = [];
  const vec2s: StructField[] = [];
  const scalars: StructField[] = [];
  const specialMultiLane: StructField[] = [];

  for (const field of fields) {
    const meta = STRUCT_TYPE_META[field.type];
    const arrayCount = normalizeArrayLength(field.arrayLength);
    const isArray = arrayCount > 1;

    if (field.type === 'float4x4' || meta.category === 'vec4') {
      full16Multiples.push(field);
    } else if (isArray || field.type === 'float3x3') {
      specialMultiLane.push(field);
    } else if (field.alignAs16) {
      aligned16Custom.push(field);
    } else if (meta.category === 'vec3') {
      vec3s.push(field);
    } else if (meta.category === 'vec2') {
      vec2s.push(field);
    } else {
      scalars.push(field);
    }
  }

  const ordered: StructField[] = [...full16Multiples];

  // Fill lanes started by explicit alignas(16) fields first so they incur zero padding waste.
  for (const alignedField of aligned16Custom) {
    const meta = STRUCT_TYPE_META[alignedField.type];
    ordered.push(alignedField);
    let remaining = 16 - meta.scalarSize;
    if (remaining >= 8 && vec2s.length > 0) {
      const pair = vec2s.shift();
      if (pair) {
        ordered.push(pair);
        remaining -= 8;
      }
    }
    while (remaining >= 4 && scalars.length > 0) {
      const pair = scalars.shift();
      if (pair) {
        ordered.push(pair);
        remaining -= 4;
      }
    }
  }

  // Pair 12-byte vec3 fields with 4-byte scalars into exact 16-byte register lanes.
  const unpairedVec3s: StructField[] = [];
  for (const vec3Field of vec3s) {
    const partner = pickBestScalarForVec3(vec3Field, scalars);
    if (partner) {
      ordered.push(vec3Field, partner);
    } else {
      unpairedVec3s.push(vec3Field);
    }
  }

  // Pair two 8-byte vec2 fields into exact 16-byte lanes.
  while (vec2s.length >= 2) {
    const a = vec2s.shift()!;
    const b = vec2s.shift()!;
    ordered.push(a, b);
  }

  // Pair a single remaining vec2 with up to 2 scalars into a 16-byte lane.
  const leftoverPartial: StructField[] = [];
  if (vec2s.length === 1) {
    const v2 = vec2s.shift()!;
    if (scalars.length >= 2) {
      ordered.push(v2, scalars.shift()!, scalars.shift()!);
    } else {
      leftoverPartial.push(v2);
    }
  }

  // Pack remaining scalars in full groups of 4 (16 bytes).
  while (scalars.length >= 4) {
    ordered.push(scalars.shift()!, scalars.shift()!, scalars.shift()!, scalars.shift()!);
  }

  // Place full-start special items (float3x3 / small arrays) cleanly on a 16-byte boundary
  // BEFORE trailing partial leftovers so they don't introduce pre-padding holes.
  ordered.push(...specialMultiLane);

  // Append any remaining unpaired vec3s, leftover vec2, and <4 trailing scalars.
  ordered.push(...unpairedVec3s, ...leftoverPartial, ...scalars);

  return ordered;
}

/**
 * Reorders struct fields to pack 16-byte lanes (`float3` + scalar, `float2` + `float2`, etc.),
 * minimizing HLSL `cbuffer` padding waste and eliminating `cbuffer` <-> C++ offset mismatches.
 * Never drops or mutates field definitions; returns the original order if already optimal.
 */
export function autoPackFields(
  fields: readonly StructField[],
  leftTarget: LayoutTarget = 'hlsl_cbuffer',
  rightTarget: LayoutTarget = 'cpp_msvc',
): AutoPackResult {
  const beforeCbuffer = computeStructLayout(fields, 'hlsl_cbuffer');
  const beforeMismatches = countMismatches(fields, leftTarget, rightTarget);
  const beforeCbufferVsCppMismatches = countMismatches(fields, 'hlsl_cbuffer', 'cpp_msvc');

  const candidate = buildPackedCandidate(fields);
  const afterCbuffer = computeStructLayout(candidate, 'hlsl_cbuffer');
  const afterMismatches = countMismatches(candidate, leftTarget, rightTarget);
  const afterCbufferVsCppMismatches = countMismatches(candidate, 'hlsl_cbuffer', 'cpp_msvc');

  const beforeStraddles = computeStructLayout(fields, 'cpp_msvc').fields.filter(
    (f) => f.crosses16ByteBoundary,
  ).length;
  const afterStraddles = computeStructLayout(candidate, 'cpp_msvc').fields.filter(
    (f) => f.crosses16ByteBoundary,
  ).length;

  const isStrictlyBetter =
    afterCbuffer.totalSize < beforeCbuffer.totalSize ||
    (afterCbuffer.totalSize === beforeCbuffer.totalSize && afterMismatches < beforeMismatches) ||
    (afterCbuffer.totalSize === beforeCbuffer.totalSize &&
      afterMismatches === beforeMismatches &&
      afterCbufferVsCppMismatches < beforeCbufferVsCppMismatches) ||
    (afterCbuffer.totalSize === beforeCbuffer.totalSize &&
      afterMismatches === beforeMismatches &&
      afterCbuffer.wastedPaddingBytes < beforeCbuffer.wastedPaddingBytes) ||
    (afterCbuffer.totalSize === beforeCbuffer.totalSize &&
      afterMismatches === beforeMismatches &&
      afterCbuffer.wastedPaddingBytes === beforeCbuffer.wastedPaddingBytes &&
      afterStraddles < beforeStraddles);

  if (!isStrictlyBetter) {
    return {
      fields: fields.slice(),
      changed: false,
      beforeCbufferSize: beforeCbuffer.totalSize,
      afterCbufferSize: beforeCbuffer.totalSize,
      bytesSavedCbuffer: 0,
      beforeMismatches,
      afterMismatches: beforeMismatches,
      mismatchesFixed: 0,
      beforeWastedBytes: beforeCbuffer.wastedPaddingBytes,
      afterWastedBytes: beforeCbuffer.wastedPaddingBytes,
    };
  }

  return {
    fields: candidate,
    changed: true,
    beforeCbufferSize: beforeCbuffer.totalSize,
    afterCbufferSize: afterCbuffer.totalSize,
    bytesSavedCbuffer: beforeCbuffer.totalSize - afterCbuffer.totalSize,
    beforeMismatches,
    afterMismatches,
    mismatchesFixed: Math.max(0, beforeMismatches - afterMismatches),
    beforeWastedBytes: beforeCbuffer.wastedPaddingBytes,
    afterWastedBytes: afterCbuffer.wastedPaddingBytes,
  };
}

/**
 * Compares any two layout targets side-by-side and produces actionable diagnostics:
 * - Per-field offset & size mismatches
 * - Struct total size mismatches
 * - Implicit padding holes & internal matrix/array padding
 * - 16-byte register straddle hazards (for scalar/C++ layouts if promoted to `cbuffer`)
 * - `vec3f` + scalar 16-byte lane packing opportunities
 */
export function analyzeStructLayout(
  fields: readonly StructField[],
  leftTarget: LayoutTarget = 'hlsl_byte_address',
  rightTarget: LayoutTarget = 'cpp_msvc',
): StructAnalysisReport {
  const allLayouts = computeAllStructLayouts(fields);
  const leftLayout = allLayouts[leftTarget];
  const rightLayout = allLayouts[rightTarget];
  const leftLabel = LAYOUT_TARGETS[leftTarget].shortLabel;
  const rightLabel = LAYOUT_TARGETS[rightTarget].shortLabel;

  const fieldComparisons: FieldComparison[] = [];
  const mismatchedFieldIds: string[] = [];
  const diagnostics: LayoutDiagnostic[] = [];

  for (let i = 0; i < fields.length; i += 1) {
    const leftField = leftLayout.fields[i];
    const rightField = rightLayout.fields[i];
    const offsetMismatch = leftField.offset !== rightField.offset;
    const sizeMismatch = leftField.size !== rightField.size;

    fieldComparisons.push({
      fieldId: leftField.field.id,
      fieldName: leftField.field.name,
      left: leftField,
      right: rightField,
      offsetMismatch,
      sizeMismatch,
      offsetDelta: rightField.offset - leftField.offset,
      sizeDelta: rightField.size - leftField.size,
    });

    if (offsetMismatch || sizeMismatch) {
      mismatchedFieldIds.push(leftField.field.id);
    }

    if (offsetMismatch) {
      diagnostics.push({
        id: `offset-mismatch-${leftField.field.id}`,
        severity: 'error',
        code: 'OFFSET_MISMATCH',
        fieldId: leftField.field.id,
        fieldName: leftField.field.name,
        message: `Field "${leftField.field.name}" offset mismatch: ${leftLabel} is at +${leftField.offset}B (c${leftField.registerSlot}), while ${rightLabel} is at +${rightField.offset}B (c${rightField.registerSlot}).`,
        suggestion:
          leftTarget === 'hlsl_cbuffer' || rightTarget === 'hlsl_cbuffer'
            ? 'Run Auto-Pack to pair vec3 + scalar lanes, or add alignas(16) on the C++ field.'
            : 'Verify explicit alignas(16) specifiers match across HLSL and C++.',
      });
    }

    if (sizeMismatch) {
      const isArray = leftField.arrayCount > 1;
      diagnostics.push({
        id: `size-mismatch-${leftField.field.id}`,
        severity: 'error',
        code: 'SIZE_MISMATCH',
        fieldId: leftField.field.id,
        fieldName: leftField.field.name,
        message: `Field "${leftField.field.name}" (${leftField.field.type}${isArray ? `[${leftField.arrayCount}]` : ''}) size mismatch: ${leftLabel} occupies ${leftField.size}B vs ${rightLabel} ${rightField.size}B.`,
        suggestion: isArray
          ? 'HLSL cbuffer pads every array element to 16 bytes; pack scalars into float4[] or use ByteAddressBuffer / StructuredBuffer.'
          : 'HLSL cbuffer pads float3x3 rows to 16 bytes (44B) vs C++ mat3f (36B); prefer float4x4 or three float4 rows.',
      });
    }

    // Padding hole diagnostics on either active target.
    if (leftField.paddingBefore > 0) {
      diagnostics.push({
        id: `pad-left-${leftField.field.id}`,
        severity: 'warning',
        code: 'PADDING_HOLE',
        fieldId: leftField.field.id,
        fieldName: leftField.field.name,
        message: `${leftLabel} inserts ${leftField.paddingBefore}B implicit padding before "${leftField.field.name}" (offset +${leftField.offset}B).`,
        suggestion: 'Reorder a 4-byte scalar (float/uint) into the trailing slot of the preceding 16-byte register.',
      });
    }
    if (rightField.paddingBefore > 0 && rightTarget !== leftTarget) {
      diagnostics.push({
        id: `pad-right-${rightField.field.id}`,
        severity: 'warning',
        code: 'PADDING_HOLE',
        fieldId: rightField.field.id,
        fieldName: rightField.field.name,
        message: `${rightLabel} inserts ${rightField.paddingBefore}B implicit padding before "${rightField.field.name}" (offset +${rightField.offset}B).`,
      });
    }

    // Array 16-byte element stride warning under HLSL cbuffer.
    if (
      (leftTarget === 'hlsl_cbuffer' && leftField.arrayCount > 1 && leftField.internalPadding > 0) ||
      (rightTarget === 'hlsl_cbuffer' && rightField.arrayCount > 1 && rightField.internalPadding > 0)
    ) {
      const cbufField = leftTarget === 'hlsl_cbuffer' ? leftField : rightField;
      diagnostics.push({
        id: `array-stride-${leftField.field.id}`,
        severity: 'warning',
        code: 'ARRAY_CBUFFER_STRIDE',
        fieldId: leftField.field.id,
        fieldName: leftField.field.name,
        message: `Array "${leftField.field.name}[${cbufField.arrayCount}]" wastes ${cbufField.internalPadding}B inside HLSL cbuffer (${cbufField.elementStride}B stride per element).`,
        suggestion: 'Pack array elements into float4[] or switch to a scalar ByteAddressBuffer.',
      });
    }

    // 16-byte register straddle hazard in tight scalar / C++ layouts.
    const straddleLayout = leftField.crosses16ByteBoundary
      ? leftField
      : rightField.crosses16ByteBoundary
        ? rightField
        : null;
    if (straddleLayout) {
      const sourceTarget = leftField.crosses16ByteBoundary ? leftLabel : rightLabel;
      diagnostics.push({
        id: `straddle-${leftField.field.id}`,
        severity: 'warning',
        code: 'STRADDLE_HAZARD',
        fieldId: leftField.field.id,
        fieldName: leftField.field.name,
        message: `Field "${leftField.field.name}" (+${straddleLayout.offset}B..+${straddleLayout.offset + straddleLayout.size - 1}B in ${sourceTarget}) crosses a 16-byte register boundary (c${straddleLayout.registerSlot} → c${straddleLayout.endRegisterSlot}).`,
        suggestion:
          'Safe in ByteAddressBuffer.Load<T>, but will silently shift offsets if ever moved to a cbuffer. Pair preceding float3 with a float/uint scalar.',
      });
    }
  }

  const totalSizeMismatch = leftLayout.totalSize !== rightLayout.totalSize;
  if (totalSizeMismatch) {
    diagnostics.push({
      id: 'total-size-mismatch',
      severity: 'error',
      code: 'TOTAL_SIZE_MISMATCH',
      message: `Total struct size mismatch: ${leftLabel} is ${leftLayout.totalSize}B, while ${rightLabel} is ${rightLayout.totalSize}B (delta ${Math.abs(rightLayout.totalSize - leftLayout.totalSize)}B).`,
      suggestion:
        leftTarget === 'hlsl_cbuffer' || rightTarget === 'hlsl_cbuffer'
          ? 'HLSL cbuffer pads struct size to a 16-byte multiple; add explicit padding or a trailing scalar (or alignas(16)) in C++ if binding as a ConstantBuffer<T>.'
          : 'Check alignas(16) fields causing C++ tail alignment padding.',
    });
  }

  // Detect vec3 + scalar 16-byte lane packing opportunities using Auto-Pack simulation.
  const packPreview = autoPackFields(fields, leftTarget, rightTarget);
  if (packPreview.changed) {
    const parts: string[] = [];
    if (packPreview.bytesSavedCbuffer > 0) {
      parts.push(`saves ${packPreview.bytesSavedCbuffer}B in HLSL cbuffer`);
    }
    if (packPreview.mismatchesFixed > 0) {
      parts.push(`eliminates ${packPreview.mismatchesFixed} field mismatch${packPreview.mismatchesFixed > 1 ? 'es' : ''}`);
    }
    if (parts.length === 0) {
      parts.push('aligns vec3 + scalar pairs cleanly into 16-byte lanes');
    }

    diagnostics.push({
      id: 'packing-opportunity-autopack',
      severity: 'info',
      code: 'PACKING_OPPORTUNITY',
      message: `Auto-Pack available: reordering fields ${parts.join(' and ')} (${packPreview.beforeCbufferSize}B → ${packPreview.afterCbufferSize}B cbuffer).`,
      suggestion: 'Click "Auto-Pack" in the toolbar to pair float3 + float/uint fields into 16-byte registers.',
    });
  }

  return {
    leftTarget,
    rightTarget,
    leftLayout,
    rightLayout,
    allLayouts,
    fieldComparisons,
    mismatchedFieldIds,
    totalSizeMismatch,
    diagnostics,
    hasErrors: diagnostics.some((d) => d.severity === 'error'),
    hasWarnings: diagnostics.some((d) => d.severity === 'warning'),
  };
}
