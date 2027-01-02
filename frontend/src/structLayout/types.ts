export type StructFieldType =
  | 'float'
  | 'int'
  | 'uint'
  | 'float2'
  | 'float3'
  | 'float4'
  | 'int2'
  | 'int3'
  | 'int4'
  | 'uint2'
  | 'uint3'
  | 'uint4'
  | 'float3x3'
  | 'float4x4';

export type LayoutTarget = 'hlsl_byte_address' | 'hlsl_cbuffer' | 'cpp_msvc';

export interface StructField {
  id: string;
  name: string;
  type: StructFieldType;
  /** Optional array element count (undefined or <= 1 means scalar/non-array field). */
  arrayLength?: number;
  /** Optional explicit C++ `alignas(16)` specifier (applied in `cpp_msvc` layout). */
  alignAs16?: boolean;
}

export interface StructTypeMeta {
  type: StructFieldType;
  label: string;
  hlslType: string;
  cppType: string;
  /** Raw contiguous payload size of a single element in bytes (no cbuffer row padding). */
  scalarSize: number;
  /** Natural scalar/component alignment in bytes (4 for all 32-bit Violet math types). */
  naturalAlignment: number;
  /** Number of rows (1 for scalar/vector, 3 for float3x3, 4 for float4x4). */
  rows: number;
  /** Bytes per row (4, 8, 12, or 16). */
  rowBytes: number;
  category: 'scalar' | 'vec2' | 'vec3' | 'vec4' | 'matrix';
  defaultCppLiteral: string;
}

export interface LayoutTargetMeta {
  id: LayoutTarget;
  label: string;
  shortLabel: string;
  description: string;
}

export const LAYOUT_TARGETS: Record<LayoutTarget, LayoutTargetMeta> = {
  hlsl_byte_address: {
    id: 'hlsl_byte_address',
    label: 'HLSL ByteAddressBuffer.Load<T>',
    shortLabel: 'HLSL Scalar',
    description:
      'Violet Engine bindless scalar layout (4-byte alignment for scalars/vectors, tight packing matching scene.material_buffer).',
  },
  hlsl_cbuffer: {
    id: 'hlsl_cbuffer',
    label: 'HLSL cbuffer / ConstantBuffer<T>',
    shortLabel: 'HLSL cbuffer',
    description:
      'DXC constant buffer rules: fields cannot cross 16-byte register boundaries, arrays/matrices align to 16 bytes, struct size padded to multiple of 16 bytes.',
  },
  cpp_msvc: {
    id: 'cpp_msvc',
    label: 'C++20 MSVC / Clang (Violet)',
    shortLabel: 'C++20 MSVC',
    description:
      'Natural C++20 struct layout for violet::vec2f/vec3f/vec4f/mat4f & std::uint32_t with optional per-field alignas(16).',
  },
};

export const STRUCT_FIELD_TYPES: readonly StructFieldType[] = [
  'float',
  'int',
  'uint',
  'float2',
  'float3',
  'float4',
  'int2',
  'int3',
  'int4',
  'uint2',
  'uint3',
  'uint4',
  'float3x3',
  'float4x4',
];

