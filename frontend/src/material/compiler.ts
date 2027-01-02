import {
  canConnectSocketTypes,
  constantFieldToSocketType,
  dimensionToNumericType,
  getEffectiveCustomInputs,
  getNodeDefinition,
  getNodeInputs,
  getNodeOutputs,
  isNumericSocket,
  numericDimension,
} from './nodeRegistry';
import type {
  CompileDiagnostic,
  CompileResult,
  ConstantFieldLayout,
  CustomHlslPinId,
  MaterialEdge,
  MaterialGraph,
  MaterialNode,
  NumericSocketType,
  SamplerPreset,
  SocketDef,
  SocketType,
} from './types';

const RESERVED_IDENTIFIERS = new Set([
  'auto',
  'bool',
  'break',
  'case',
  'class',
  'const',
  'context',
  'continue',
  'default',
  'double',
  'else',
  'false',
  'float',
  'float2',
  'float3',
  'float4',
  'float3x3',
  'float4x4',
  'for',
  'half',
  'if',
  'int',
  'material',
  'mesh',
  'namespace',
  'private',
  'protected',
  'public',
  'return',
  'sampler',
  'static',
  'struct',
  'surface',
  'switch',
  'texture',
  'true',
  'uint',
  'uint2',
  'uint3',
  'uint4',
  'varying',
  'void',
  'while',
]);

const SAMPLER_HELPERS: Record<SamplerPreset, { varName: string; helperCall: string }> = {
  linear_repeat: { varName: 'linear_repeat_sampler', helperCall: 'get_linear_repeat_sampler()' },
  linear_clamp: { varName: 'linear_clamp_sampler', helperCall: 'get_linear_clamp_sampler()' },
  point_repeat: { varName: 'point_repeat_sampler', helperCall: 'get_point_repeat_sampler()' },
  point_clamp: { varName: 'point_clamp_sampler', helperCall: 'get_point_clamp_sampler()' },
};

export function sanitizeIdentifier(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  const base = cleaned.length > 0 ? cleaned : fallback;
  const prefixed = /^[0-9]/.test(base) ? `m_${base}` : base;
  return RESERVED_IDENTIFIERS.has(prefixed) ? `${prefixed}_param` : prefixed;
}

export function formatFloat(value: number): string {
  if (!Number.isFinite(value)) return '0.0';
  const rounded = Number(value.toFixed(5));
  const str = String(rounded);
  return str.includes('.') || str.includes('e') ? str : `${str}.0`;
}

function formatFloatCpp(value: number): string {
  return `${formatFloat(value)}f`;
}

function formatVecLiteral(values: number[]): string {
  if (values.length === 1) return formatFloat(values[0]);
  return `float${values.length}(${values.map(formatFloat).join(', ')})`;
}

export function defaultHlslLiteralForType(type: NumericSocketType): string {
  switch (type) {
    case 'float':
      return '0.0';
    case 'float2':
      return 'float2(0.0, 0.0)';
    case 'float3':
      return 'float3(0.0, 0.0, 0.0)';
    case 'float4':
      return 'float4(0.0, 0.0, 0.0, 1.0)';
  }
}

export interface PreparedCustomHlslNode {
  nodeId: string;
  fnName: string;
  outputType: NumericSocketType;
  inputs: Array<{ id: CustomHlslPinId; name: string; type: NumericSocketType }>;
  bodyLines: string[];
  rawCode: string;
  rawGlslCode?: string;
}

function stripHlslCommentsAndCheckBalance(code: string): {
  stripped: string;
  error: string | null;
} {
  let stripped = '';
  const stack: string[] = [];
  const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  let i = 0;

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') i += 1;
      stripped += ' ';
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < code.length) {
        if (code[i] === '*' && code[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        return { stripped, error: 'Unclosed block comment "/* ... */".' };
      }
      stripped += ' ';
      continue;
    }

    if (ch === '(' || ch === '{' || ch === '[') {
      stack.push(pairs[ch]);
    } else if (ch === ')' || ch === '}' || ch === ']') {
      const expected = stack.pop();
      if (expected !== ch) {
        return { stripped, error: `Unbalanced delimiter "${ch}".` };
      }
    }

    stripped += ch;
    i += 1;
  }

  if (stack.length > 0) {
    return { stripped, error: `Missing closing delimiter "${stack[stack.length - 1]}".` };
  }

  return { stripped, error: null };
}

export function prepareCustomHlslNodes(
  orderedNodeIds: string[],
  nodesById: Map<string, MaterialNode>,
  reservedNames: ReadonlySet<string>,
  diagnostics: CompileDiagnostic[],
): Map<string, PreparedCustomHlslNode> {
  const prepared = new Map<string, PreparedCustomHlslNode>();
  const usedFnNames = new Set<string>([
    ...reservedNames,
    'evaluate_varying',
    'evaluate_surface',
    'varying',
    'surface',
  ]);

  for (const nodeId of orderedNodeIds) {
    const node = nodesById.get(nodeId);
    if (!node || node.kind !== 'custom_hlsl') continue;

    const baseFnName = sanitizeIdentifier(node.params.customFnName, 'custom_expr');
    let fnName = baseFnName;
    if (usedFnNames.has(fnName)) {
      let suffix = 2;
      while (usedFnNames.has(`${baseFnName}_${suffix}`)) {
        suffix += 1;
      }
      fnName = `${baseFnName}_${suffix}`;
      diagnostics.push({
        severity: 'warning',
        code: 'DUPLICATE_CUSTOM_FN_NAME',
        message: `Custom HLSL function name "${baseFnName}" on node ${nodeId} collided; renamed to "${fnName}".`,
        nodeIds: [nodeId],
      });
    }
    usedFnNames.add(fnName);

    const outputType: NumericSocketType = node.params.customOutputType ?? 'float3';
    const rawInputs = getEffectiveCustomInputs(node.params);
    const seenPinNames = new Set<string>();
    const inputs: Array<{ id: CustomHlslPinId; name: string; type: NumericSocketType }> = [];

    for (const pin of rawInputs) {
      const sanitizedPin = sanitizeIdentifier(pin.name, pin.id);
      if (seenPinNames.has(sanitizedPin)) {
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_CUSTOM_HLSL',
          message: `Duplicate input parameter name "${sanitizedPin}" on Custom HLSL node ${nodeId}.`,
          nodeIds: [nodeId],
        });
      }
      seenPinNames.add(sanitizedPin);
      inputs.push({ id: pin.id, name: sanitizedPin, type: pin.type });
    }

    const rawCode = (node.params.customCode ?? '').trim();
    if (rawCode.length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_CUSTOM_HLSL',
        message: `Custom HLSL node ${nodeId} has an empty expression/body.`,
        nodeIds: [nodeId],
      });
      continue;
    }

    if (/^\s*#/m.test(rawCode)) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_CUSTOM_HLSL',
        message: `Custom HLSL node ${nodeId} cannot contain preprocessor directives ("#...").`,
        nodeIds: [nodeId],
      });
      continue;
    }

    const { stripped, error: balanceError } = stripHlslCommentsAndCheckBalance(rawCode);
    if (balanceError) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_CUSTOM_HLSL',
        message: `Custom HLSL syntax issue on node ${nodeId}: ${balanceError}`,
        nodeIds: [nodeId],
      });
      continue;
    }

    const hasReturn = /\breturn\b/.test(stripped);
    let bodyLines: string[];
    if (hasReturn) {
      bodyLines = rawCode.split(/\r?\n/).map((line) => line.trimEnd());
    } else {
      const strippedTrimmed = stripped.trim().replace(/;\s*$/, '');
      if (strippedTrimmed.includes(';')) {
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_CUSTOM_HLSL',
          message: `Custom HLSL node ${nodeId} has multiple statements but no "return" statement.`,
          nodeIds: [nodeId],
        });
        continue;
      }
      const singleExpr = rawCode.replace(/;\s*$/, '').trim();
      bodyLines = [`return ${singleExpr};`];
    }

    prepared.set(nodeId, {
      nodeId,
      fnName,
      outputType,
      inputs,
      bodyLines,
      rawCode,
      rawGlslCode: node.params.customGlslCode,
    });
  }

  return prepared;
}

