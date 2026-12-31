import {
  STRUCT_TYPE_META,
  type ComputedFieldLayout,
  type ComputedStructLayout,
  type LayoutTarget,
  type MemoryRow,
  type MemoryRowSegment,
  type StructField,
  type StructTypeMeta,
} from './types';

export function alignUp(value: number, alignment: number): number {
  if (alignment <= 1) return value;
  const rem = value % alignment;
  return rem === 0 ? value : value + (alignment - rem);
}

export function normalizeArrayLength(arrayLength?: number): number {
  if (arrayLength === undefined || !Number.isFinite(arrayLength)) return 1;
  return Math.max(1, Math.floor(arrayLength));
}

/**
 * Checks whether any scalar/vector element or matrix row of a placed field
 * straddles a 16-byte constant register boundary.
 */
function doesFieldCross16ByteBoundary(
  offset: number,
  meta: StructTypeMeta,
  arrayCount: number,
  elementStride: number,
  rowStride: number,
): boolean {
  for (let elem = 0; elem < arrayCount; elem += 1) {
    const elemBase = offset + elem * elementStride;
    for (let row = 0; row < meta.rows; row += 1) {
      const rowStart = elemBase + row * rowStride;
      const rowEnd = rowStart + meta.rowBytes - 1;
      if (Math.floor(rowStart / 16) !== Math.floor(rowEnd / 16)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Computes the exact byte layout of `fields` under one of three rulesets:
 * - `hlsl_byte_address`: Violet Engine `ByteAddressBuffer.Load<T>` scalar tight layout (4B alignment).
 * - `hlsl_cbuffer`: DXC `cbuffer` / `ConstantBuffer<T>` 16-byte register-straddling packing rules.
 * - `cpp_msvc`: C++20 MSVC/Clang natural layout for `violet::vec*`/`mat*` with optional `alignas(16)`.
 */
export function computeStructLayout(
  fields: readonly StructField[],
  target: LayoutTarget,
): ComputedStructLayout {
  const computedFields: ComputedFieldLayout[] = [];
  let cursor = 0;
  let maxAlignment = fields.length > 0 ? 4 : 1;
  let usefulPayloadBytes = 0;

  for (const field of fields) {
    const meta = STRUCT_TYPE_META[field.type];
    const arrayCount = normalizeArrayLength(field.arrayLength);
    const isArray = arrayCount > 1;
    const isMatrix = meta.category === 'matrix';
    const payloadSize = meta.scalarSize * arrayCount;
    usefulPayloadBytes += payloadSize;

    let alignment: number;
    let offset: number;
    let size: number;
    let elementStride: number;
    let rowStride: number;
    let internalPadding: number;

    if (target === 'hlsl_byte_address') {
      // Violet Engine ByteAddressBuffer.Load<T> / VK_EXT_scalar_block_layout:
      // 4-byte scalar alignment for all 32-bit components, contiguous vectors, matrices & arrays.
      alignment = meta.naturalAlignment;
      offset = alignUp(cursor, alignment);
      elementStride = meta.scalarSize;
      rowStride = meta.rowBytes;
      size = payloadSize;
      internalPadding = 0;
    } else if (target === 'cpp_msvc') {
      // C++20 natural struct layout for violet::vec2f/vec3f/vec4f/mat3f/mat4f & 32-bit scalars.
      alignment = field.alignAs16 ? Math.max(meta.naturalAlignment, 16) : meta.naturalAlignment;
      offset = alignUp(cursor, alignment);
      elementStride = meta.scalarSize;
      rowStride = meta.rowBytes;
      size = payloadSize;
      internalPadding = 0;
    } else {
      // target === 'hlsl_cbuffer'
      // Microsoft / DXC HLSL Constant Buffer packing rules:
      // 1. Arrays and matrices start on a 16-byte register boundary.
      // 2. Non-array scalars/vectors pack into 4-byte slots of the current 16-byte register
      //    as long as they do not cross a 16-byte boundary; otherwise they advance to the next 16B register.
      // 3. Matrix rows occupy 16-byte register strides (except final row occupies `rowBytes`, e.g. 44B for float3x3).
      // 4. Array elements occupy 16-byte-aligned strides (`alignUp(singleElemSize, 16)`),
      //    except the very last element does not include trailing unused vector components.
      if (isArray || isMatrix) {
        alignment = 16;
        offset = alignUp(cursor, 16);
        rowStride = isMatrix ? 16 : meta.rowBytes;
        const singleElementOccupied = isMatrix
          ? (meta.rows - 1) * 16 + meta.rowBytes
          : meta.scalarSize;
        elementStride = isArray ? alignUp(singleElementOccupied, 16) : singleElementOccupied;
        size = isArray
          ? (arrayCount - 1) * elementStride + singleElementOccupied
          : singleElementOccupied;
        internalPadding = size - payloadSize;
      } else {
        alignment = 4;
        const candidate = alignUp(cursor, 4);
        const offsetInRegister = candidate % 16;
        const remainingInRegister = 16 - offsetInRegister;
        offset = meta.scalarSize <= remainingInRegister ? candidate : alignUp(candidate, 16);
        elementStride = meta.scalarSize;
        rowStride = meta.rowBytes;
        size = meta.scalarSize;
        internalPadding = 0;
      }
    }

    const paddingBefore = offset - cursor;
    maxAlignment = Math.max(maxAlignment, alignment);

    const registerSlot = Math.floor(offset / 16);
    const endRegisterSlot = size > 0 ? Math.floor((offset + size - 1) / 16) : registerSlot;
    const crosses16ByteBoundary = doesFieldCross16ByteBoundary(
      offset,
      meta,
      arrayCount,
      elementStride,
      rowStride,
    );

    computedFields.push({
      field,
      offset,
      size,
      payloadSize,
      alignment,
      paddingBefore,
      internalPadding,
      registerSlot,
      endRegisterSlot,
      crosses16ByteBoundary,
      arrayCount,
      elementStride,
    });

    cursor = offset + size;
  }

  let structAlignment: number;
  let totalSize: number;

  if (fields.length === 0) {
    structAlignment = target === 'hlsl_cbuffer' ? 16 : 1;
    totalSize = 0;
  } else if (target === 'hlsl_cbuffer') {
    structAlignment = 16;
    totalSize = alignUp(cursor, 16);
  } else {
    structAlignment = maxAlignment;
    totalSize = alignUp(cursor, structAlignment);
  }

  const tailPadding = totalSize - cursor;
  const wastedPaddingBytes = totalSize - usefulPayloadBytes;
  const efficiencyPct =
    totalSize === 0 ? 100 : Math.round((usefulPayloadBytes / totalSize) * 1000) / 10;
  const registerCount = totalSize === 0 ? 0 : Math.ceil(totalSize / 16);

  return {
    target,
    fields: computedFields,
    totalSize,
    tailPadding,
    wastedPaddingBytes,
    usefulPayloadBytes,
    efficiencyPct,
    structAlignment,
    registerCount,
  };
}

export function computeAllStructLayouts(
  fields: readonly StructField[],
): Record<LayoutTarget, ComputedStructLayout> {
  return {
    hlsl_byte_address: computeStructLayout(fields, 'hlsl_byte_address'),
    hlsl_cbuffer: computeStructLayout(fields, 'hlsl_cbuffer'),
    cpp_msvc: computeStructLayout(fields, 'cpp_msvc'),
  };
}

interface RawSpan {
  kind: MemoryRowSegment['kind'];
  byteStart: number;
  byteEnd: number;
  fieldId?: string;
  fieldName?: string;
  fieldType?: StructField['type'];
  fieldIndex?: number;
  sliceTag?: string;
  crosses16ByteBoundary?: boolean;
}

/**
 * Expands a computed struct layout into exact contiguous byte spans (payload, pre-padding,
 * internal cbuffer row/array padding, and tail padding), then slices them cleanly into 16-byte rows.
 */
export function buildMemoryRows(layout: ComputedStructLayout): MemoryRow[] {
  if (layout.totalSize === 0) return [];

  const spans: RawSpan[] = [];
  let cursor = 0;

  layout.fields.forEach((entry, fieldIndex) => {
    if (entry.paddingBefore > 0) {
      spans.push({
        kind: 'padding',
        byteStart: cursor,
        byteEnd: entry.offset,
      });
    }

    const meta = STRUCT_TYPE_META[entry.field.type];
    const isCbuffer = layout.target === 'hlsl_cbuffer';

    if (entry.internalPadding === 0 && entry.arrayCount === 1 && meta.rows === 1) {
      spans.push({
        kind: 'field',
        byteStart: entry.offset,
        byteEnd: entry.offset + entry.size,
        fieldId: entry.field.id,
        fieldName: entry.field.name,
        fieldType: entry.field.type,
        fieldIndex,
        crosses16ByteBoundary: entry.crosses16ByteBoundary,
      });
    } else {
      // Expand element-by-element & row-by-row so internal cbuffer row/array padding renders visibly.
      const rowStride = isCbuffer && meta.category === 'matrix' ? 16 : meta.rowBytes;
      let fieldCursor = entry.offset;

      for (let elem = 0; elem < entry.arrayCount; elem += 1) {
        const elemBase = entry.offset + elem * entry.elementStride;
        if (elemBase > fieldCursor) {
          spans.push({
            kind: 'internal_padding',
            byteStart: fieldCursor,
            byteEnd: elemBase,
            fieldId: entry.field.id,
            fieldName: entry.field.name,
            fieldType: entry.field.type,
            fieldIndex,
          });
          fieldCursor = elemBase;
        }

        for (let row = 0; row < meta.rows; row += 1) {
          const rowStart = elemBase + row * rowStride;
          if (rowStart > fieldCursor) {
            spans.push({
              kind: 'internal_padding',
              byteStart: fieldCursor,
              byteEnd: rowStart,
              fieldId: entry.field.id,
              fieldName: entry.field.name,
              fieldType: entry.field.type,
              fieldIndex,
            });
            fieldCursor = rowStart;
          }

          const tagParts: string[] = [];
          if (entry.arrayCount > 1) tagParts.push(`[${elem}]`);
          if (meta.rows > 1) tagParts.push(`r${row}`);

          spans.push({
            kind: 'field',
            byteStart: rowStart,
            byteEnd: rowStart + meta.rowBytes,
            fieldId: entry.field.id,
            fieldName: entry.field.name,
            fieldType: entry.field.type,
            fieldIndex,
            sliceTag: tagParts.length > 0 ? tagParts.join('') : undefined,
            crosses16ByteBoundary: entry.crosses16ByteBoundary,
          });
          fieldCursor = rowStart + meta.rowBytes;
        }
      }
    }

    cursor = entry.offset + entry.size;
  });

  if (layout.tailPadding > 0) {
    spans.push({
      kind: 'tail_padding',
      byteStart: cursor,
      byteEnd: layout.totalSize,
    });
  }

  const rowCount = Math.ceil(layout.totalSize / 16);
  const rows: MemoryRow[] = Array.from({ length: rowCount }, (_, rowIndex) => {
    const baseOffset = rowIndex * 16;
    const activeBytes = Math.min(16, layout.totalSize - baseOffset);
    return {
      rowIndex,
      baseOffset,
      activeBytes,
      segments: [],
    };
  });

  const seenFirstFieldSlice = new Set<string>();

  for (const span of spans) {
    let pos = span.byteStart;
    let partIndex = 0;

    while (pos < span.byteEnd) {
      const rowIndex = Math.floor(pos / 16);
      const rowEnd = (rowIndex + 1) * 16;
      const segEnd = Math.min(span.byteEnd, rowEnd);
      const colStart = pos - rowIndex * 16;
      const colSpan = segEnd - pos;

      let isFirstSlice = false;
      if (span.kind === 'field' && span.fieldId !== undefined) {
        if (!seenFirstFieldSlice.has(span.fieldId)) {
          seenFirstFieldSlice.add(span.fieldId);
          isFirstSlice = true;
        }
      }

      const sliceTag =
        partIndex > 0
          ? span.sliceTag
            ? `${span.sliceTag} cont.`
            : 'cont.'
          : span.sliceTag;

      rows[rowIndex].segments.push({
        kind: span.kind,
        colStart,
        colSpan,
        byteStart: pos,
        byteEnd: segEnd,
        fieldId: span.fieldId,
        fieldName: span.fieldName,
        fieldType: span.fieldType,
        fieldIndex: span.fieldIndex,
        isFirstSlice,
        sliceTag,
        crosses16ByteBoundary: span.crosses16ByteBoundary,
      });

      pos = segEnd;
      partIndex += 1;
    }
  }

  return rows;
}
