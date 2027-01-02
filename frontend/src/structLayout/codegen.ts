import { computeStructLayout } from './layoutEngine';
import {
  LAYOUT_TARGETS,
  STRUCT_TYPE_META,
  type ComputedStructLayout,
  type LayoutTarget,
  type StructField,
} from './types';

const RESERVED_IDENTIFIERS = new Set([
  'alignas',
  'auto',
  'bool',
  'break',
  'case',
  'cbuffer',
  'class',
  'const',
  'continue',
  'default',
  'double',
  'else',
  'enum',
  'false',
  'float',
  'float2',
  'float3',
  'float4',
  'float3x3',
  'float4x4',
  'for',
  'if',
  'int',
  'int2',
  'int3',
  'int4',
  'matrix',
  'namespace',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'struct',
  'switch',
  'true',
  'uint',
  'uint2',
  'uint3',
  'uint4',
  'union',
  'void',
  'while',
]);

export function sanitizeStructIdentifier(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  const base = cleaned.length > 0 ? cleaned : fallback;
  const prefixed = /^[0-9]/.test(base) ? `f_${base}` : base;
  return RESERVED_IDENTIFIERS.has(prefixed) ? `${prefixed}_value` : prefixed;
}

function getSafeFieldNames(fields: readonly StructField[]): string[] {
  const used = new Set<string>();
  return fields.map((field, index) => {
    const base = sanitizeStructIdentifier(field.name, `field_${index}`);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  });
}

/**
 * Generates an HLSL `struct` declaration annotated with exact byte offsets, sizes,
 * register slots, and implicit padding comments for either `hlsl_byte_address` or `hlsl_cbuffer`.
 */
export function generateHlslStruct(
  structName: string,
  fields: readonly StructField[],
  target: 'hlsl_byte_address' | 'hlsl_cbuffer' = 'hlsl_byte_address',
): string {
  const safeStructName = sanitizeStructIdentifier(structName, 'shader_constant');
  const layout = computeStructLayout(fields, target);
  const safeNames = getSafeFieldNames(fields);
  const targetMeta = LAYOUT_TARGETS[target];

  const lines: string[] = [
    `// Target: ${targetMeta.label}`,
    `// Total size: ${layout.totalSize} bytes (${layout.registerCount} x 16B reg${layout.registerCount === 1 ? '' : 's'}, ${layout.wastedPaddingBytes}B padding, ${layout.efficiencyPct}% efficiency)`,
    `struct ${safeStructName}`,
    '{',
  ];

  if (layout.fields.length === 0) {
    lines.push('    uint _dummy; // offset: 0, size: 4 (empty struct placeholder)');
  } else {
    layout.fields.forEach((entry, index) => {
      const meta = STRUCT_TYPE_META[entry.field.type];
      const fieldName = safeNames[index];
      const arraySuffix = entry.arrayCount > 1 ? `[${entry.arrayCount}]` : '';

      if (entry.paddingBefore > 0) {
        lines.push(`    // +${entry.paddingBefore} bytes implicit padding`);
      }

      const regNote =
        entry.registerSlot === entry.endRegisterSlot
          ? `c${entry.registerSlot}`
          : `c${entry.registerSlot}..c${entry.endRegisterSlot}`;
      const straddleNote = entry.crosses16ByteBoundary ? ' [crosses 16B boundary]' : '';
      const strideNote =
        entry.internalPadding > 0 ? `, internal pad: ${entry.internalPadding}B` : '';

      lines.push(
        `    ${meta.hlslType} ${fieldName}${arraySuffix}; // offset: ${entry.offset}, size: ${entry.size} (${regNote}${strideNote})${straddleNote}`,
      );
    });

    if (layout.tailPadding > 0) {
      lines.push(`    // +${layout.tailPadding} bytes trailing struct padding`);
    }
  }

  lines.push('};');
  return `${lines.join('\n')}\n`;
}

export interface StaticAssertOptions {
  /** Target layout whose byte offsets & total size the `static_assert` statements enforce. */
  referenceTarget?: LayoutTarget;
  /** Optional precomputed reference layout (overrides `referenceTarget`). */
  referenceLayout?: ComputedStructLayout;
}

/**
 * Generates C++20 `static_assert(sizeof(...) == ...)` and `offsetof(...)` layout guards
 * verifying that the C++ struct matches the chosen GPU/C++ ABI byte-for-byte at compile time.
 */