function buildCustomHlslHelperLines(
  helpers: PreparedCustomHlslNode[],
  asStaticMember: boolean,
): string[] {
  const lines: string[] = [];
  for (const helper of helpers) {
    const paramsSig = helper.inputs.map((inp) => `${inp.type} ${inp.name}`).join(', ');
    const qualifier = asStaticMember ? 'static ' : '';
    lines.push(`${qualifier}${helper.outputType} ${helper.fnName}(${paramsSig})`);
    lines.push('{');
    lines.push(...indentBlock(helper.bodyLines, 4));
    lines.push('}');
    lines.push('');
  }
  return lines;
}

function isSimpleIdentifier(expr: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(expr);
}

function wrapExpr(expr: string): string {
  return isSimpleIdentifier(expr) ? expr : `(${expr})`;
}

export function castNumericExpression(
  expr: string,
  from: NumericSocketType,
  to: NumericSocketType,
): string {
  if (from === to) return expr;

  const fromDim = numericDimension(from);
  const toDim = numericDimension(to);

  if (fromDim === 1) {
    return `((${to})(${expr}))`;
  }

  const wrapped = wrapExpr(expr);
  if (toDim === 1) {
    return `${wrapped}.x`;
  }
  if (fromDim > toDim) {
    const mask = toDim === 2 ? 'xy' : 'xyz';
    return `${wrapped}.${mask}`;
  }

  // Widening a non-scalar vector: pad z with 0.0 and w with 1.0.
  if (fromDim === 2 && toDim === 3) {
    return `float3(${expr}, 0.0)`;
  }
  if (fromDim === 2 && toDim === 4) {
    return `float4(${expr}, 0.0, 1.0)`;
  }
  if (fromDim === 3 && toDim === 4) {
    return `float4(${expr}, 1.0)`;
  }

  return expr;
}

interface TypedExpr {
  expr: string;
  type: SocketType;
  textureFallback?: [number, number, number, number];
}

function parseSwizzleMask(raw: string | undefined): { mask: string; valid: boolean } {
  const trimmed = (raw ?? 'xyz').trim().toLowerCase();
  if (!/^[xyzwrgba]{1,4}$/.test(trimmed)) {
    return { mask: 'xyz', valid: false };
  }
  const normalized = trimmed
    .replace(/r/g, 'x')
    .replace(/g/g, 'y')
    .replace(/b/g, 'z')
    .replace(/a/g, 'w');
  return { mask: normalized, valid: true };
}

function detectCycles(
  nodesById: Map<string, MaterialNode>,
  outgoingEdges: Map<string, MaterialEdge[]>,
): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = [];
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const reportedCycles = new Set<string>();

  const sortedIds = Array.from(nodesById.keys()).sort();

  const dfs = (nodeId: string): void => {
    state.set(nodeId, 1);
    stack.push(nodeId);

    const edges = (outgoingEdges.get(nodeId) ?? []).slice().sort((a, b) =>
      a.target.localeCompare(b.target) || a.id.localeCompare(b.id),
    );

    for (const edge of edges) {
      if (!nodesById.has(edge.target)) continue;
      const nextState = state.get(edge.target) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(edge.target);
        const cycleNodes = [...stack.slice(cycleStart), edge.target];
        const canonicalKey = cycleNodes.slice(0, -1).slice().sort().join(',');
        if (!reportedCycles.has(canonicalKey)) {
          reportedCycles.add(canonicalKey);
          diagnostics.push({
            severity: 'error',
            code: 'CYCLE_DETECTED',
            message: `Cycle detected in material graph: ${cycleNodes.join(' -> ')}`,
            nodeIds: cycleNodes.slice(0, -1),
            edgeId: edge.id,
          });
        }
      } else if (nextState === 0) {
        dfs(edge.target);
      }
    }

    stack.pop();
    state.set(nodeId, 2);
  };

  for (const id of sortedIds) {
    if ((state.get(id) ?? 0) === 0) {
      dfs(id);
    }
  }

  return diagnostics;
}

function collectReachableFromHandles(
  outputNodeId: string,
  handles: string[],
  incomingByTarget: Map<string, MaterialEdge[]>,
): Set<string> {
  const visited = new Set<string>();
  const queue: string[] = [];

  const rootEdges = incomingByTarget.get(outputNodeId) ?? [];
  for (const edge of rootEdges) {
    if (handles.includes(edge.targetHandle) && !visited.has(edge.source)) {
      visited.add(edge.source);
      queue.push(edge.source);
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    const incoming = incomingByTarget.get(current) ?? [];
    for (const edge of incoming) {
      if (!visited.has(edge.source)) {
        visited.add(edge.source);
        queue.push(edge.source);
      }
    }
  }

  return visited;
}

/**
 * Deterministic Kahn topological sort (lexicographic tie-breaking by node ID).
 */
function topologicalSortSubset(
  subsetIds: Set<string>,
  edges: MaterialEdge[],
): string[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of subsetIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  // Deduplicate parallel edges between the same pair of nodes for degree accounting.
  const seenPairs = new Set<string>();
  for (const edge of edges) {
    if (!subsetIds.has(edge.source) || !subsetIds.has(edge.target)) continue;
    const key = `${edge.source}=>${edge.target}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    adj.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) ready.push(id);
  }
  ready.sort();

  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    order.push(id);
    const nexts = adj.get(id) ?? [];
    for (const next of nexts) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        ready.push(next);
        ready.sort();
      }
    }
  }

  return order;
}

function buildErrorResult(
  materialName: string,
  graph: MaterialGraph,
  diagnostics: CompileDiagnostic[],
): CompileResult {
  const banner = diagnostics
    .map((d) => `// [${d.severity.toUpperCase()} ${d.code}] ${d.message}`)
    .join('\n');

  return {
    ok: false,
    materialName,
    fullHlsli: `// Compilation failed for ${materialName}\n${banner}\n`,
    surfaceOnly: `// Compilation failed for ${materialName}\n${banner}\n`,
    cppHeader: `// Compilation failed for ${materialName}\n${banner}\n`,
    diagnostics,
    constantLayout: [],
    activeNodeIds: [],
    prunedNodeIds: graph.nodes.map((n) => n.id).sort(),
    stats: {
      totalNodes: graph.nodes.length,
      activeNodes: 0,
      prunedNodes: graph.nodes.length,
      constantCount: 0,
      constantBytes: 0,
      usesTangentNormal: false,
      usesWorldPositionOffset: false,
      usesTime: false,
    },
  };
}

interface StageEmitOutput {
  lines: string[];
  samplersUsed: Set<SamplerPreset>;
  outputsByNode: Map<string, Map<string, TypedExpr>>;
}

function formatUintLiteral(value: number | undefined): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.floor(value!)) : 0;
  return `${safe}u`;
}

