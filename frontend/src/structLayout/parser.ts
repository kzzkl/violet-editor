import type { StructField, StructFieldType } from './types';

export interface ParseStructResult {
  ok: boolean;
  structName: string | null;
  detectedLanguage: 'hlsl' | 'cpp' | 'unknown';
  fields: StructField[];
  warnings: string[];
  errors: string[];
}

const TYPE_ALIAS_MAP: Record<string, { type: StructFieldType; lang: 'hlsl' | 'cpp' | 'both' }> = {
  // Scalars
  float: { type: 'float', lang: 'both' },
  float32_t: { type: 'float', lang: 'hlsl' },
  int: { type: 'int', lang: 'both' },
  int32: { type: 'int', lang: 'cpp' },
  int32_t: { type: 'int', lang: 'cpp' },
  'std::int32_t': { type: 'int', lang: 'cpp' },
  uint: { type: 'uint', lang: 'hlsl' },
  dword: { type: 'uint', lang: 'hlsl' },
  uint32: { type: 'uint', lang: 'cpp' },
  uint32_t: { type: 'uint', lang: 'cpp' },
  'std::uint32_t': { type: 'uint', lang: 'cpp' },

  // Float vectors
  float2: { type: 'float2', lang: 'hlsl' },
  float3: { type: 'float3', lang: 'hlsl' },
  float4: { type: 'float4', lang: 'hlsl' },
  vec2f: { type: 'float2', lang: 'cpp' },
  vec3f: { type: 'float3', lang: 'cpp' },
  vec4f: { type: 'float4', lang: 'cpp' },
  'violet::vec2f': { type: 'float2', lang: 'cpp' },
  'violet::vec3f': { type: 'float3', lang: 'cpp' },
  'violet::vec4f': { type: 'float4', lang: 'cpp' },
  vec2: { type: 'float2', lang: 'cpp' },
  vec3: { type: 'float3', lang: 'cpp' },
  vec4: { type: 'float4', lang: 'cpp' },
  'glm::vec2': { type: 'float2', lang: 'cpp' },
  'glm::vec3': { type: 'float3', lang: 'cpp' },
  'glm::vec4': { type: 'float4', lang: 'cpp' },
  xmfloat2: { type: 'float2', lang: 'cpp' },
  xmfloat3: { type: 'float3', lang: 'cpp' },
  xmfloat4: { type: 'float4', lang: 'cpp' },
  'directx::xmfloat2': { type: 'float2', lang: 'cpp' },
  'directx::xmfloat3': { type: 'float3', lang: 'cpp' },
  'directx::xmfloat4': { type: 'float4', lang: 'cpp' },

  // Int vectors
  int2: { type: 'int2', lang: 'hlsl' },
  int3: { type: 'int3', lang: 'hlsl' },
  int4: { type: 'int4', lang: 'hlsl' },
  vec2i: { type: 'int2', lang: 'cpp' },
  vec3i: { type: 'int3', lang: 'cpp' },
  vec4i: { type: 'int4', lang: 'cpp' },
  'violet::vec2i': { type: 'int2', lang: 'cpp' },
  'violet::vec3i': { type: 'int3', lang: 'cpp' },
  'violet::vec4i': { type: 'int4', lang: 'cpp' },
  'glm::ivec2': { type: 'int2', lang: 'cpp' },
  'glm::ivec3': { type: 'int3', lang: 'cpp' },
  'glm::ivec4': { type: 'int4', lang: 'cpp' },
  xmint2: { type: 'int2', lang: 'cpp' },
  xmint3: { type: 'int3', lang: 'cpp' },
  xmint4: { type: 'int4', lang: 'cpp' },

  // Uint vectors
  uint2: { type: 'uint2', lang: 'hlsl' },
  uint3: { type: 'uint3', lang: 'hlsl' },
  uint4: { type: 'uint4', lang: 'hlsl' },
  vec2u: { type: 'uint2', lang: 'cpp' },
  vec3u: { type: 'uint3', lang: 'cpp' },
  vec4u: { type: 'uint4', lang: 'cpp' },
  'violet::vec2u': { type: 'uint2', lang: 'cpp' },
  'violet::vec3u': { type: 'uint3', lang: 'cpp' },
  'violet::vec4u': { type: 'uint4', lang: 'cpp' },
  'glm::uvec2': { type: 'uint2', lang: 'cpp' },
  'glm::uvec3': { type: 'uint3', lang: 'cpp' },
  'glm::uvec4': { type: 'uint4', lang: 'cpp' },
  xmuint2: { type: 'uint2', lang: 'cpp' },
  xmuint3: { type: 'uint3', lang: 'cpp' },
  xmuint4: { type: 'uint4', lang: 'cpp' },

  // Matrices
  float3x3: { type: 'float3x3', lang: 'hlsl' },
  mat3f: { type: 'float3x3', lang: 'cpp' },
  'violet::mat3f': { type: 'float3x3', lang: 'cpp' },
  mat3: { type: 'float3x3', lang: 'cpp' },
  'glm::mat3': { type: 'float3x3', lang: 'cpp' },
  xmfloat3x3: { type: 'float3x3', lang: 'cpp' },
  'directx::xmfloat3x3': { type: 'float3x3', lang: 'cpp' },

  float4x4: { type: 'float4x4', lang: 'hlsl' },
  matrix: { type: 'float4x4', lang: 'hlsl' },
  mat4f: { type: 'float4x4', lang: 'cpp' },
  'violet::mat4f': { type: 'float4x4', lang: 'cpp' },
  mat4: { type: 'float4x4', lang: 'cpp' },
  'glm::mat4': { type: 'float4x4', lang: 'cpp' },
  xmfloat4x4: { type: 'float4x4', lang: 'cpp' },
  'directx::xmfloat4x4': { type: 'float4x4', lang: 'cpp' },
};