export function generateStaticAsserts(
  structName: string,
  fields: readonly StructField[],
  options: StaticAssertOptions = {},
): string {
  const safeStructName = sanitizeStructIdentifier(structName, 'shader_constant');
  const referenceLayout =
    options.referenceLayout ??
    computeStructLayout(fields, options.referenceTarget ?? 'cpp_msvc');
  const safeNames = getSafeFieldNames(fields);
  const targetLabel = LAYOUT_TARGETS[referenceLayout.target].shortLabel;

  if (referenceLayout.fields.length === 0) {
    return `static_assert(sizeof(${safeStructName}) == 4, "${safeStructName} placeholder size");\n`;
  }

  const lines: string[] = [
    `// ABI layout guards verified against ${targetLabel}`,
    `static_assert(sizeof(${safeStructName}) == ${referenceLayout.totalSize}, "${safeStructName} size mismatch with ${targetLabel}");`,
  ];

  referenceLayout.fields.forEach((entry, index) => {
    const fieldName = safeNames[index];
    lines.push(
      `static_assert(offsetof(${safeStructName}, ${fieldName}) == ${entry.offset}, "${safeStructName}::${fieldName} offset mismatch");`,
    );
  });

  return `${lines.join('\n')}\n`;
}

export interface GenerateCppStructOptions {
  includeStaticAsserts?: boolean;
  /** Target layout to enforce in `static_assert` guards (defaults to `cpp_msvc`). */
  assertReferenceTarget?: LayoutTarget;
  /** Include `#pragma once` and standard Violet header includes. */
  includeHeaders?: boolean;
}

/**
 * Generates a Violet-Engine-style C++20 struct (`violet::vec3f`, `std::uint32_t`, Allman braces,
 * inline byte-offset comments, and optional `static_assert` `sizeof`/`offsetof` guards).
 */
export function generateCppStruct(
  structName: string,
  fields: readonly StructField[],
  options: GenerateCppStructOptions = {},
): string {
  const includeStaticAsserts = options.includeStaticAsserts ?? true;
  const includeHeaders = options.includeHeaders ?? true;
  const safeStructName = sanitizeStructIdentifier(structName, 'shader_constant');
  const cppLayout = computeStructLayout(fields, 'cpp_msvc');
  const safeNames = getSafeFieldNames(fields);

  const lines: string[] = [];

  if (includeHeaders) {
    lines.push('#pragma once');
    lines.push('');
    lines.push('#include "math/types.hpp"');
    lines.push('#include <cstddef>');
    lines.push('#include <cstdint>');
    lines.push('');
  }

  lines.push(
    `// C++20 MSVC/Clang natural layout: ${cppLayout.totalSize} bytes (alignof: ${cppLayout.structAlignment}, ${cppLayout.wastedPaddingBytes}B padding)`,
  );
  lines.push(`struct ${safeStructName}`);
  lines.push('{');

  if (cppLayout.fields.length === 0) {
    lines.push('    std::uint32_t _dummy{0u}; // offset: 0, size: 4');
  } else {
    cppLayout.fields.forEach((entry, index) => {
      const meta = STRUCT_TYPE_META[entry.field.type];
      const fieldName = safeNames[index];
      const alignPrefix = entry.field.alignAs16 ? 'alignas(16) ' : '';
      const arraySuffix = entry.arrayCount > 1 ? `[${entry.arrayCount}]` : '';
      const initSuffix =
        entry.arrayCount > 1
          ? '{}'
          : meta.defaultCppLiteral.startsWith('{')
            ? meta.defaultCppLiteral
            : `{${meta.defaultCppLiteral}}`;

      if (entry.paddingBefore > 0) {
        lines.push(`    // +${entry.paddingBefore} bytes implicit C++ alignment padding`);
      }

      const straddleNote = entry.crosses16ByteBoundary ? ' [crosses 16B boundary]' : '';
      lines.push(
        `    ${alignPrefix}${meta.cppType} ${fieldName}${arraySuffix}${initSuffix}; // offset: ${entry.offset}, size: ${entry.size}${straddleNote}`,
      );
    });

    if (cppLayout.tailPadding > 0) {
      lines.push(`    // +${cppLayout.tailPadding} bytes trailing C++ alignment padding`);
    }
  }

  lines.push('};');

  if (includeStaticAsserts) {
    lines.push('');
    const asserts = generateStaticAsserts(safeStructName, fields, {
      referenceTarget: options.assertReferenceTarget ?? 'cpp_msvc',
    }).trimEnd();
    lines.push(asserts);
  }

  return `${lines.join('\n')}\n`;
}
