import {
  formatFloat,
  prepareCustomHlslNodes,
  sanitizeIdentifier,
  type PreparedCustomHlslNode,
} from './compiler';
import {
  canConnectSocketTypes,
  constantFieldToSocketType,
  dimensionToNumericType,
  getNodeDefinition,
  getNodeInputs,
  getNodeOutputs,
  isNumericSocket,
  numericDimension,
} from './nodeRegistry';
import type {
  CompileDiagnostic,
  MaterialEdge,
  MaterialGraph,
  MaterialNode,
  NumericSocketType,
  SocketType,
} from './types';

export type GlslUniformBinding =
  | {
      uniformName: string;
      paramName: string;
      type: 'float';
      value: number;
    }
  | {
      uniformName: string;
      paramName: string;
      type: 'vec2';
      value: [number, number];
    }
  | {
      uniformName: string;
      paramName: string;
      type: 'vec3';
      value: [number, number, number];
    }
  | {
      uniformName: string;
      paramName: string;
      type: 'vec4';
      value: [number, number, number, number];
    };

export interface GlslCompileResult {
  ok: boolean;
  vertexShader: string;
  fragmentShader: string;
  uniforms: GlslUniformBinding[];
  diagnostics: CompileDiagnostic[];
  usesAlphaCutoff: boolean;
}

export const PREVIEW_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aTangent;
layout(location = 3) in vec2 aUv;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vPositionWs;
out vec3 vNormalWs;
out vec4 vTangentWs;
out vec2 vUv;

void main() {
    vec4 posWs = uModel * vec4(aPosition, 1.0);
    vPositionWs = posWs.xyz;
    vNormalWs = normalize(mat3(uModel) * aNormal);
    vTangentWs = vec4(normalize(mat3(uModel) * aTangent.xyz), aTangent.w);
    vUv = aUv;
    gl_Position = uViewProj * posWs;
}
`;

function toGlslType(type: NumericSocketType): string {
  switch (type) {
    case 'float':
      return 'float';
    case 'float2':
      return 'vec2';
    case 'float3':
      return 'vec3';
    case 'float4':
      return 'vec4';
  }
}

function defaultGlslLiteralForType(type: NumericSocketType): string {
  switch (type) {
    case 'float':
      return '0.0';
    case 'float2':
      return 'vec2(0.0, 0.0)';
    case 'float3':
      return 'vec3(0.0, 0.0, 0.0)';
    case 'float4':
      return 'vec4(0.0, 0.0, 0.0, 1.0)';
  }
}

function formatGlslVecLiteral(values: number[]): string {
  if (values.length === 1) return formatFloat(values[0]);
  return `vec${values.length}(${values.map(formatFloat).join(', ')})`;
}

function isSimpleIdentifier(expr: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(expr);
}

function wrapExpr(expr: string): string {
  return isSimpleIdentifier(expr) ? expr : `(${expr})`;
}

export function castGlslExpression(
  expr: string,
  from: NumericSocketType,
  to: NumericSocketType,
): string {
  if (from === to) return expr;

  const fromDim = numericDimension(from);
  const toDim = numericDimension(to);

  if (fromDim === 1) {
    return `${toGlslType(to)}(${expr})`;
  }

  const wrapped = wrapExpr(expr);
  if (toDim === 1) {
    return `${wrapped}.x`;
  }
  if (fromDim > toDim) {
    const mask = toDim === 2 ? 'xy' : 'xyz';
    return `${wrapped}.${mask}`;
  }

  if (fromDim === 2 && toDim === 3) {
    return `vec3(${expr}, 0.0)`;
  }
  if (fromDim === 2 && toDim === 4) {
    return `vec4(${expr}, 0.0, 1.0)`;
  }
  if (fromDim === 3 && toDim === 4) {
    return `vec4(${expr}, 1.0)`;
  }

  return expr;
}

/**
 * Translates common HLSL vector types and intrinsics inside a custom HLSL node
 * body into GLSL ES 3.00 equivalents for standalone WebGL2 preview.
 */
export function translateHlslBodyToGlsl(hlslBody: string): string {
  return hlslBody
    .replace(/\bfloat2\b/g, 'vec2')
    .replace(/\bfloat3\b/g, 'vec3')
    .replace(/\bfloat4\b/g, 'vec4')
    .replace(/\bint2\b/g, 'ivec2')
    .replace(/\bint3\b/g, 'ivec3')
    .replace(/\bint4\b/g, 'ivec4')
    .replace(/\buint2\b/g, 'uvec2')
    .replace(/\buint3\b/g, 'uvec3')
    .replace(/\buint4\b/g, 'uvec4')
    .replace(/\batan2\s*\(/g, 'atan(')
    .replace(/\bfmod\s*\(/g, 'mod(')
    .replace(/\bddx\s*\(/g, 'dFdx(')
    .replace(/\bddy\s*\(/g, 'dFdy(');
}

function parseSwizzleMask(raw: string | undefined): string {
  const trimmed = (raw ?? 'xyz').trim().toLowerCase();
  if (!/^[xyzwrgba]{1,4}$/.test(trimmed)) return 'xyz';
  return trimmed
    .replace(/r/g, 'x')
    .replace(/g/g, 'y')
    .replace(/b/g, 'z')
    .replace(/a/g, 'w');
}

function detectCycles(
  nodesById: Map<string, MaterialNode>,
  outgoingEdges: Map<string, MaterialEdge[]>,
): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = [];
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const reported = new Set<string>();

  for (const id of Array.from(nodesById.keys()).sort()) {
    if ((state.get(id) ?? 0) !== 0) continue;

    const dfs = (nodeId: string): void => {
      state.set(nodeId, 1);
      stack.push(nodeId);
      const edges = (outgoingEdges.get(nodeId) ?? [])
        .slice()
        .sort((a, b) => a.target.localeCompare(b.target) || a.id.localeCompare(b.id));

      for (const edge of edges) {
        if (!nodesById.has(edge.target)) continue;
        const next = state.get(edge.target) ?? 0;
        if (next === 1) {
          const start = stack.indexOf(edge.target);
          const cycle = [...stack.slice(start), edge.target];
          const key = cycle.slice(0, -1).slice().sort().join(',');
          if (!reported.has(key)) {
            reported.add(key);
            diagnostics.push({
              severity: 'error',
              code: 'CYCLE_DETECTED',
              message: `Cycle detected in material graph: ${cycle.join(' -> ')}`,
              nodeIds: cycle.slice(0, -1),
              edgeId: edge.id,
            });
          }
        } else if (next === 0) {
          dfs(edge.target);
        }
      }
      stack.pop();
      state.set(nodeId, 2);
    };

    dfs(id);
  }

  return diagnostics;
}

function topologicalSortSubset(subsetIds: Set<string>, edges: MaterialEdge[]): string[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of subsetIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  const seenPairs = new Set<string>();
  for (const edge of edges) {
    if (!subsetIds.has(edge.source) || !subsetIds.has(edge.target)) continue;
    const key = `${edge.source}=>${edge.target}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    adj.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const ready = Array.from(inDegree.entries())
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort();

  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    order.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, deg);
      if (deg === 0) {
        ready.push(next);
        ready.sort();
      }
    }
  }

  return order;
}

