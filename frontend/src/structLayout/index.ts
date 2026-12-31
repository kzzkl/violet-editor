export {
  FIELD_COLOR_PALETTE,
  LAYOUT_TARGETS,
  STRUCT_FIELD_TYPES,
  STRUCT_TYPE_META,
  getFieldColor,
} from './types';
export type {
  AutoPackResult,
  ComputedFieldLayout,
  ComputedStructLayout,
  FieldComparison,
  LayoutDiagnostic,
  LayoutDiagnosticCode,
  LayoutDiagnosticSeverity,
  LayoutTarget,
  LayoutTargetMeta,
  MemoryRow,
  MemoryRowSegment,
  MemorySegmentKind,
  StructAnalysisReport,
  StructField,
  StructFieldType,
  StructPreset,
  StructTypeMeta,
} from './types';

export {
  alignUp,
  buildMemoryRows,
  computeAllStructLayouts,
  computeStructLayout,
  normalizeArrayLength,
} from './layoutEngine';

export { analyzeStructLayout, autoPackFields } from './analyzer';

export { STRUCT_PRESETS, clonePresetFields, getStructPresetById } from './presets';

export { parseStructFields } from './parser';
export type { ParseStructResult } from './parser';

export {
  generateCppStruct,
  generateHlslStruct,
  generateStaticAsserts,
  sanitizeStructIdentifier,
} from './codegen';
export type { GenerateCppStructOptions, StaticAssertOptions } from './codegen';

export {
  consumePendingStructLayoutInspect,
  publishStructLayoutInspect,
  subscribeStructLayoutInspect,
} from './externalLink';
export type { StructLayoutInspectPayload } from './externalLink';