function emitStage(
  stage: 'surface' | 'varying',
  orderedNodeIds: string[],
  nodesById: Map<string, MaterialNode>,
  incomingByTargetHandle: Map<string, MaterialEdge>,
  consumedHandlesByNode: Map<string, Set<string>>,
  constantFieldNameByKey: Map<string, string>,
  customHlslByNodeId: Map<string, PreparedCustomHlslNode>,
  diagnostics: CompileDiagnostic[],
): StageEmitOutput {
  const lines: string[] = [];
  const samplersUsed = new Set<SamplerPreset>();
  const outputsByNode = new Map<string, Map<string, TypedExpr>>();
  let varCounter = 0;

  const allocVar = (prefix: string): string => {
    const name = `${prefix}_${varCounter}`;
    varCounter += 1;
    return name;
  };

  const getInput = (nodeId: string, handleId: string): TypedExpr | null => {
    const edge = incomingByTargetHandle.get(`${nodeId}:${handleId}`);
    if (!edge) return null;
    const upstreamMap = outputsByNode.get(edge.source);
    return upstreamMap?.get(edge.sourceHandle) ?? null;
  };

  const getNumericInput = (
    nodeId: string,
    handleId: string,
    fallbackExpr: string,
    fallbackType: NumericSocketType,
  ): { expr: string; type: NumericSocketType; connected: boolean } => {
    const connected = getInput(nodeId, handleId);
    if (!connected || !isNumericSocket(connected.type)) {
      return { expr: fallbackExpr, type: fallbackType, connected: false };
    }
    return { expr: connected.expr, type: connected.type, connected: true };
  };

  const sampleExprForStage = (texVar: string, samplerVar: string, uvExpr: string): string => {
    // WHY: Vertex shader stage (evaluate_varying) has no screen-space derivatives,
    // so Violet's material_context provides the explicit mip-level overload sample_texture(..., 0.0).
    return stage === 'varying'
      ? `context.sample_texture(${texVar}, ${samplerVar}, ${uvExpr}, 0.0)`
      : `context.sample_texture(${texVar}, ${samplerVar}, ${uvExpr})`;
  };

  const emitTextureSample = (
    texFieldExpr: string | null,
    uvExpr: string,
    sampler: SamplerPreset,
    fallback: [number, number, number, number],
  ): string => {
    const sampleVar = allocVar('tex_sample');
    const fallbackLiteral = formatVecLiteral(fallback);
    if (!texFieldExpr || texFieldExpr === '0u') {
      lines.push(`float4 ${sampleVar} = ${fallbackLiteral};`);
      return sampleVar;
    }

    samplersUsed.add(sampler);
    const samplerVar = SAMPLER_HELPERS[sampler].varName;
    lines.push(`float4 ${sampleVar} = ${fallbackLiteral};`);
    lines.push(`if (${texFieldExpr} != 0)`);
    lines.push('{');
    lines.push(`    Texture2D<float4> ${sampleVar}_tex = ResourceDescriptorHeap[${texFieldExpr}];`);
    lines.push(`    ${sampleVar} = ${sampleExprForStage(`${sampleVar}_tex`, samplerVar, uvExpr)};`);
    lines.push('}');
    return sampleVar;
  };

  for (const nodeId of orderedNodeIds) {
    const node = nodesById.get(nodeId)!;
    const out = new Map<string, TypedExpr>();
    outputsByNode.set(nodeId, out);

    switch (node.kind) {
      case 'material_constant': {
        const fields = node.params.constantFields ?? [];
        for (const field of fields) {
          const memberName = constantFieldNameByKey.get(`${nodeId}:${field.id}`);
          if (!memberName) continue;
          out.set(field.id, {
            expr: memberName,
            type: constantFieldToSocketType(field.type),
          });
        }
        break;
      }

      case 'param_scalar': {
        // Standalone value nodes are embedded directly as inline shader constants (not in Material Constant struct).
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'scalar_const'));
        lines.push(`const float ${v} = ${formatFloat(node.params.scalar ?? 0.5)};`);
        out.set('out', { expr: v, type: 'float' });
        break;
      }

      case 'param_vec2': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'vec2_const'));
        const v2 = node.params.vec2 ?? [1.0, 1.0];
        lines.push(`const float2 ${v} = ${formatVecLiteral([v2[0], v2[1]])};`);
        out.set('out', { expr: v, type: 'float2' });
        break;
      }

      case 'param_vec3': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'vec3_const'));
        const v3 = node.params.vec3 ?? [0.0, 0.0, 0.0];
        lines.push(`const float3 ${v} = ${formatVecLiteral([v3[0], v3[1], v3[2]])};`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }

      case 'param_color3': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'color_const'));
        const c3 = node.params.color3 ?? [1.0, 1.0, 1.0];
        lines.push(`const float3 ${v} = ${formatVecLiteral([c3[0], c3[1], c3[2]])};`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }

      case 'param_uint': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'uint_const'));
        lines.push(`const uint ${v} = ${formatUintLiteral(node.params.uintValue)};`);
        out.set('out', { expr: v, type: 'uint' });
        break;
      }

      case 'param_texture2d': {
        // Legacy standalone Texture2D not connected to Material Constant embeds its fallback color inline.
        const fallback: [number, number, number, number] = node.params.fallbackColor ?? [
          1.0, 1.0, 1.0, 1.0,
        ];
        out.set('tex', { expr: '0u', type: 'texture2d', textureFallback: fallback });

        const consumed = consumedHandlesByNode.get(nodeId);
        const needsSample =
          consumed === undefined ||
          consumed.has('rgb') ||
          consumed.has('rgba') ||
          consumed.has('a');

        if (needsSample) {
          const sampleVar = allocVar(sanitizeIdentifier(node.params.paramName, 'inline_tex'));
          lines.push(`const float4 ${sampleVar} = ${formatVecLiteral(fallback)};`);
          out.set('rgba', { expr: sampleVar, type: 'float4' });
          out.set('rgb', { expr: `${sampleVar}.rgb`, type: 'float3' });
          out.set('a', { expr: `${sampleVar}.a`, type: 'float' });
        }
        break;
      }

      case 'bindless_texture2d': {
        const idxInput = getInput(nodeId, 'index');
        const idxExpr = idxInput && idxInput.type === 'uint' ? idxInput.expr : '0u';
        const fallback: [number, number, number, number] = node.params.fallbackColor ?? [
          1.0, 1.0, 1.0, 1.0,
        ];
        out.set('tex', {
          expr: idxExpr,
          type: 'texture2d',
          textureFallback: fallback,
        });
        break;
      }

      case 'sample_texture2d': {
        const texInput = getInput(nodeId, 'tex');
        const texExpr =
          texInput && (texInput.type === 'texture2d' || texInput.type === 'uint')
            ? texInput.expr
            : null;
        const uvInput = getNumericInput(nodeId, 'uv', 'varying.uv', 'float2');
        const uvExpr = castNumericExpression(uvInput.expr, uvInput.type, 'float2');
        const sampler: SamplerPreset = node.params.sampler ?? 'linear_repeat';
        const fallback: [number, number, number, number] =
          texInput?.textureFallback ?? node.params.fallbackColor ?? [1.0, 1.0, 1.0, 1.0];
        const sampleVar = emitTextureSample(texExpr, uvExpr, sampler, fallback);
        out.set('rgba', { expr: sampleVar, type: 'float4' });
        out.set('rgb', { expr: `${sampleVar}.rgb`, type: 'float3' });
        out.set('a', { expr: `${sampleVar}.a`, type: 'float' });
        break;
      }

      case 'input_uv': {
        out.set('out', { expr: 'varying.uv', type: 'float2' });
        break;
      }

      case 'input_world_pos': {
        out.set('out', { expr: 'varying.position_ws', type: 'float3' });
        break;
      }

      case 'input_world_normal': {
        const v = allocVar('world_n');
        lines.push(`float3 ${v} = normalize(varying.normal_ws);`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }

      case 'input_view_dir': {
        const v = allocVar('view_dir');
        lines.push(`float3 ${v} = normalize(context.camera.position - varying.position_ws);`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }

      case 'input_time': {
        out.set('out', { expr: 'time', type: 'float' });
        break;
      }

      case 'math_add':
      case 'math_sub':
      case 'math_mul':
      case 'math_div': {
        const defaultA = node.kind === 'math_mul' || node.kind === 'math_div' ? 1.0 : 0.0;
        const defaultB = node.kind === 'math_mul' || node.kind === 'math_div' ? 1.0 : 0.0;
        const aIn = getNumericInput(nodeId, 'a', formatFloat(node.params.a ?? defaultA), 'float');
        const bIn = getNumericInput(nodeId, 'b', formatFloat(node.params.b ?? defaultB), 'float');
        const outDim = Math.max(numericDimension(aIn.type), numericDimension(bIn.type)) as
          | 1
          | 2
          | 3
          | 4;
        const outType = dimensionToNumericType(outDim);
        const aExpr = castNumericExpression(aIn.expr, aIn.type, outType);
        const bExpr = castNumericExpression(bIn.expr, bIn.type, outType);

        const opMap = {
          math_add: '+',
          math_sub: '-',
          math_mul: '*',
          math_div: '/',
        } as const;
        const prefixMap = {
          math_add: 'add',
          math_sub: 'sub',
          math_mul: 'mul',
          math_div: 'div',
        } as const;

        const v = allocVar(prefixMap[node.kind]);
        lines.push(`${outType} ${v} = ${aExpr} ${opMap[node.kind]} ${bExpr};`);
        out.set('out', { expr: v, type: outType });
        break;
      }

      case 'math_lerp': {
        const aIn = getNumericInput(nodeId, 'a', formatFloat(node.params.a ?? 0.0), 'float');
        const bIn = getNumericInput(nodeId, 'b', formatFloat(node.params.b ?? 1.0), 'float');
        const tIn = getNumericInput(nodeId, 't', formatFloat(node.params.t ?? 0.5), 'float');
        const outDim = Math.max(
          numericDimension(aIn.type),
          numericDimension(bIn.type),
          numericDimension(tIn.type),
        ) as 1 | 2 | 3 | 4;
        const outType = dimensionToNumericType(outDim);
        const aExpr = castNumericExpression(aIn.expr, aIn.type, outType);
        const bExpr = castNumericExpression(bIn.expr, bIn.type, outType);
        const tExpr = castNumericExpression(tIn.expr, tIn.type, outType);
        const v = allocVar('lerp');
        lines.push(`${outType} ${v} = lerp(${aExpr}, ${bExpr}, ${tExpr});`);
        out.set('out', { expr: v, type: outType });
        break;
      }

      case 'math_clamp': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const minIn = getNumericInput(nodeId, 'min', formatFloat(node.params.min ?? 0.0), 'float');
        const maxIn = getNumericInput(nodeId, 'max', formatFloat(node.params.max ?? 1.0), 'float');
        const outDim = Math.max(
          numericDimension(xIn.type),
          numericDimension(minIn.type),
          numericDimension(maxIn.type),
        ) as 1 | 2 | 3 | 4;
        const outType = dimensionToNumericType(outDim);
        const xExpr = castNumericExpression(xIn.expr, xIn.type, outType);
        const minExpr = castNumericExpression(minIn.expr, minIn.type, outType);
        const maxExpr = castNumericExpression(maxIn.expr, maxIn.type, outType);
        const v = allocVar('clamp');
        lines.push(`${outType} ${v} = clamp(${xExpr}, ${minExpr}, ${maxExpr});`);
        out.set('out', { expr: v, type: outType });
        break;
      }

      case 'math_saturate': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const v = allocVar('sat');
        lines.push(`${xIn.type} ${v} = saturate(${xIn.expr});`);
        out.set('out', { expr: v, type: xIn.type });
        break;
      }

      case 'math_one_minus': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const v = allocVar('one_minus');
        lines.push(`${xIn.type} ${v} = 1.0 - ${wrapExpr(xIn.expr)};`);
        out.set('out', { expr: v, type: xIn.type });
        break;
      }

      case 'math_power': {
        const baseIn = getNumericInput(nodeId, 'base', '1.0', 'float');
        const expIn = getNumericInput(
          nodeId,
          'exp',
          formatFloat(node.params.power ?? 2.0),
          'float',
        );
        const outDim = Math.max(numericDimension(baseIn.type), numericDimension(expIn.type)) as
          | 1
          | 2
          | 3
          | 4;
        const outType = dimensionToNumericType(outDim);
        const baseExpr = castNumericExpression(baseIn.expr, baseIn.type, outType);
        const expExpr = castNumericExpression(expIn.expr, expIn.type, outType);
        const v = allocVar('pow');
        lines.push(`${outType} ${v} = pow(max(${baseExpr}, 1e-5), ${expExpr});`);
        out.set('out', { expr: v, type: outType });
        break;
      }

      case 'math_dot': {
        const aIn = getNumericInput(nodeId, 'a', 'float3(0.0, 0.0, 1.0)', 'float3');
        const bIn = getNumericInput(nodeId, 'b', 'float3(0.0, 0.0, 1.0)', 'float3');
        const dim = Math.max(numericDimension(aIn.type), numericDimension(bIn.type)) as
          | 1
          | 2
          | 3
          | 4;
        const vecType = dimensionToNumericType(dim);
        const aExpr = castNumericExpression(aIn.expr, aIn.type, vecType);
        const bExpr = castNumericExpression(bIn.expr, bIn.type, vecType);
        const v = allocVar('dot');
        lines.push(`float ${v} = dot(${aExpr}, ${bExpr});`);
        out.set('out', { expr: v, type: 'float' });
        break;
      }

      case 'math_normalize': {
        const xIn = getNumericInput(nodeId, 'x', 'float3(0.0, 1.0, 0.0)', 'float3');
        const v = allocVar('norm');
        lines.push(`${xIn.type} ${v} = normalize(${xIn.expr});`);
        out.set('out', { expr: v, type: xIn.type });
        break;
      }

      case 'util_split': {
        const inVal = getNumericInput(nodeId, 'in', 'float4(0.0, 0.0, 0.0, 1.0)', 'float4');
        const asFloat4 = castNumericExpression(inVal.expr, inVal.type, 'float4');
        const v = allocVar('split');
        lines.push(`float4 ${v} = ${asFloat4};`);
        out.set('x', { expr: `${v}.x`, type: 'float' });
        out.set('y', { expr: `${v}.y`, type: 'float' });
        out.set('z', { expr: `${v}.z`, type: 'float' });
        out.set('w', { expr: `${v}.w`, type: 'float' });
        out.set('xy', { expr: `${v}.xy`, type: 'float2' });
        out.set('xyz', { expr: `${v}.xyz`, type: 'float3' });

        const { mask, valid } = parseSwizzleMask(node.params.swizzle);
        if (!valid) {
          diagnostics.push({
            severity: 'warning',
            code: 'INVALID_SWIZZLE',
            message: `Invalid swizzle "${node.params.swizzle ?? ''}" on node ${nodeId}; defaulted to "xyz".`,
            nodeIds: [nodeId],
          });
        }
        const swizType = dimensionToNumericType(mask.length as 1 | 2 | 3 | 4);
        out.set('swizzle', { expr: `${v}.${mask}`, type: swizType });
        break;
      }

      case 'util_combine': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const yIn = getNumericInput(nodeId, 'y', '0.0', 'float');
        const zIn = getNumericInput(nodeId, 'z', '0.0', 'float');
        const wIn = getNumericInput(nodeId, 'w', '1.0', 'float');
        const x = castNumericExpression(xIn.expr, xIn.type, 'float');
        const y = castNumericExpression(yIn.expr, yIn.type, 'float');
        const z = castNumericExpression(zIn.expr, zIn.type, 'float');
        const w = castNumericExpression(wIn.expr, wIn.type, 'float');
        const v = allocVar('combine');
        lines.push(`float4 ${v} = float4(${x}, ${y}, ${z}, ${w});`);
        out.set('xy', { expr: `${v}.xy`, type: 'float2' });
        out.set('xyz', { expr: `${v}.xyz`, type: 'float3' });
        out.set('xyzw', { expr: v, type: 'float4' });
        break;
      }

      case 'util_fresnel': {
        const nIn = getNumericInput(nodeId, 'normal', 'normalize(varying.normal_ws)', 'float3');
        const vIn = getNumericInput(
          nodeId,
          'view_dir',
          'normalize(context.camera.position - varying.position_ws)',
          'float3',
        );
        const pIn = getNumericInput(
          nodeId,
          'power',
          formatFloat(node.params.power ?? 5.0),
          'float',
        );
        const nExpr = castNumericExpression(nIn.expr, nIn.type, 'float3');
        const vExpr = castNumericExpression(vIn.expr, vIn.type, 'float3');
        const pExpr = castNumericExpression(pIn.expr, pIn.type, 'float');
        const res = allocVar('fresnel');
        lines.push(
          `float ${res} = pow(1.0 - saturate(dot(${nExpr}, ${vExpr})), ${pExpr});`,
        );
        out.set('out', { expr: res, type: 'float' });
        break;
      }

      case 'util_normal_unpack': {
        const packedIn = getNumericInput(
          nodeId,
          'packed',
          'float3(0.5, 0.5, 1.0)',
          'float3',
        );
        const strIn = getNumericInput(
          nodeId,
          'strength',
          formatFloat(node.params.strength ?? 1.0),
          'float',
        );
        const packedExpr = castNumericExpression(packedIn.expr, packedIn.type, 'float3');
        const strExpr = castNumericExpression(strIn.expr, strIn.type, 'float');
        const unpacked = allocVar('normal_ts');
        lines.push(`float3 ${unpacked}_raw = ${packedExpr} * 2.0 - 1.0;`);
        lines.push(
          `float3 ${unpacked} = normalize(float3(${unpacked}_raw.xy * ${strExpr}, ${unpacked}_raw.z));`,
        );
        out.set('out', { expr: unpacked, type: 'float3' });
        break;
      }

      case 'custom_hlsl': {
        const prepared = customHlslByNodeId.get(nodeId);
        if (!prepared) break;
        const args = prepared.inputs.map((pin) => {
          const inp = getNumericInput(
            nodeId,
            pin.id,
            defaultHlslLiteralForType(pin.type),
            pin.type,
          );
          return castNumericExpression(inp.expr, inp.type, pin.type);
        });
        const v = allocVar(prepared.fnName);
        lines.push(`${prepared.outputType} ${v} = ${prepared.fnName}(${args.join(', ')});`);
        out.set('out', { expr: v, type: prepared.outputType });
        break;
      }

      case 'pbr_output':
        break;
    }
  }

  return { lines, samplersUsed, outputsByNode };
}