function selectProceduralTextureMode(
  paramName: string | undefined,
  fallback: [number, number, number, number],
): 'normal' | 'noise' | 'albedo' {
  const name = (paramName ?? '').toLowerCase();
  if (/normal|bump/.test(name)) return 'normal';
  if (/noise|dissolve|mask|alpha|rough|height/.test(name)) return 'noise';
  // Heuristic: tangent-space normal fallback [0.5, 0.5, 1.0]
  if (
    Math.abs(fallback[0] - 0.5) < 0.05 &&
    Math.abs(fallback[1] - 0.5) < 0.05 &&
    Math.abs(fallback[2] - 1.0) < 0.05
  ) {
    return 'normal';
  }
  return 'albedo';
}

const GLSL_PREAMBLE = `#version 300 es
precision highp float;

in vec3 vPositionWs;
in vec3 vNormalWs;
in vec4 vTangentWs;
in vec2 vUv;

uniform vec3 uCameraPos;
uniform float uTime;

out vec4 fragColor;

float saturate(float x) { return clamp(x, 0.0, 1.0); }
vec2 saturate(vec2 x) { return clamp(x, 0.0, 1.0); }
vec3 saturate(vec3 x) { return clamp(x, 0.0, 1.0); }
vec4 saturate(vec4 x) { return clamp(x, 0.0, 1.0); }

float lerp(float a, float b, float t) { return mix(a, b, t); }
vec2 lerp(vec2 a, vec2 b, vec2 t) { return mix(a, b, t); }
vec3 lerp(vec3 a, vec3 b, vec3 t) { return mix(a, b, t); }
vec4 lerp(vec4 a, vec4 b, vec4 t) { return mix(a, b, t); }
vec2 lerp(vec2 a, vec2 b, float t) { return mix(a, b, t); }
vec3 lerp(vec3 a, vec3 b, float t) { return mix(a, b, t); }
vec4 lerp(vec4 a, vec4 b, float t) { return mix(a, b, t); }

float frac(float x) { return fract(x); }
vec2 frac(vec2 x) { return fract(x); }
vec3 frac(vec3 x) { return fract(x); }
vec4 frac(vec4 x) { return fract(x); }

float rsqrt(float x) { return inversesqrt(max(x, 1e-6)); }
vec2 rsqrt(vec2 x) { return inversesqrt(max(x, 1e-6)); }
vec3 rsqrt(vec3 x) { return inversesqrt(max(x, 1e-6)); }
vec4 rsqrt(vec4 x) { return inversesqrt(max(x, 1e-6)); }

vec3 violet_safe_normalize(vec3 v) {
    float len = length(v);
    return len > 1e-5 ? (v / len) : vec3(0.0, 1.0, 0.0);
}

float violet_hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float violet_value_noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = violet_hash21(i);
    float b = violet_hash21(i + vec2(1.0, 0.0));
    float c = violet_hash21(i + vec2(0.0, 1.0));
    float d = violet_hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float violet_fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
        sum += amp * violet_value_noise(p);
        p = p * 2.03 + vec2(17.1, 31.7);
        amp *= 0.5;
    }
    return clamp(sum, 0.0, 1.0);
}

vec4 violet_proc_albedo(vec2 uv, vec4 fallbackColor) {
    vec2 tile = floor(uv * 6.0);
    float checker = mod(tile.x + tile.y, 2.0);
    float micro = violet_fbm(uv * 5.0);
    float pat = mix(0.84, 1.0, mix(checker, micro, 0.55));
    return vec4(fallbackColor.rgb * pat, fallbackColor.a);
}

vec4 violet_proc_noise(vec2 uv) {
    float n = violet_fbm(uv * 4.5);
    return vec4(n, n, n, n);
}

vec4 violet_proc_normal(vec2 uv) {
    float eps = 0.015;
    float hL = violet_fbm((uv - vec2(eps, 0.0)) * 6.0);
    float hR = violet_fbm((uv + vec2(eps, 0.0)) * 6.0);
    float hD = violet_fbm((uv - vec2(0.0, eps)) * 6.0);
    float hU = violet_fbm((uv + vec2(0.0, eps)) * 6.0);
    vec3 n = normalize(vec3((hL - hR) * 1.4, (hD - hU) * 1.4, 1.0));
    return vec4(n * 0.5 + 0.5, 1.0);
}

float violet_dist_ggx(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float denom = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
    return a2 / max(3.14159265 * denom * denom, 1e-5);
}

float violet_geom_schlick(float NdotV, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) * 0.125;
    return NdotV / max(NdotV * (1.0 - k) + k, 1e-5);
}

float violet_geom_smith(vec3 N, vec3 V, vec3 L, float roughness) {
    float NdotV = max(dot(N, V), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    return violet_geom_schlick(NdotV, roughness) * violet_geom_schlick(NdotL, roughness);
}

vec3 violet_fresnel_schlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 violet_eval_dir_light(
    vec3 N,
    vec3 V,
    vec3 L,
    vec3 radiance,
    vec3 albedo,
    float roughness,
    float metallic,
    vec3 F0
) {
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0) return vec3(0.0);
    vec3 H = normalize(V + L);
    float NDF = violet_dist_ggx(N, H, roughness);
    float G = violet_geom_smith(N, V, L, roughness);
    vec3 F = violet_fresnel_schlick(max(dot(H, V), 0.0), F0);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    float NdotV = max(dot(N, V), 0.001);
    vec3 spec = (NDF * G * F) / max(4.0 * NdotV * NdotL, 0.001);
    vec3 diff = kD * albedo / 3.14159265;
    return (diff + spec) * radiance * NdotL;
}

vec3 violet_aces_tonemap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
`;