const IGNORED_QUALIFIERS = new Set([
  'const',
  'static',
  'uniform',
  'row_major',
  'column_major',
  'precise',
  'nointerpolation',
  'mutable',
  'volatile',
  'extern',
  'inline',
]);

function stripCommentsAndPreprocessor(source: string): string {
  // Remove block comments while preserving line breaks for readable diagnostics.
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
  // Remove single-line comments.
  const withoutLine = withoutBlock.replace(/\/\/[^\n]*/g, '');
  // Remove preprocessor directives (#pragma, #include, #ifndef, #define, #endif).
  return withoutLine.replace(/^\s*#[^\n]*/gm, '');
}

function findMatchingBrace(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Extracts the primary `struct` / `cbuffer` name and body if present, otherwise returns
 * the raw source as bare member declarations.
 */
function extractStructBody(cleaned: string): {
  structName: string | null;
  body: string;
  isCbufferKeyword: boolean;
} {
  const headerRegex = /\b(struct|cbuffer)\s+([A-Za-z_][A-Za-z0-9_]*)[^{;]*\{/g;
  const match = headerRegex.exec(cleaned);
  if (!match) {
    return { structName: null, body: cleaned, isCbufferKeyword: false };
  }

  const openBraceIndex = match.index + match[0].length - 1;
  const closeBraceIndex = findMatchingBrace(cleaned, openBraceIndex);
  if (closeBraceIndex === -1) {
    return {
      structName: match[2],
      body: cleaned.slice(openBraceIndex + 1),
      isCbufferKeyword: match[1] === 'cbuffer',
    };
  }

  return {
    structName: match[2],
    body: cleaned.slice(openBraceIndex + 1, closeBraceIndex),
    isCbufferKeyword: match[1] === 'cbuffer',
  };
}

/**
 * Splits a struct body into top-level member declaration statements, skipping nested
 * `struct`/`class`/`enum` definitions and inline member function bodies while preserving
 * C++ brace initializers (e.g. `violet::vec3f albedo{1.0f, 1.0f, 1.0f};`).
 */
function extractMemberStatements(body: string): { statements: string[]; skippedCount: number } {
  const statements: string[] = [];
  let skippedCount = 0;
  let current = '';
  let i = 0;

  while (i < body.length) {
    const ch = body[i];

    if (ch === '{') {
      const closeIndex = findMatchingBrace(body, i);
      if (closeIndex === -1) {
        current += body.slice(i);
        break;
      }

      const trimmedPrefix = current.trim();
      const isNestedTypeDef = /^(?:(?:public|private|protected)\s*:\s*)?(struct|class|union|enum)\b/.test(
        trimmedPrefix,
      );
      const isMethodBody = /\)\s*(?:const)?\s*(?:noexcept)?\s*(?:override)?\s*$/.test(
        trimmedPrefix,
      );

      if (isNestedTypeDef || isMethodBody) {
        // Skip nested type or member method entirely.
        skippedCount += 1;
        current = '';
        i = closeIndex + 1;
        // Consume optional trailing semicolon after nested struct definition.
        while (i < body.length && /\s/.test(body[i])) i += 1;
        if (body[i] === ';') i += 1;
        continue;
      }

      // Brace initializer on a field (e.g. `vec3f albedo{1.0f, 0.0f, 0.0f};`) — preserve inside statement.
      current += body.slice(i, closeIndex + 1);
      i = closeIndex + 1;
      continue;
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }

  return { statements, skippedCount };
}

function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '<') angleDepth += 1;
    else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);

    if (
      ch === ',' &&
      braceDepth === 0 &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      parts.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function resolveTypeToken(rawType: string): {
  type: StructFieldType;
  lang: 'hlsl' | 'cpp' | 'both';
} | null {
  const normalized = rawType.replace(/\s+/g, '').toLowerCase();

  // HLSL template vector<float, 3> / matrix<float, 4, 4>
  const vecTemplate = /^vector<(float|int|uint),([234])>$/.exec(normalized);
  if (vecTemplate) {
    const key = `${vecTemplate[1]}${vecTemplate[2]}` as StructFieldType;
    return { type: key, lang: 'hlsl' };
  }
  const matTemplate = /^matrix<float,([34]),([34])>$/.exec(normalized);
  if (matTemplate && matTemplate[1] === matTemplate[2]) {
    const key = `float${matTemplate[1]}x${matTemplate[2]}` as StructFieldType;
    return { type: key, lang: 'hlsl' };
  }

  return TYPE_ALIAS_MAP[normalized] ?? null;
}

/**
 * Parses either an HLSL `struct`/`cbuffer` or C++20 `struct` snippet (or bare field lines)
 * into strongly-typed `StructField[]` definitions for the Struct Layout Inspector.
 */
export function parseStructFields(source: string): ParseStructResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const fields: StructField[] = [];

  if (source.trim().length === 0) {
    return {
      ok: false,
      structName: null,
      detectedLanguage: 'unknown',
      fields: [],
      warnings,
      errors: ['Input source is empty. Paste an HLSL or C++ struct definition.'],
    };
  }

  const cleaned = stripCommentsAndPreprocessor(source);
  const { structName, body, isCbufferKeyword } = extractStructBody(cleaned);
  const { statements, skippedCount } = extractMemberStatements(body);

  let hlslVotes = isCbufferKeyword ? 2 : 0;
  let cppVotes = 0;

  if (skippedCount > 0) {
    warnings.push(
      `Skipped ${skippedCount} nested struct/method block${skippedCount > 1 ? 's' : ''} inside the struct body.`,
    );
  }

  let fieldIndex = 0;

  for (const rawStmt of statements) {
    // Strip leading C++ access labels (`public:`, `private:`, `protected:`).
    let stmt = rawStmt.replace(/^(?:(?:public|private|protected)\s*:\s*)+/g, '').trim();
    if (stmt.length === 0) continue;

    // Skip C++ compile-time guards, aliases, and friend declarations.
    if (/^(static_assert|using|typedef|friend|constexpr)\b/.test(stmt)) {
      if (stmt.startsWith('static_assert')) cppVotes += 1;
      continue;
    }

    // Parse optional `alignas(N)` specifier.
    let alignAs16 = false;
    const alignMatch = /\balignas\s*\(\s*(\d+)\s*\)/.exec(stmt);
    if (alignMatch) {
      cppVotes += 2;
      const alignVal = Number.parseInt(alignMatch[1], 10);
      if (alignVal >= 16) {
        alignAs16 = true;
      } else if (alignVal > 0 && alignVal !== 4) {
        warnings.push(`Unsupported alignas(${alignVal}) treated as natural alignment.`);
      }
      stmt = stmt.replace(/\balignas\s*\(\s*\d+\s*\)/g, '').trim();
    }

    // Skip standalone function prototypes (contains `(` after stripping alignas/packoffset).
    const withoutSemantics = stmt.replace(/\s*:\s*(?:packoffset\s*\([^)]*\)|[A-Za-z0-9_]+)\s*$/g, '').trim();
    if (withoutSemantics !== stmt) {
      hlslVotes += 1;
    }
    stmt = withoutSemantics;

    // Handle `std::array<TYPE, N> name` syntax.
    const stdArrayMatch = /^(?:std::)?array\s*<\s*([^,>]+?)\s*,\s*(\d+)\s*>\s+(.+)$/.exec(stmt);
    if (stdArrayMatch) {
      cppVotes += 2;
      const [, innerType, countStr, rest] = stdArrayMatch;
      const resolved = resolveTypeToken(innerType);
      if (!resolved) {
        warnings.push(`Skipped unsupported std::array element type "${innerType.trim()}".`);
        continue;
      }
      const cleanName = rest
        .replace(/=[\s\S]*$/, '')
        .replace(/\{[\s\S]*\}$/, '')
        .trim();
      const nameMatch = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(cleanName);
      if (!nameMatch) {
        warnings.push(`Skipped malformed std::array declaration "${rawStmt}".`);
        continue;
      }
      const count = Math.max(1, Number.parseInt(countStr, 10));
      fields.push({
        id: `parsed_${fieldIndex}`,
        name: nameMatch[1],
        type: resolved.type,
        arrayLength: count > 1 ? count : undefined,
        alignAs16: alignAs16 || undefined,
      });
      fieldIndex += 1;
      continue;
    }

    // Reject method declarations (parentheses outside initializers).
    const beforeInit = stmt.replace(/=[\s\S]*$/, '').replace(/\{[\s\S]*\}$/, '').trim();
    if (beforeInit.includes('(')) {
      continue;
    }

    // Strip leading qualifiers (`const`, `row_major`, `uniform`, etc.).
    const tokens = stmt.split(/\s+/);
    let tokenOffset = 0;
    while (tokenOffset < tokens.length && IGNORED_QUALIFIERS.has(tokens[tokenOffset])) {
      tokenOffset += 1;
    }
    const afterQualifiers = tokens.slice(tokenOffset).join(' ').trim();
    if (afterQualifiers.length === 0) continue;

    // Handle two-word C++ `unsigned int` / `signed int` or HLSL `vector<float, 3>`.
    let typeToken = '';
    let declaratorsPart = '';

    const unsignedIntMatch = /^(unsigned|signed)\s+int\b\s*(.*)$/i.exec(afterQualifiers);
    const templateTypeMatch = /^((?:vector|matrix)\s*<[^>]+>)\s+([\s\S]+)$/i.exec(afterQualifiers);
    if (unsignedIntMatch) {
      typeToken = unsignedIntMatch[1].toLowerCase() === 'unsigned' ? 'uint32_t' : 'int32_t';
      declaratorsPart = unsignedIntMatch[2].trim();
      cppVotes += 1;
    } else if (templateTypeMatch) {
      typeToken = templateTypeMatch[1];
      declaratorsPart = templateTypeMatch[2].trim();
      hlslVotes += 1;
    } else {
      const firstSpace = afterQualifiers.search(/\s/);
      if (firstSpace === -1) {
        warnings.push(`Skipped unrecognized line "${rawStmt}".`);
        continue;
      }
      typeToken = afterQualifiers.slice(0, firstSpace).trim();
      declaratorsPart = afterQualifiers.slice(firstSpace).trim();
    }

    const resolved = resolveTypeToken(typeToken);
    if (!resolved) {
      warnings.push(`Skipped unsupported type "${typeToken}" in "${rawStmt}".`);
      continue;
    }
    if (resolved.lang === 'hlsl') hlslVotes += 1;
    else if (resolved.lang === 'cpp') cppVotes += 1;

    const declarators = splitTopLevelCommas(declaratorsPart);
    for (const rawDecl of declarators) {
      // Strip C++ `= expr`, `{expr}`, and HLSL `: SEMANTIC` suffixes on individual declarators.
      const declClean = rawDecl
        .replace(/=[\s\S]*$/, '')
        .replace(/\{[\s\S]*\}$/, '')
        .replace(/\s*:\s*(?:packoffset\s*\([^)]*\)|[A-Za-z0-9_]+)\s*$/, '')
        .trim();

      const declMatch = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\[\s*([^\]]*)\s*\])?$/.exec(declClean);
      if (!declMatch) {
        warnings.push(`Skipped malformed field declarator "${rawDecl}".`);
        continue;
      }

      const name = declMatch[1];
      let arrayLength: number | undefined;
      if (declMatch[2] !== undefined) {
        const parsedLen = Number.parseInt(declMatch[2].trim(), 10);
        if (!Number.isFinite(parsedLen) || parsedLen < 1) {
          warnings.push(
            `Non-numeric array length "[${declMatch[2].trim()}]" on "${name}" defaulted to 1.`,
          );
        } else if (parsedLen > 1) {
          arrayLength = parsedLen;
        }
      }

      fields.push({
        id: `parsed_${fieldIndex}`,
        name,
        type: resolved.type,
        arrayLength,
        alignAs16: alignAs16 || undefined,
      });
      fieldIndex += 1;
    }
  }

  if (fields.length === 0) {
    errors.push('No supported HLSL or C++ struct fields were found in the pasted snippet.');
  }

  const detectedLanguage: ParseStructResult['detectedLanguage'] =
    cppVotes > hlslVotes ? 'cpp' : hlslVotes > cppVotes ? 'hlsl' : fields.length > 0 ? 'hlsl' : 'unknown';

  return {
    ok: fields.length > 0,
    structName,
    detectedLanguage,
    fields,
    warnings,
    errors,
  };
}