function buildConstantLayout(
  activeOrderedIds: string[],
  nodesById: Map<string, MaterialNode>,
  consumedHandlesByNode: Map<string, Set<string>>,
  textureBoundConstantKeys: Set<string>,
  usesTime: boolean,
  diagnostics: CompileDiagnostic[],
): {
  layout: ConstantFieldLayout[];
  constantFieldNameByKey: Map<string, string>;
  totalBytes: number;
} {
  const layout: ConstantFieldLayout[] = [];
  const constantFieldNameByKey = new Map<string, string>();
  const usedNames = new Set<string>();
  if (usesTime) {
    // Reserve `time` so user params don't collide with the auto-injected `float time;` field.
    usedNames.add('time');
  }

  const reserveUniqueName = (rawName: string | undefined, fallback: string, nodeId: string): string => {
    const base = sanitizeIdentifier(rawName, fallback);
    if (!usedNames.has(base)) {
      usedNames.add(base);
      return base;
    }
    let suffix = 2;
    while (usedNames.has(`${base}_${suffix}`)) {
      suffix += 1;
    }
    const deduped = `${base}_${suffix}`;
    usedNames.add(deduped);
    diagnostics.push({
      severity: 'warning',
      code: 'DUPLICATE_PARAM_NAME',
      message: `Duplicate parameter name "${base}" on node ${nodeId}; renamed to "${deduped}".`,
      nodeIds: [nodeId],
    });
    return deduped;
  };

  let offset = 0;

  const pushField = (
    nodeId: string,
    name: string,
    hlslType: ConstantFieldLayout['hlslType'],
    cppType: ConstantFieldLayout['cppType'],
    size: number,
    isTexture: boolean,
    defaultLiteralCpp: string,
  ): void => {
    const alignment = 4;
    const crosses16ByteBoundary =
      Math.floor(offset / 16) !== Math.floor((offset + size - 1) / 16);
    layout.push({
      name,
      nodeId,
      hlslType,
      cppType,
      isTexture,
      offset,
      size,
      alignment,
      crosses16ByteBoundary,
      defaultLiteralCpp,
    });
    offset += size;
  };

  // ONLY fields exposed on `material_constant` nodes (plus auto-injected `time`) belong
  // in the GPU Material Constant struct; standalone value nodes compile as inline shader constants.
  for (const nodeId of activeOrderedIds) {
    const node = nodesById.get(nodeId)!;
    if (node.kind !== 'material_constant') continue;

    const consumed = consumedHandlesByNode.get(nodeId);
    const fields = node.params.constantFields ?? [];
    for (const field of fields) {
      if (!consumed?.has(field.id)) continue;
      const isTextureHandle =
        field.type === 'uint' && textureBoundConstantKeys.has(`${nodeId}:${field.id}`);
      const fallbackName = isTextureHandle
        ? 'texture_param'
        : field.type === 'uint'
          ? 'uint_param'
          : 'const_param';
      const name = reserveUniqueName(field.name, fallbackName, nodeId);
      constantFieldNameByKey.set(`${nodeId}:${field.id}`, name);

      switch (field.type) {
        case 'float':
          pushField(nodeId, name, 'float', 'float', 4, false, formatFloatCpp(field.scalar ?? 0.5));
          break;
        case 'float2': {
          const v2 = field.vec2 ?? [1.0, 1.0];
          pushField(
            nodeId,
            name,
            'float2',
            'vec2f',
            8,
            false,
            `{${formatFloatCpp(v2[0])}, ${formatFloatCpp(v2[1])}}`,
          );
          break;
        }
        case 'float3': {
          const v3 = field.vec3 ?? [0.0, 0.0, 0.0];
          pushField(
            nodeId,
            name,
            'float3',
            'vec3f',
            12,
            false,
            `{${formatFloatCpp(v3[0])}, ${formatFloatCpp(v3[1])}, ${formatFloatCpp(v3[2])}}`,
          );
          break;
        }
        case 'float4': {
          const v4 = field.vec4 ?? [0.0, 0.0, 0.0, 1.0];
          pushField(
            nodeId,
            name,
            'float4',
            'vec4f',
            16,
            false,
            `{${formatFloatCpp(v4[0])}, ${formatFloatCpp(v4[1])}, ${formatFloatCpp(v4[2])}, ${formatFloatCpp(v4[3])}}`,
          );
          break;
        }
        case 'color3': {
          const c3 = field.color3 ?? [1.0, 1.0, 1.0];
          pushField(
            nodeId,
            name,
            'float3',
            'vec3f',
            12,
            false,
            `{${formatFloatCpp(c3[0])}, ${formatFloatCpp(c3[1])}, ${formatFloatCpp(c3[2])}}`,
          );
          break;
        }
        case 'uint':
          pushField(
            nodeId,
            name,
            'uint',
            'std::uint32_t',
            4,
            isTextureHandle,
            formatUintLiteral(field.uintValue),
          );
          break;
      }
    }
  }

  if (usesTime) {
    const timeNodeId =
      activeOrderedIds.find((id) => nodesById.get(id)?.kind === 'input_time') ?? '__time__';
    pushField(timeNodeId, 'time', 'float', 'float', 4, false, '0.0f');
  }

  return { layout, constantFieldNameByKey, totalBytes: offset };
}