export const STRUCT_TYPE_META: Record<StructFieldType, StructTypeMeta> = {
  float: {
    type: 'float',
    label: 'float',
    hlslType: 'float',
    cppType: 'float',
    scalarSize: 4,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 4,
    category: 'scalar',
    defaultCppLiteral: '0.0f',
  },
  int: {
    type: 'int',
    label: 'int',
    hlslType: 'int',
    cppType: 'std::int32_t',
    scalarSize: 4,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 4,
    category: 'scalar',
    defaultCppLiteral: '0',
  },
  uint: {
    type: 'uint',
    label: 'uint',
    hlslType: 'uint',
    cppType: 'std::uint32_t',
    scalarSize: 4,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 4,
    category: 'scalar',
    defaultCppLiteral: '0u',
  },
  float2: {
    type: 'float2',
    label: 'float2',
    hlslType: 'float2',
    cppType: 'violet::vec2f',
    scalarSize: 8,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 8,
    category: 'vec2',
    defaultCppLiteral: '{0.0f, 0.0f}',
  },
  float3: {
    type: 'float3',
    label: 'float3',
    hlslType: 'float3',
    cppType: 'violet::vec3f',
    scalarSize: 12,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 12,
    category: 'vec3',
    defaultCppLiteral: '{0.0f, 0.0f, 0.0f}',
  },
  float4: {
    type: 'float4',
    label: 'float4',
    hlslType: 'float4',
    cppType: 'violet::vec4f',
    scalarSize: 16,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 16,
    category: 'vec4',
    defaultCppLiteral: '{0.0f, 0.0f, 0.0f, 1.0f}',
  },
  int2: {
    type: 'int2',
    label: 'int2',
    hlslType: 'int2',
    cppType: 'violet::vec2i',
    scalarSize: 8,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 8,
    category: 'vec2',
    defaultCppLiteral: '{0, 0}',
  },
  int3: {
    type: 'int3',
    label: 'int3',
    hlslType: 'int3',
    cppType: 'violet::vec3i',
    scalarSize: 12,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 12,
    category: 'vec3',
    defaultCppLiteral: '{0, 0, 0}',
  },
  int4: {
    type: 'int4',
    label: 'int4',
    hlslType: 'int4',
    cppType: 'violet::vec4i',
    scalarSize: 16,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 16,
    category: 'vec4',
    defaultCppLiteral: '{0, 0, 0, 0}',
  },
  uint2: {
    type: 'uint2',
    label: 'uint2',
    hlslType: 'uint2',
    cppType: 'violet::vec2u',
    scalarSize: 8,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 8,
    category: 'vec2',
    defaultCppLiteral: '{0u, 0u}',
  },
  uint3: {
    type: 'uint3',
    label: 'uint3',
    hlslType: 'uint3',
    cppType: 'violet::vec3u',
    scalarSize: 12,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 12,
    category: 'vec3',
    defaultCppLiteral: '{0u, 0u, 0u}',
  },
  uint4: {
    type: 'uint4',
    label: 'uint4',
    hlslType: 'uint4',
    cppType: 'violet::vec4u',
    scalarSize: 16,
    naturalAlignment: 4,
    rows: 1,
    rowBytes: 16,
    category: 'vec4',
    defaultCppLiteral: '{0u, 0u, 0u, 0u}',
  },
  float3x3: {
    type: 'float3x3',
    label: 'float3x3',
    hlslType: 'float3x3',
    cppType: 'violet::mat3f',
    scalarSize: 36,
    naturalAlignment: 4,
    rows: 3,
    rowBytes: 12,
    category: 'matrix',
    defaultCppLiteral: '{}',
  },
  float4x4: {
    type: 'float4x4',
    label: 'float4x4',
    hlslType: 'float4x4',
    cppType: 'violet::mat4f',
    scalarSize: 64,
    naturalAlignment: 4,
    rows: 4,
    rowBytes: 16,
    category: 'matrix',
    defaultCppLiteral: '{}',
  },
};

export interface ComputedFieldLayout {
  field: StructField;
  /** Byte offset from the start of the struct. */
  offset: number;
  /** Total occupied bytes from `offset` to end of this field (including internal cbuffer row/array stride padding). */
  size: number;
  /** Useful data bytes without internal matrix/array padding (`scalarSize * arrayCount`). */
  payloadSize: number;
  /** Effective alignment requirement in bytes under this target ruleset. */
  alignment: number;
  /** Implicit padding bytes inserted immediately before this field. */
  paddingBefore: number;
  /** Internal padding bytes inside this field (e.g. cbuffer float3x3 row gaps or array 16-byte element stride). */
  internalPadding: number;
  /** 16-byte register index where this field begins (`Math.floor(offset / 16)`). */
  registerSlot: number;
  /** 16-byte register index where this field ends. */
  endRegisterSlot: number;
  /** True if any scalar/vector element or matrix row crosses a 16-byte register boundary. */
  crosses16ByteBoundary: boolean;
  /** Effective normalized array count (`>= 1`). */
  arrayCount: number;
  /** Stride in bytes between consecutive array elements (equals `size` for non-arrays). */
  elementStride: number;
}

export interface ComputedStructLayout {
  target: LayoutTarget;
  fields: ComputedFieldLayout[];
  /** Total struct size in bytes including trailing alignment padding. */
  totalSize: number;
  /** Trailing padding bytes after the final field to satisfy struct alignment. */
  tailPadding: number;
  /** Total non-payload bytes (`sum(paddingBefore) + sum(internalPadding) + tailPadding`). */
  wastedPaddingBytes: number;
  /** Useful payload bytes (`totalSize - wastedPaddingBytes`). */
  usefulPayloadBytes: number;
  /** Packing efficiency in percent (`0..100`, 1 decimal precision). */
  efficiencyPct: number;
  /** Struct alignment in bytes. */
  structAlignment: number;
  /** Number of 16-byte register rows needed to cover `totalSize`. */
  registerCount: number;
}

export type MemorySegmentKind = 'field' | 'padding' | 'internal_padding' | 'tail_padding';