interface GlslTypedExpr {
  expr: string;
  type: SocketType;
  /** Original texture parameter name when type === 'texture2d'. */
  textureParamName?: string;
  textureFallback?: [number, number, number, number];
}

function buildGlslErrorResult(diagnostics: CompileDiagnostic[]): GlslCompileResult {
  return {
    ok: false,
    vertexShader: PREVIEW_VERTEX_SHADER,
    fragmentShader: '',
    uniforms: [],
    diagnostics,
    usesAlphaCutoff: false,
  };
}

export function compileMaterialGraphToGlsl(graph: MaterialGraph): GlslCompileResult {
  const diagnostics: CompileDiagnostic[] = [];
  const nodesById = new Map<string, MaterialNode>();
  for (const node of graph.nodes) {
    nodesById.set(node.id, node);
  }

  const outputNodes = graph.nodes.filter((n) => n.kind === 'pbr_output');
  if (outputNodes.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_OUTPUT',
      message: 'Material graph requires a "PBR Surface Output" node.',
    });
    return buildGlslErrorResult(diagnostics);
  }
  if (outputNodes.length > 1) {
    diagnostics.push({
      severity: 'error',
      code: 'MULTIPLE_OUTPUTS',
      message: `Material graph has ${outputNodes.length} "PBR Surface Output" nodes; expected exactly 1.`,
      nodeIds: outputNodes.map((n) => n.id),
    });
    return buildGlslErrorResult(diagnostics);
  }

  const outputNode = outputNodes[0];
  const outgoingEdges = new Map<string, MaterialEdge[]>();
  const incomingByTarget = new Map<string, MaterialEdge[]>();
  const incomingByTargetHandle = new Map<string, MaterialEdge>();
  const validEdges: MaterialEdge[] = [];

  const sortedEdges = graph.edges.slice().sort((a, b) => a.id.localeCompare(b.id));
  for (const edge of sortedEdges) {
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    if (!sourceNode || !targetNode) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_EDGE',
        message: `Edge "${edge.id}" references a missing node.`,
        edgeId: edge.id,
      });
      continue;
    }

    const sourceSocket = getNodeOutputs(sourceNode).find((s) => s.id === edge.sourceHandle);
    const targetSocket = getNodeInputs(targetNode).find((s) => s.id === edge.targetHandle);
    if (!sourceSocket || !targetSocket) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_EDGE',
        message: `Edge "${edge.id}" references an unknown socket.`,
        edgeId: edge.id,
        nodeIds: [edge.source, edge.target],
      });
      continue;
    }

    if (!canConnectSocketTypes(sourceSocket.type, targetSocket.type)) {
      const sourceDef = getNodeDefinition(sourceNode.kind);
      const targetDef = getNodeDefinition(targetNode.kind);
      diagnostics.push({
        severity: 'error',
        code: 'TYPE_MISMATCH',
        message: `Incompatible socket types: "${sourceDef.title}.${sourceSocket.label}" -> "${targetDef.title}.${targetSocket.label}".`,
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

  diagnostics.push(...detectCycles(nodesById, outgoingEdges));
  if (diagnostics.some((d) => d.severity === 'error')) {
    return buildGlslErrorResult(diagnostics);
  }

  // Collect nodes reachable from PBR surface inputs.
  const surfaceHandles = [
    'albedo',
    'roughness',
    'metallic',
    'normal_ts',
    'normal_ws',
    'emissive',
    'opacity',
  ];
  const reachable = new Set<string>();
  const queue: string[] = [];
  for (const edge of incomingByTarget.get(outputNode.id) ?? []) {
    if (surfaceHandles.includes(edge.targetHandle) && !reachable.has(edge.source)) {
      reachable.add(edge.source);
      queue.push(edge.source);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of incomingByTarget.get(cur) ?? []) {
      if (!reachable.has(edge.source)) {
        reachable.add(edge.source);
        queue.push(edge.source);
      }
    }
  }

  const orderedIds = topologicalSortSubset(reachable, validEdges);

  const consumedHandles = new Map<string, Set<string>>();
  for (const edge of validEdges) {
    if (reachable.has(edge.source) && (reachable.has(edge.target) || edge.target === outputNode.id)) {
      const set = consumedHandles.get(edge.source) ?? new Set<string>();
      set.add(edge.sourceHandle);
      consumedHandles.set(edge.source, set);
    }
  }

  // Build deterministic uniform bindings ONLY for `material_constant` fields.
  // Standalone value nodes compile as inline GLSL `const` expressions.
  const uniforms: GlslUniformBinding[] = [];
  const uniformByFieldKey = new Map<string, string>();
  const usedParamNames = new Set<string>(['time']);

  const allocUniformName = (rawName: string | undefined, fallback: string): {
    paramName: string;
    uniformName: string;
  } => {
    const base = sanitizeIdentifier(rawName, fallback);
    let unique = base;
    if (usedParamNames.has(unique)) {
      let suffix = 2;
      while (usedParamNames.has(`${base}_${suffix}`)) suffix += 1;
      unique = `${base}_${suffix}`;
    }
    usedParamNames.add(unique);
    return { paramName: unique, uniformName: `u_p_${unique}` };
  };

  for (const nodeId of orderedIds) {
    const node = nodesById.get(nodeId)!;
    if (node.kind !== 'material_constant') continue;

    const consumed = consumedHandles.get(nodeId);
    for (const field of node.params.constantFields ?? []) {
      if (!consumed?.has(field.id) || field.type === 'uint') continue;
      const { paramName, uniformName } = allocUniformName(field.name, 'const_param');
      uniformByFieldKey.set(`${nodeId}:${field.id}`, uniformName);
      if (field.type === 'float') {
        uniforms.push({
          uniformName,
          paramName,
          type: 'float',
          value: field.scalar ?? 0.5,
        });
      } else if (field.type === 'float2') {
        const v2 = field.vec2 ?? [1.0, 1.0];
        uniforms.push({
          uniformName,
          paramName,
          type: 'vec2',
          value: [v2[0], v2[1]],
        });
      } else if (field.type === 'float3') {
        const v3 = field.vec3 ?? [0.0, 0.0, 0.0];
        uniforms.push({
          uniformName,
          paramName,
          type: 'vec3',
          value: [v3[0], v3[1], v3[2]],
        });
      } else if (field.type === 'color3') {
        const c3 = field.color3 ?? [1.0, 1.0, 1.0];
        uniforms.push({
          uniformName,
          paramName,
          type: 'vec3',
          value: [c3[0], c3[1], c3[2]],
        });
      } else if (field.type === 'float4') {
        const v4 = field.vec4 ?? [0.0, 0.0, 0.0, 1.0];
        uniforms.push({
          uniformName,
          paramName,
          type: 'vec4',
          value: [v4[0], v4[1], v4[2], v4[3]],
        });
      }
    }
  }

  // Validate & prepare Custom HLSL nodes for GLSL emission.
  const customNodes = prepareCustomHlslNodes(
    orderedIds,
    nodesById,
    new Set<string>(uniforms.map((u) => u.uniformName)),
    diagnostics,
  );
  if (diagnostics.some((d) => d.severity === 'error')) {
    return buildGlslErrorResult(diagnostics);
  }

  const bodyLines: string[] = [];
  const outputsByNode = new Map<string, Map<string, GlslTypedExpr>>();
  let varCounter = 0;

  const allocVar = (prefix: string): string => {
    const name = `${prefix}_${varCounter}`;
    varCounter += 1;
    return name;
  };

  const getInput = (nodeId: string, handleId: string): GlslTypedExpr | null => {
    const edge = incomingByTargetHandle.get(`${nodeId}:${handleId}`);
    if (!edge) return null;
    return outputsByNode.get(edge.source)?.get(edge.sourceHandle) ?? null;
  };

  const getNumericInput = (
    nodeId: string,
    handleId: string,
    fallbackExpr: string,
    fallbackType: NumericSocketType,
  ): { expr: string; type: NumericSocketType } => {
    const connected = getInput(nodeId, handleId);
    if (!connected || !isNumericSocket(connected.type)) {
      return { expr: fallbackExpr, type: fallbackType };
    }
    return { expr: connected.expr, type: connected.type };
  };

  const emitProceduralSample = (
    paramName: string | undefined,
    uvExpr: string,
    fallback: [number, number, number, number],
  ): string => {
    const sampleVar = allocVar('tex_sample');
    const mode = selectProceduralTextureMode(paramName, fallback);
    if (mode === 'normal') {
      bodyLines.push(`vec4 ${sampleVar} = violet_proc_normal(${uvExpr});`);
    } else if (mode === 'noise') {
      bodyLines.push(`vec4 ${sampleVar} = violet_proc_noise(${uvExpr});`);
    } else {
      bodyLines.push(
        `vec4 ${sampleVar} = violet_proc_albedo(${uvExpr}, ${formatGlslVecLiteral(fallback)});`,
      );
    }
    return sampleVar;
  };

  for (const nodeId of orderedIds) {
    const node = nodesById.get(nodeId)!;
    const out = new Map<string, GlslTypedExpr>();
    outputsByNode.set(nodeId, out);

    switch (node.kind) {
      case 'material_constant': {
        for (const field of node.params.constantFields ?? []) {
          if (field.type === 'uint') {
            out.set(field.id, {
              expr: sanitizeIdentifier(field.name, 'uint_param'),
              type: 'uint',
              textureParamName: field.name,
              textureFallback: field.fallbackColor,
            });
          } else {
            const uName = uniformByFieldKey.get(`${nodeId}:${field.id}`);
            if (!uName) continue;
            out.set(field.id, {
              expr: uName,
              type: constantFieldToSocketType(field.type),
            });
          }
        }
        break;
      }
      case 'param_scalar': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'scalar_const'));
        bodyLines.push(`const float ${v} = ${formatFloat(node.params.scalar ?? 0.5)};`);
        out.set('out', { expr: v, type: 'float' });
        break;
      }
      case 'param_vec2': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'vec2_const'));
        const v2 = node.params.vec2 ?? [1.0, 1.0];
        bodyLines.push(`const vec2 ${v} = ${formatGlslVecLiteral([v2[0], v2[1]])};`);
        out.set('out', { expr: v, type: 'float2' });
        break;
      }
      case 'param_vec3': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'vec3_const'));
        const v3 = node.params.vec3 ?? [0.0, 0.0, 0.0];
        bodyLines.push(`const vec3 ${v} = ${formatGlslVecLiteral([v3[0], v3[1], v3[2]])};`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }
      case 'param_color3': {
        const v = allocVar(sanitizeIdentifier(node.params.paramName, 'color_const'));
        const c3 = node.params.color3 ?? [1.0, 1.0, 1.0];
        bodyLines.push(`const vec3 ${v} = ${formatGlslVecLiteral([c3[0], c3[1], c3[2]])};`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }
      case 'param_uint': {
        const raw = Number.isFinite(node.params.uintValue)
          ? Math.max(0, Math.floor(node.params.uintValue!))
          : 0;
        out.set('out', {
          expr: `${raw}u`,
          type: 'uint',
          textureParamName: node.params.paramName,
        });
        break;
      }
      case 'param_texture2d': {
        const fallback: [number, number, number, number] = node.params.fallbackColor ?? [
          1.0, 1.0, 1.0, 1.0,
        ];
        out.set('tex', {
          expr: sanitizeIdentifier(node.params.paramName, 'inline_tex'),
          type: 'texture2d',
          textureParamName: node.params.paramName,
          textureFallback: fallback,
        });
        const consumed = consumedHandles.get(nodeId);
        const needsSample =
          consumed === undefined ||
          consumed.has('rgb') ||
          consumed.has('rgba') ||
          consumed.has('a');
        if (needsSample) {
          const sampleVar = allocVar(sanitizeIdentifier(node.params.paramName, 'inline_tex'));
          bodyLines.push(`const vec4 ${sampleVar} = ${formatGlslVecLiteral(fallback)};`);
          out.set('rgba', { expr: sampleVar, type: 'float4' });
          out.set('rgb', { expr: `${sampleVar}.rgb`, type: 'float3' });
          out.set('a', { expr: `${sampleVar}.a`, type: 'float' });
        }
        break;
      }
      case 'bindless_texture2d': {
        const idxIn = getInput(nodeId, 'index');
        const fallback: [number, number, number, number] = node.params.fallbackColor ?? [
          1.0, 1.0, 1.0, 1.0,
        ];
        out.set('tex', {
          expr: idxIn && idxIn.type === 'uint' ? idxIn.expr : '0u',
          type: 'texture2d',
          textureParamName: idxIn?.textureParamName,
          textureFallback: fallback,
        });
        break;
      }
      case 'sample_texture2d': {
        const texIn = getInput(nodeId, 'tex');
        const uvIn = getNumericInput(nodeId, 'uv', 'vUv', 'float2');
        const uvExpr = castGlslExpression(uvIn.expr, uvIn.type, 'float2');
        const fallback: [number, number, number, number] =
          texIn?.textureFallback ?? node.params.fallbackColor ?? [1.0, 1.0, 1.0, 1.0];
        const sampleVar = emitProceduralSample(texIn?.textureParamName, uvExpr, fallback);
        out.set('rgba', { expr: sampleVar, type: 'float4' });
        out.set('rgb', { expr: `${sampleVar}.rgb`, type: 'float3' });
        out.set('a', { expr: `${sampleVar}.a`, type: 'float' });
        break;
      }
      case 'input_uv':
        out.set('out', { expr: 'vUv', type: 'float2' });
        break;
      case 'input_world_pos':
        out.set('out', { expr: 'vPositionWs', type: 'float3' });
        break;
      case 'input_world_normal': {
        const v = allocVar('world_n');
        bodyLines.push(`vec3 ${v} = violet_safe_normalize(vNormalWs);`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }
      case 'input_view_dir': {
        const v = allocVar('view_dir');
        bodyLines.push(`vec3 ${v} = violet_safe_normalize(uCameraPos - vPositionWs);`);
        out.set('out', { expr: v, type: 'float3' });
        break;
      }
      case 'input_time':
        out.set('out', { expr: 'uTime', type: 'float' });
        break;
      case 'math_add':
      case 'math_sub':
      case 'math_mul':
      case 'math_div': {
        const defVal = node.kind === 'math_mul' || node.kind === 'math_div' ? 1.0 : 0.0;
        const aIn = getNumericInput(nodeId, 'a', formatFloat(node.params.a ?? defVal), 'float');
        const bIn = getNumericInput(nodeId, 'b', formatFloat(node.params.b ?? defVal), 'float');
        const outDim = Math.max(numericDimension(aIn.type), numericDimension(bIn.type)) as
          | 1
          | 2
          | 3
          | 4;
        const outType = dimensionToNumericType(outDim);
        const aExpr = castGlslExpression(aIn.expr, aIn.type, outType);
        const bExpr = castGlslExpression(bIn.expr, bIn.type, outType);
        const opMap = {
          math_add: '+',
          math_sub: '-',
          math_mul: '*',
          math_div: '/',
        } as const;
        const v = allocVar('math');
        bodyLines.push(`${toGlslType(outType)} ${v} = ${wrapExpr(aExpr)} ${opMap[node.kind]} ${wrapExpr(bExpr)};`);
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
        const aExpr = castGlslExpression(aIn.expr, aIn.type, outType);
        const bExpr = castGlslExpression(bIn.expr, bIn.type, outType);
        const tExpr = castGlslExpression(tIn.expr, tIn.type, outType);
        const v = allocVar('lerp');
        bodyLines.push(`${toGlslType(outType)} ${v} = mix(${aExpr}, ${bExpr}, ${tExpr});`);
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
        const xExpr = castGlslExpression(xIn.expr, xIn.type, outType);
        const minExpr = castGlslExpression(minIn.expr, minIn.type, outType);
        const maxExpr = castGlslExpression(maxIn.expr, maxIn.type, outType);
        const v = allocVar('clamp');
        bodyLines.push(
          `${toGlslType(outType)} ${v} = clamp(${xExpr}, ${minExpr}, ${maxExpr});`,
        );
        out.set('out', { expr: v, type: outType });
        break;
      }
      case 'math_saturate': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const v = allocVar('sat');
        bodyLines.push(`${toGlslType(xIn.type)} ${v} = saturate(${xIn.expr});`);
        out.set('out', { expr: v, type: xIn.type });
        break;
      }
      case 'math_one_minus': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const v = allocVar('one_minus');
        bodyLines.push(`${toGlslType(xIn.type)} ${v} = 1.0 - ${wrapExpr(xIn.expr)};`);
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
        const baseExpr = castGlslExpression(baseIn.expr, baseIn.type, outType);
        const expExpr = castGlslExpression(expIn.expr, expIn.type, outType);
        const v = allocVar('pow');
        bodyLines.push(`${toGlslType(outType)} ${v} = pow(max(${baseExpr}, 1e-5), ${expExpr});`);
        out.set('out', { expr: v, type: outType });
        break;
      }
      case 'math_dot': {
        const aIn = getNumericInput(nodeId, 'a', 'vec3(0.0, 0.0, 1.0)', 'float3');
        const bIn = getNumericInput(nodeId, 'b', 'vec3(0.0, 0.0, 1.0)', 'float3');
        const dim = Math.max(numericDimension(aIn.type), numericDimension(bIn.type)) as
          | 1
          | 2
          | 3
          | 4;
        const vecType = dimensionToNumericType(dim);
        const aExpr = castGlslExpression(aIn.expr, aIn.type, vecType);
        const bExpr = castGlslExpression(bIn.expr, bIn.type, vecType);
        const v = allocVar('dot');
        bodyLines.push(`float ${v} = dot(${aExpr}, ${bExpr});`);
        out.set('out', { expr: v, type: 'float' });
        break;
      }
      case 'math_normalize': {
        const xIn = getNumericInput(nodeId, 'x', 'vec3(0.0, 1.0, 0.0)', 'float3');
        const v = allocVar('norm');
        if (xIn.type === 'float') {
          bodyLines.push(`float ${v} = sign(${xIn.expr});`);
        } else {
          bodyLines.push(
            `${toGlslType(xIn.type)} ${v} = length(${xIn.expr}) > 1e-5 ? normalize(${xIn.expr}) : ${defaultGlslLiteralForType(xIn.type)};`,
          );
        }
        out.set('out', { expr: v, type: xIn.type });
        break;
      }
      case 'util_split': {
        const inVal = getNumericInput(nodeId, 'in', 'vec4(0.0, 0.0, 0.0, 1.0)', 'float4');
        const asVec4 = castGlslExpression(inVal.expr, inVal.type, 'float4');
        const v = allocVar('split');
        bodyLines.push(`vec4 ${v} = ${asVec4};`);
        out.set('x', { expr: `${v}.x`, type: 'float' });
        out.set('y', { expr: `${v}.y`, type: 'float' });
        out.set('z', { expr: `${v}.z`, type: 'float' });
        out.set('w', { expr: `${v}.w`, type: 'float' });
        out.set('xy', { expr: `${v}.xy`, type: 'float2' });
        out.set('xyz', { expr: `${v}.xyz`, type: 'float3' });
        const mask = parseSwizzleMask(node.params.swizzle);
        out.set('swizzle', {
          expr: `${v}.${mask}`,
          type: dimensionToNumericType(mask.length as 1 | 2 | 3 | 4),
        });
        break;
      }
      case 'util_combine': {
        const xIn = getNumericInput(nodeId, 'x', '0.0', 'float');
        const yIn = getNumericInput(nodeId, 'y', '0.0', 'float');
        const zIn = getNumericInput(nodeId, 'z', '0.0', 'float');
        const wIn = getNumericInput(nodeId, 'w', '1.0', 'float');
        const x = castGlslExpression(xIn.expr, xIn.type, 'float');
        const y = castGlslExpression(yIn.expr, yIn.type, 'float');
        const z = castGlslExpression(zIn.expr, zIn.type, 'float');
        const w = castGlslExpression(wIn.expr, wIn.type, 'float');
        const v = allocVar('combine');
        bodyLines.push(`vec4 ${v} = vec4(${x}, ${y}, ${z}, ${w});`);
        out.set('xy', { expr: `${v}.xy`, type: 'float2' });
        out.set('xyz', { expr: `${v}.xyz`, type: 'float3' });
        out.set('xyzw', { expr: v, type: 'float4' });
        break;
      }
      case 'util_fresnel': {
        const nIn = getNumericInput(nodeId, 'normal', 'violet_safe_normalize(vNormalWs)', 'float3');
        const vIn = getNumericInput(
          nodeId,
          'view_dir',
          'violet_safe_normalize(uCameraPos - vPositionWs)',
          'float3',
        );
        const pIn = getNumericInput(
          nodeId,
          'power',
          formatFloat(node.params.power ?? 5.0),
          'float',
        );
        const nExpr = castGlslExpression(nIn.expr, nIn.type, 'float3');
        const vExpr = castGlslExpression(vIn.expr, vIn.type, 'float3');
        const pExpr = castGlslExpression(pIn.expr, pIn.type, 'float');
        const res = allocVar('fresnel');
        bodyLines.push(
          `float ${res} = pow(max(1.0 - saturate(dot(${nExpr}, ${vExpr})), 1e-5), ${pExpr});`,
        );
        out.set('out', { expr: res, type: 'float' });
        break;
      }
      case 'util_normal_unpack': {
        const packedIn = getNumericInput(nodeId, 'packed', 'vec3(0.5, 0.5, 1.0)', 'float3');
        const strIn = getNumericInput(
          nodeId,
          'strength',
          formatFloat(node.params.strength ?? 1.0),
          'float',
        );
        const packedExpr = castGlslExpression(packedIn.expr, packedIn.type, 'float3');
        const strExpr = castGlslExpression(strIn.expr, strIn.type, 'float');
        const unpacked = allocVar('normal_ts');
        bodyLines.push(`vec3 ${unpacked}_raw = ${packedExpr} * 2.0 - 1.0;`);
        bodyLines.push(
          `vec3 ${unpacked} = violet_safe_normalize(vec3(${unpacked}_raw.xy * ${strExpr}, ${unpacked}_raw.z));`,
        );
        out.set('out', { expr: unpacked, type: 'float3' });
        break;
      }
      case 'custom_hlsl': {
        const prepared = customNodes.get(nodeId);
        if (!prepared) break;
        const args = prepared.inputs.map((pin) => {
          const inp = getNumericInput(
            nodeId,
            pin.id,
            defaultGlslLiteralForType(pin.type),
            pin.type,
          );
          return castGlslExpression(inp.expr, inp.type, pin.type);
        });
        const v = allocVar(prepared.fnName);
        bodyLines.push(
          `${toGlslType(prepared.outputType)} ${v} = ${prepared.fnName}(${args.join(', ')});`,
        );
        out.set('out', { expr: v, type: prepared.outputType });
        break;
      }
      case 'pbr_output':
        break;
    }
  }

  const resolveMaster = (
    handleId: string,
    targetType: NumericSocketType,
    fallback: string,
  ): string => {
    const edge = incomingByTargetHandle.get(`${outputNode.id}:${handleId}`);
    if (!edge) return fallback;
    const val = outputsByNode.get(edge.source)?.get(edge.sourceHandle);
    if (!val || !isNumericSocket(val.type)) return fallback;
    return castGlslExpression(val.expr, val.type, targetType);
  };

  const usesAlphaCutoff = incomingByTargetHandle.has(`${outputNode.id}:opacity`);
  const hasNormalTs = incomingByTargetHandle.has(`${outputNode.id}:normal_ts`);
  const hasNormalWs = incomingByTargetHandle.has(`${outputNode.id}:normal_ws`);

  const uniformDeclLines = uniforms.map((u) => `uniform ${u.type} ${u.uniformName};`);

  const customHelperLines: string[] = [];
  const orderedHelpers = orderedIds
    .map((id) => customNodes.get(id))
    .filter((h): h is PreparedCustomHlslNode => h !== undefined);

  for (const helper of orderedHelpers) {
    const paramsSig = helper.inputs.map((inp) => `${toGlslType(inp.type)} ${inp.name}`).join(', ');
    const customGlslOverride = helper.rawGlslCode?.trim();
    const glslBodyLines = customGlslOverride
      ? /\breturn\b/.test(customGlslOverride)
        ? customGlslOverride.split(/\r?\n/)
        : [`return ${customGlslOverride.replace(/;\s*$/, '')};`]
      : helper.bodyLines.map(translateHlslBodyToGlsl);

    customHelperLines.push(`${toGlslType(helper.outputType)} ${helper.fnName}(${paramsSig}) {`);
    for (const line of glslBodyLines) {
      customHelperLines.push(`    ${line}`);
    }
    customHelperLines.push('}');
    customHelperLines.push('');
  }

  const albedoExpr = resolveMaster('albedo', 'float3', 'vec3(1.0, 1.0, 1.0)');
  const roughnessExpr = resolveMaster('roughness', 'float', '0.5');
  const metallicExpr = resolveMaster('metallic', 'float', '0.0');
  const emissiveExpr = resolveMaster('emissive', 'float3', 'vec3(0.0, 0.0, 0.0)');
  const opacityExpr = resolveMaster('opacity', 'float', '1.0');

  const normalEvalLines: string[] = [];
  if (hasNormalTs) {
    const nTsExpr = resolveMaster('normal_ts', 'float3', 'vec3(0.0, 0.0, 1.0)');
    normalEvalLines.push(`vec3 tangent_normal = violet_safe_normalize(${nTsExpr});`);
    normalEvalLines.push('vec3 n = violet_safe_normalize(vNormalWs);');
    normalEvalLines.push('vec3 t = violet_safe_normalize(vTangentWs.xyz - n * dot(vTangentWs.xyz, n));');
    normalEvalLines.push('vec3 b = violet_safe_normalize(cross(n, t)) * vTangentWs.w;');
    normalEvalLines.push('mat3 tbn = mat3(t, b, n);');
    normalEvalLines.push('vec3 N = violet_safe_normalize(tbn * tangent_normal);');
  } else if (hasNormalWs) {
    const nWsExpr = resolveMaster('normal_ws', 'float3', 'vNormalWs');
    normalEvalLines.push(`vec3 N = violet_safe_normalize(${nWsExpr});`);
  } else {
    normalEvalLines.push('vec3 N = violet_safe_normalize(vNormalWs);');
  }

  const mainLines: string[] = [
    'void main() {',
    ...bodyLines.map((l) => `    ${l}`),
    '',
    `    vec3 mat_albedo = max(${albedoExpr}, vec3(0.0));`,
    `    float mat_roughness = clamp(${roughnessExpr}, 0.04, 1.0);`,
    `    float mat_metallic = clamp(${metallicExpr}, 0.0, 1.0);`,
    `    vec3 mat_emissive = max(${emissiveExpr}, vec3(0.0));`,
    `    float mat_opacity = ${opacityExpr};`,
    ...(usesAlphaCutoff ? ['    if (mat_opacity < 0.5) discard;'] : []),
    '',
    ...normalEvalLines.map((l) => `    ${l}`),
    '    if (!gl_FrontFacing) N = -N;',
    '    vec3 V = violet_safe_normalize(uCameraPos - vPositionWs);',
    '    vec3 F0 = mix(vec3(0.04), mat_albedo, mat_metallic);',
    '',
    '    vec3 keyDir = normalize(vec3(0.65, 0.8, 0.55));',
    '    vec3 rimDir = normalize(vec3(-0.7, 0.35, -0.6));',
    '    vec3 Lo = vec3(0.0);',
    '    Lo += violet_eval_dir_light(N, V, keyDir, vec3(2.8, 2.7, 2.55), mat_albedo, mat_roughness, mat_metallic, F0);',
    '    Lo += violet_eval_dir_light(N, V, rimDir, vec3(0.9, 1.15, 1.65), mat_albedo, mat_roughness, mat_metallic, F0);',
    '',
    '    float hemi = N.y * 0.5 + 0.5;',
    '    vec3 ambientDiff = mix(vec3(0.11, 0.10, 0.14), vec3(0.32, 0.38, 0.52), hemi) * mat_albedo * (1.0 - mat_metallic);',
    '    vec3 R = reflect(-V, N);',
    '    float envHemi = R.y * 0.5 + 0.5;',
    '    vec3 envColor = mix(vec3(0.14, 0.13, 0.19), vec3(0.58, 0.68, 0.88), envHemi);',
    '    vec3 envF = violet_fresnel_schlick(max(dot(N, V), 0.0), F0);',
    '    vec3 ambientSpec = envColor * envF * mix(1.0, 0.25, mat_roughness);',
    '',
    '    vec3 color = ambientDiff + ambientSpec + Lo + mat_emissive;',
    '    color = violet_aces_tonemap(color);',
    '    color = pow(color, vec3(1.0 / 2.2));',
    '    fragColor = vec4(color, 1.0);',
    '}',
  ];

  const sections = [
    GLSL_PREAMBLE.trimEnd(),
    ...(uniformDeclLines.length > 0 ? ['', ...uniformDeclLines] : []),
    ...(customHelperLines.length > 0 ? ['', ...customHelperLines] : []),
    '',
    ...mainLines,
    '',
  ];

  return {
    ok: true,
    vertexShader: PREVIEW_VERTEX_SHADER,
    fragmentShader: sections.join('\n'),
    uniforms,
    diagnostics,
    usesAlphaCutoff,
  };
}