function indentBlock(lines: string[], spaces: number): string[] {
  const pad = ' '.repeat(spaces);
  return lines.map((line) => (line.length > 0 ? `${pad}${line}` : ''));
}

function buildCppHeader(
  materialName: string,
  constantLayout: ConstantFieldLayout[],
  totalBytes: number,
): string {
  const constantStruct = `${materialName}_constant`;
  const lines: string[] = [
    '#pragma once',
    '',
    '#include "graphics/material.hpp"',
    '#include "graphics/resources/texture.hpp"',
    '#include <cstdint>',
    '',
    'namespace violet',
    '{',
    `struct ${constantStruct}`,
    '{',
  ];

  if (constantLayout.length === 0) {
    lines.push('    std::uint32_t _dummy{0u}; // Empty material constant placeholder (4 bytes)');
  } else {
    for (const field of constantLayout) {
      const boundaryNote = field.crosses16ByteBoundary ? ' [crosses 16B boundary]' : '';
      lines.push(
        `    ${field.cppType} ${field.name}${field.defaultLiteralCpp.startsWith('{') ? field.defaultLiteralCpp : `{${field.defaultLiteralCpp}}`}; // offset ${field.offset}, size ${field.size}${boundaryNote}`,
      );
    }
  }

  lines.push('};');
  if (constantLayout.length > 0) {
    lines.push(`static_assert(sizeof(${constantStruct}) == ${totalBytes});`);
  }
  lines.push('');
  lines.push(`class ${materialName} : public material_instance<${constantStruct}>`);
  lines.push('{');
  lines.push('public:');
  lines.push(`    ${materialName}()`);
  lines.push(`        : material_instance("${materialName}")`);
  lines.push('    {');
  lines.push('        set_cull_mode(RHI_CULL_MODE_BACK);');
  lines.push('        set_polygon_mode(RHI_POLYGON_MODE_FILL);');
  lines.push('        set_primitive_topology(RHI_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST);');
  lines.push('        set_surface(SURFACE_TYPE_OPAQUE);');
  lines.push('    }');

  for (const field of constantLayout) {
    lines.push('');
    if (field.isTexture) {
      lines.push(`    void set_${field.name}(texture_2d* texture)`);
      lines.push('    {');
      lines.push(
        `        get_constant().${field.name} = texture != nullptr ? texture->get_srv()->get_bindless() : 0u;`,
      );
      lines.push('    }');
    } else {
      const paramType =
        field.cppType === 'float' || field.cppType === 'std::uint32_t'
          ? field.cppType
          : `const ${field.cppType}&`;
      lines.push(`    void set_${field.name}(${paramType} value)`);
      lines.push('    {');
      lines.push(`        get_constant().${field.name} = value;`);
      lines.push('    }');
      lines.push('');
      lines.push(`    ${field.cppType} get_${field.name}() const`);
      lines.push('    {');
      lines.push(`        return get_constant().${field.name};`);
      lines.push('    }');
    }
  }

  lines.push('};');
  lines.push('} // namespace violet');
  return `${lines.join('\n')}\n`;
}