export interface MemoryRowSegment {
  kind: MemorySegmentKind;
  /** Start byte index within the 16-byte row (`0..15`). */
  colStart: number;
  /** Number of bytes spanned in this row (`1..16`). */
  colSpan: number;
  /** Absolute start byte offset within the struct. */
  byteStart: number;
  /** Absolute end byte offset (exclusive) within the struct. */
  byteEnd: number;
  /** Field id when `kind === 'field'` or `kind === 'internal_padding'`. */
  fieldId?: string;
  fieldName?: string;
  fieldType?: StructFieldType;
  fieldIndex?: number;
  /** True if this is the first visual slice of a field (used for primary label). */
  isFirstSlice?: boolean;
  /** Optional continuation tag (e.g. `row 1`, `[2]`, `cont.`). */
  sliceTag?: string;
  /** True if the owning field crosses a 16-byte boundary. */
  crosses16ByteBoundary?: boolean;
}

export interface MemoryRow {
  /** 16-byte register row index (`0, 1, 2, ...`). */
  rowIndex: number;
  /** Byte offset of the start of this row (`rowIndex * 16`). */
  baseOffset: number;
  /** Active byte count represented in this row (`<= 16`; `< 16` only on final row of non-16B-padded structs). */
  activeBytes: number;
  segments: MemoryRowSegment[];
}

export type LayoutDiagnosticSeverity = 'error' | 'warning' | 'info';

export type LayoutDiagnosticCode =
  | 'OFFSET_MISMATCH'
  | 'SIZE_MISMATCH'
  | 'TOTAL_SIZE_MISMATCH'
  | 'PADDING_HOLE'
  | 'STRADDLE_HAZARD'
  | 'ARRAY_CBUFFER_STRIDE'
  | 'PACKING_OPPORTUNITY';

export interface LayoutDiagnostic {
  id: string;
  severity: LayoutDiagnosticSeverity;
  code: LayoutDiagnosticCode;
  fieldId?: string;
  fieldName?: string;
  message: string;
  suggestion?: string;
}

export interface FieldComparison {
  fieldId: string;
  fieldName: string;
  left: ComputedFieldLayout;
  right: ComputedFieldLayout;
  offsetMismatch: boolean;
  sizeMismatch: boolean;
  offsetDelta: number;
  sizeDelta: number;
}

export interface StructAnalysisReport {
  leftTarget: LayoutTarget;
  rightTarget: LayoutTarget;
  leftLayout: ComputedStructLayout;
  rightLayout: ComputedStructLayout;
  allLayouts: Record<LayoutTarget, ComputedStructLayout>;
  fieldComparisons: FieldComparison[];
  mismatchedFieldIds: string[];
  totalSizeMismatch: boolean;
  diagnostics: LayoutDiagnostic[];
  hasErrors: boolean;
  hasWarnings: boolean;
}

export interface AutoPackResult {
  fields: StructField[];
  changed: boolean;
  beforeCbufferSize: number;
  afterCbufferSize: number;
  bytesSavedCbuffer: number;
  beforeMismatches: number;
  afterMismatches: number;
  mismatchesFixed: number;
  beforeWastedBytes: number;
  afterWastedBytes: number;
}

export interface StructPreset {
  id: string;
  label: string;
  structName: string;
  description: string;
  recommendedLeft: LayoutTarget;
  recommendedRight: LayoutTarget;
  fields: StructField[];
}

/** Deterministic high-contrast field swatch palette for dark editor UI. */
export const FIELD_COLOR_PALETTE: readonly {
  bg: string;
  border: string;
  text: string;
  dot: string;
}[] = [
  {
    bg: 'bg-violet-500/25',
    border: 'border-violet-400/60',
    text: 'text-violet-100',
    dot: 'bg-violet-400',
  },
  {
    bg: 'bg-sky-500/25',
    border: 'border-sky-400/60',
    text: 'text-sky-100',
    dot: 'bg-sky-400',
  },
  {
    bg: 'bg-emerald-500/25',
    border: 'border-emerald-400/60',
    text: 'text-emerald-100',
    dot: 'bg-emerald-400',
  },
  {
    bg: 'bg-amber-500/25',
    border: 'border-amber-400/60',
    text: 'text-amber-100',
    dot: 'bg-amber-400',
  },
  {
    bg: 'bg-cyan-500/25',
    border: 'border-cyan-400/60',
    text: 'text-cyan-100',
    dot: 'bg-cyan-400',
  },
  {
    bg: 'bg-fuchsia-500/25',
    border: 'border-fuchsia-400/60',
    text: 'text-fuchsia-100',
    dot: 'bg-fuchsia-400',
  },
  {
    bg: 'bg-lime-500/25',
    border: 'border-lime-400/60',
    text: 'text-lime-100',
    dot: 'bg-lime-400',
  },
  {
    bg: 'bg-orange-500/25',
    border: 'border-orange-400/60',
    text: 'text-orange-100',
    dot: 'bg-orange-400',
  },
];

export function getFieldColor(index: number) {
  return FIELD_COLOR_PALETTE[Math.abs(index) % FIELD_COLOR_PALETTE.length];
}