export function compileMaterialGraph(graph: MaterialGraph): CompileResult {
  const materialName = sanitizeIdentifier(graph.materialName, 'custom_material');
  const diagnostics: CompileDiagnostic[] = [];

  const nodesById = new Map<string, MaterialNode>();
  for (const node of graph.nodes) {
    nodesById.set(node.id, node);
  }

  // 1. Verify master PBR output node.
  const outputNodes = graph.nodes.filter((n) => n.kind === 'pbr_output');
  if (outputNodes.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_OUTPUT',
      message: 'Material graph requires a "PBR Surface Output" node.',
    });
    return buildErrorResult(materialName, graph, diagnostics);
  }
  if (outputNodes.length > 1) {
    diagnostics.push({
      severity: 'error',
      code: 'MULTIPLE_OUTPUTS',
      message: `Material graph has ${outputNodes.length} "PBR Surface Output" nodes; expected exactly 1.`,
      nodeIds: outputNodes.map((n) => n.id),
    });
    return buildErrorResult(materialName, graph, diagnostics);
  }

  const outputNode = outputNodes[0];

  // 2. Validate edges and build adjacency indices.
  const outgoingEdges = new Map<string, MaterialEdge[]>();
  const incomingByTarget = new Map<string, MaterialEdge[]>();
  const incomingByTargetHandle = new Map<string, MaterialEdge>();
  const validEdges: MaterialEdge[] = [];

  // Sort edges deterministically so duplicate target handle tie-breaks are stable.
  const sortedEdges = graph.edges
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const edge of sortedEdges) {
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);

    if (!sourceNode || !targetNode) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_EDGE',
        message: `Edge "${edge.id}" references a missing node (${edge.source} -> ${edge.target}).`,
        edgeId: edge.id,
      });
      continue;
    }

    const sourceDef = getNodeDefinition(sourceNode.kind);
    const targetDef = getNodeDefinition(targetNode.kind);
    const sourceSocket: SocketDef | undefined = getNodeOutputs(sourceNode).find(
      (s) => s.id === edge.sourceHandle,
    );
    const targetSocket: SocketDef | undefined = getNodeInputs(targetNode).find(
      (s) => s.id === edge.targetHandle,
    );

    if (!sourceSocket || !targetSocket) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_EDGE',
        message: `Edge "${edge.id}" references an unknown socket (${edge.source}.${edge.sourceHandle} -> ${edge.target}.${edge.targetHandle}).`,
        edgeId: edge.id,
        nodeIds: [edge.source, edge.target],
      });
      continue;
    }

    if (!canConnectSocketTypes(sourceSocket.type, targetSocket.type)) {
      diagnostics.push({
        severity: 'error',
        code: 'TYPE_MISMATCH',
        message: `Incompatible socket types: "${sourceDef.title}.${sourceSocket.label}" (${sourceSocket.type}) cannot connect to "${targetDef.title}.${targetSocket.label}" (${targetSocket.type}).`,
        edgeId: edge.id,
        nodeIds: [edge.source, edge.target],
      });
      continue;
    }

    validEdges.push(edge);

    const outList = outgoingEdges.get(edge.source) ?? [];
    outList.push(edge);
    outgoingEdges.set(edge.source, outList);

    const inList = incomingByTarget.get(edge.target) ?? [];
    inList.push(edge);
    incomingByTarget.set(edge.target, inList);

    incomingByTargetHandle.set(`${edge.target}:${edge.targetHandle}`, edge);
  }

  // 3. Cycle detection over the full graph.
  const cycleDiagnostics = detectCycles(nodesById, outgoingEdges);
  diagnostics.push(...cycleDiagnostics);

  if (diagnostics.some((d) => d.severity === 'error')) {
    return buildErrorResult(materialName, graph, diagnostics);
  }

  // 4. Dead-node pruning partitioned by shader stage (surface vs varying WPO).
  const surfaceHandles = [
    'albedo',
    'roughness',
    'metallic',
    'normal_ts',
    'normal_ws',
    'emissive',
    'opacity',
  ];
  const surfaceReachable = collectReachableFromHandles(
    outputNode.id,
    surfaceHandles,
    incomingByTarget,
  );
  const wpoReachable = collectReachableFromHandles(
    outputNode.id,
    ['world_position_offset'],
    incomingByTarget,
  );

  const allActiveSet = new Set<string>([outputNode.id, ...surfaceReachable, ...wpoReachable]);
  const activeOrderedIds = topologicalSortSubset(allActiveSet, validEdges);
  const surfaceOrderedIds = topologicalSortSubset(surfaceReachable, validEdges);
  const wpoOrderedIds = topologicalSortSubset(wpoReachable, validEdges);

  const prunedNodeIds = graph.nodes
    .filter((n) => !allActiveSet.has(n.id))
    .map((n) => n.id)
    .sort();

  const usesTime = activeOrderedIds.some((id) => nodesById.get(id)?.kind === 'input_time');
  const hasNormalTs = incomingByTargetHandle.has(`${outputNode.id}:normal_ts`);
  const hasNormalWs = incomingByTargetHandle.has(`${outputNode.id}:normal_ws`);
  const hasWpo = incomingByTargetHandle.has(`${outputNode.id}:world_position_offset`);

  if (hasNormalTs && hasNormalWs) {
    diagnostics.push({
      severity: 'warning',
      code: 'BOTH_NORMALS_CONNECTED',
      message:
        'Both "Normal (TS)" and "Normal (WS)" are connected on PBR Surface Output; "Normal (TS)" takes precedence.',
      nodeIds: [outputNode.id],
    });
  }

  // Track which output handles are actually consumed in each stage (avoids unused texture fetches).
  const buildConsumedMap = (stageSet: Set<string>): Map<string, Set<string>> => {
    const map = new Map<string, Set<string>>();
    for (const edge of validEdges) {
      if (stageSet.has(edge.source) && (stageSet.has(edge.target) || edge.target === outputNode.id)) {
        const set = map.get(edge.source) ?? new Set<string>();
        set.add(edge.sourceHandle);
        map.set(edge.source, set);
      }
    }
    return map;
  };

  // 5. Build deterministic material constant layout & validate custom HLSL nodes.
  const allConsumedHandles = buildConsumedMap(allActiveSet);
  const textureBoundConstantKeys = new Set<string>();
  for (const edge of validEdges) {
    if (!allActiveSet.has(edge.source) || !allActiveSet.has(edge.target)) continue;
    const dst = nodesById.get(edge.target);
    if (
      (dst?.kind === 'bindless_texture2d' && edge.targetHandle === 'index') ||
      (dst?.kind === 'sample_texture2d' && edge.targetHandle === 'tex')
    ) {
      textureBoundConstantKeys.add(`${edge.source}:${edge.sourceHandle}`);
    }
  }

  const {
    layout: constantLayout,
    constantFieldNameByKey,
    totalBytes,
  } = buildConstantLayout(
    activeOrderedIds,
    nodesById,
    allConsumedHandles,
    textureBoundConstantKeys,
    usesTime,
    diagnostics,
  );

  const reservedForCustom = new Set<string>(constantLayout.map((f) => f.name));
  const customHlslByNodeId = prepareCustomHlslNodes(
    activeOrderedIds,
    nodesById,
    reservedForCustom,
    diagnostics,
  );

  if (diagnostics.some((d) => d.severity === 'error')) {
    return buildErrorResult(materialName, graph, diagnostics);
  }

  // 6. Emit `evaluate_varying` stage (optional world_position_offset).
  const wpoStage = hasWpo
    ? emitStage(
        'varying',
        wpoOrderedIds,
        nodesById,
        incomingByTargetHandle,
        buildConsumedMap(wpoReachable),
        constantFieldNameByKey,
        customHlslByNodeId,
        diagnostics,
      )
    : null;

  const varyingBodyLines: string[] = [
    'varying varying;',
    '',
    'float4x4 matrix_m = mesh.get_model_matrix();',
    '',
    'float3 position = mesh.fetch_attribute<float3>(GEOMETRY_ATTRIBUTE_POSITION);',
    'varying.position_ws = mul(matrix_m, float4(position, 1.0)).xyz;',
    '',
    'float3 normal = mesh.fetch_attribute<float3>(GEOMETRY_ATTRIBUTE_NORMAL);',
    'varying.normal_ws = mul((float3x3)matrix_m, normal);',
    '',
    'float4 tangent = mesh.fetch_attribute<float4>(GEOMETRY_ATTRIBUTE_TANGENT);',
    'varying.tangent_ws = mul(matrix_m, tangent);',
    '',
    'varying.uv = mesh.fetch_attribute<float2>(GEOMETRY_ATTRIBUTE_UV);',
  ];

  if (wpoStage) {
    const wpoEdge = incomingByTargetHandle.get(`${outputNode.id}:world_position_offset`)!;
    const wpoVal = wpoStage.outputsByNode.get(wpoEdge.source)?.get(wpoEdge.sourceHandle);
    if (wpoVal && isNumericSocket(wpoVal.type)) {
      varyingBodyLines.push('');
      for (const preset of Array.from(wpoStage.samplersUsed).sort()) {
        const helper = SAMPLER_HELPERS[preset];
        varyingBodyLines.push(`SamplerState ${helper.varName} = ${helper.helperCall};`);
      }
      varyingBodyLines.push(...wpoStage.lines);
      const wpoExpr = castNumericExpression(wpoVal.expr, wpoVal.type, 'float3');
      varyingBodyLines.push(`varying.position_ws += ${wpoExpr};`);
    }
  }

  varyingBodyLines.push('');
  varyingBodyLines.push(
    'varying.position_cs = mul(context.camera.matrix_vp, float4(varying.position_ws, 1.0));',
  );
  varyingBodyLines.push('');
  varyingBodyLines.push('return varying;');

  // 7. Emit `evaluate_surface` stage.
  const surfaceStage = emitStage(
    'surface',
    surfaceOrderedIds,
    nodesById,
    incomingByTargetHandle,
    buildConsumedMap(surfaceReachable),
    constantFieldNameByKey,
    customHlslByNodeId,
    diagnostics,
  );

  const resolveMasterInput = (
    handleId: string,
    targetType: NumericSocketType,
    defaultLiteral: string,
  ): string => {
    const edge = incomingByTargetHandle.get(`${outputNode.id}:${handleId}`);
    if (!edge) return defaultLiteral;
    const val = surfaceStage.outputsByNode.get(edge.source)?.get(edge.sourceHandle);
    if (!val || !isNumericSocket(val.type)) return defaultLiteral;
    return castNumericExpression(val.expr, val.type, targetType);
  };

  const surfaceBodyLines: string[] = ['surface surface;'];

  if (surfaceStage.samplersUsed.size > 0) {
    surfaceBodyLines.push('');
    for (const preset of Array.from(surfaceStage.samplersUsed).sort()) {
      const helper = SAMPLER_HELPERS[preset];
      surfaceBodyLines.push(`SamplerState ${helper.varName} = ${helper.helperCall};`);
    }
  }

  if (surfaceStage.lines.length > 0) {
    surfaceBodyLines.push('');
    surfaceBodyLines.push(...surfaceStage.lines);
  }

  const albedoExpr = resolveMasterInput('albedo', 'float3', 'float3(1.0, 1.0, 1.0)');
  const opacityExpr = resolveMasterInput('opacity', 'float', '1.0');
  const roughnessExpr = resolveMasterInput('roughness', 'float', '0.5');
  const metallicExpr = resolveMasterInput('metallic', 'float', '0.0');
  const emissiveExpr = resolveMasterInput('emissive', 'float3', 'float3(0.0, 0.0, 0.0)');

  surfaceBodyLines.push('');
  surfaceBodyLines.push(`surface.albedo = ${albedoExpr};`);
  surfaceBodyLines.push(`surface.opacity = ${opacityExpr};`);
  surfaceBodyLines.push(`surface.roughness = ${roughnessExpr};`);
  surfaceBodyLines.push(`surface.metallic = ${metallicExpr};`);
  surfaceBodyLines.push(`surface.emissive = ${emissiveExpr};`);

  if (hasNormalTs) {
    const normalTsExpr = resolveMasterInput('normal_ts', 'float3', 'float3(0.0, 0.0, 1.0)');
    surfaceBodyLines.push('');
    surfaceBodyLines.push(`float3 tangent_normal = normalize(${normalTsExpr});`);
    surfaceBodyLines.push('float3 n = normalize(varying.normal_ws);');
    surfaceBodyLines.push('float3 t = normalize(varying.tangent_ws.xyz);');
    surfaceBodyLines.push('float3 b = normalize(cross(n, t)) * varying.tangent_ws.w;');
    surfaceBodyLines.push('float3x3 tbn = transpose(float3x3(t, b, n));');
    surfaceBodyLines.push('surface.normal_ws = normalize(mul(tbn, tangent_normal));');
  } else if (hasNormalWs) {
    const normalWsExpr = resolveMasterInput('normal_ws', 'float3', 'varying.normal_ws');
    surfaceBodyLines.push(`surface.normal_ws = normalize(${normalWsExpr});`);
  } else {
    surfaceBodyLines.push('surface.normal_ws = normalize(varying.normal_ws);');
  }

  surfaceBodyLines.push('');
  surfaceBodyLines.push('return surface;');

  // 8. Assemble `surfaceOnly` and `fullHlsli` matching Violet Engine `pbr_material.hlsli`.
  const allCustomHelpers = activeOrderedIds
    .map((id) => customHlslByNodeId.get(id))
    .filter((h): h is PreparedCustomHlslNode => h !== undefined);

  const surfaceCustomHelpers = surfaceOrderedIds
    .map((id) => customHlslByNodeId.get(id))
    .filter((h): h is PreparedCustomHlslNode => h !== undefined);

  const surfaceFnLines = [
    'surface evaluate_surface(material_context context, varying varying)',
    '{',
    ...indentBlock(surfaceBodyLines, 4),
    '}',
  ];

  const surfaceOnlyLines: string[] = [];
  if (surfaceCustomHelpers.length > 0) {
    surfaceOnlyLines.push(...buildCustomHlslHelperLines(surfaceCustomHelpers, false));
  }
  surfaceOnlyLines.push(...surfaceFnLines);
  const surfaceOnly = `${surfaceOnlyLines.join('\n')}\n`;

  const guardMacro = `${materialName.toUpperCase()}_HLSLI`;
  const fullLines: string[] = [
    `#ifndef ${guardMacro}`,
    `#define ${guardMacro}`,
    '',
    '#include "material.hlsli"',
    '',
    `struct ${materialName}`,
    '{',
    '    struct varying',
    '    {',
    '        float4 position_cs : SV_POSITION;',
    '        float3 position_ws : POSITION;',
    '        float3 normal_ws : NORMAL;',
    '        float4 tangent_ws : TANGENT;',
    '        float2 uv : TEXCOORD0;',
    '    };',
  ];

  if (constantLayout.length > 0) {
    fullLines.push('');
    for (const field of constantLayout) {
      fullLines.push(`    ${field.hlslType} ${field.name}; // offset ${field.offset}`);
    }
  } else {
    fullLines.push('');
    fullLines.push('    uint _dummy; // placeholder for empty constant struct');
  }

  if (allCustomHelpers.length > 0) {
    fullLines.push('');
    const helperLines = buildCustomHlslHelperLines(allCustomHelpers, true);
    // Drop trailing blank line since the next section adds its own spacer.
    if (helperLines[helperLines.length - 1] === '') helperLines.pop();
    fullLines.push(...indentBlock(helperLines, 4));
  }

  fullLines.push('');
  fullLines.push('    varying evaluate_varying(material_context context, mesh mesh)');
  fullLines.push('    {');
  fullLines.push(...indentBlock(varyingBodyLines, 8));
  fullLines.push('    }');
  fullLines.push('');
  fullLines.push(...indentBlock(surfaceFnLines, 4));
  fullLines.push('};');
  fullLines.push('');
  fullLines.push('#endif');

  const fullHlsli = `${fullLines.join('\n')}\n`;
  const cppHeader = buildCppHeader(materialName, constantLayout, totalBytes);

  return {
    ok: true,
    materialName,
    fullHlsli,
    surfaceOnly,
    cppHeader,
    diagnostics,
    constantLayout,
    activeNodeIds: activeOrderedIds,
    prunedNodeIds,
    stats: {
      totalNodes: graph.nodes.length,
      activeNodes: activeOrderedIds.length,
      prunedNodes: prunedNodeIds.length,
      constantCount: constantLayout.length,
      constantBytes: totalBytes,
      usesTangentNormal: hasNormalTs,
      usesWorldPositionOffset: hasWpo,
      usesTime,
    },
  };
}
