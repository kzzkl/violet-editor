import { NODE_REGISTRY } from './nodeRegistry';
import type {
  CustomHlslInputDef,
  CustomHlslPinId,
  MaterialConstantField,
  MaterialConstantFieldType,
  MaterialEdge,
  MaterialGraph,
  MaterialNode,
  MaterialNodeKind,
  MaterialNodeParams,
  NumericSocketType,
  SamplerPreset,
} from './types';

export const VMAT_FORMAT = 'violet-material-graph' as const;
export const VMAT_VERSION = 1 as const;
export const VMAT_STORAGE_KEY = 'violet-editor.material-graph.v4' as const;

export interface VmatDocumentV1 {
  format: typeof VMAT_FORMAT;
  version: typeof VMAT_VERSION;
  materialName: string;
  nodes: MaterialNode[];
  edges: MaterialEdge[];
}

export type ParseMaterialGraphResult =
  | { ok: true; graph: MaterialGraph }
  | { ok: false; error: string };

const VALID_SAMPLERS = new Set<SamplerPreset>([
  'linear_repeat',
  'linear_clamp',
  'point_repeat',
  'point_clamp',
]);

const VALID_NUMERIC_TYPES = new Set<NumericSocketType>([
  'float',
  'float2',
  'float3',
  'float4',
]);

const VALID_CUSTOM_PIN_IDS = new Set<CustomHlslPinId>(['a', 'b', 'c', 'd']);

const VALID_CONSTANT_FIELD_TYPES = new Set<MaterialConstantFieldType>([
  'float',
  'float2',
  'float3',
  'float4',
  'color3',
  'uint',
]);

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isNumberTuple<N extends number>(
  val: unknown,
  length: N,
): val is number[] {
  return Array.isArray(val) && val.length === length && val.every(isFiniteNumber);
}

function isMaterialNodeKind(val: unknown): val is MaterialNodeKind {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(NODE_REGISTRY, val);
}

function cloneNodeParams(params: MaterialNodeParams): MaterialNodeParams {
  const out: MaterialNodeParams = {};
  if (params.paramName !== undefined) out.paramName = params.paramName;
  if (params.scalar !== undefined) out.scalar = params.scalar;
  if (params.uintValue !== undefined) out.uintValue = params.uintValue;
  if (params.vec2 !== undefined) out.vec2 = [params.vec2[0], params.vec2[1]];
  if (params.vec3 !== undefined) out.vec3 = [params.vec3[0], params.vec3[1], params.vec3[2]];
  if (params.color3 !== undefined) {
    out.color3 = [params.color3[0], params.color3[1], params.color3[2]];
  }
  if (params.sampler !== undefined) out.sampler = params.sampler;
  if (params.fallbackColor !== undefined) {
    out.fallbackColor = [
      params.fallbackColor[0],
      params.fallbackColor[1],
      params.fallbackColor[2],
      params.fallbackColor[3],
    ];
  }
  if (params.a !== undefined) out.a = params.a;
  if (params.b !== undefined) out.b = params.b;
  if (params.t !== undefined) out.t = params.t;
  if (params.min !== undefined) out.min = params.min;
  if (params.max !== undefined) out.max = params.max;
  if (params.power !== undefined) out.power = params.power;
  if (params.strength !== undefined) out.strength = params.strength;
  if (params.swizzle !== undefined) out.swizzle = params.swizzle;
  if (params.customFnName !== undefined) out.customFnName = params.customFnName;
  if (params.customCode !== undefined) out.customCode = params.customCode;
  if (params.customGlslCode !== undefined) out.customGlslCode = params.customGlslCode;
  if (params.customOutputType !== undefined) out.customOutputType = params.customOutputType;
  if (params.customInputs !== undefined) {
    out.customInputs = params.customInputs.map((pin) => ({ ...pin }));
  }
  if (params.constantFields !== undefined) {
    out.constantFields = params.constantFields.map((field) => ({
      id: field.id,
      name: field.name,
      type: field.type,
      ...(field.scalar !== undefined ? { scalar: field.scalar } : {}),
      ...(field.uintValue !== undefined ? { uintValue: field.uintValue } : {}),
      ...(field.vec2 !== undefined ? { vec2: [field.vec2[0], field.vec2[1]] } : {}),
      ...(field.vec3 !== undefined
        ? { vec3: [field.vec3[0], field.vec3[1], field.vec3[2]] }
        : {}),
      ...(field.vec4 !== undefined
        ? { vec4: [field.vec4[0], field.vec4[1], field.vec4[2], field.vec4[3]] }
        : {}),
      ...(field.color3 !== undefined
        ? { color3: [field.color3[0], field.color3[1], field.color3[2]] }
        : {}),
      ...(field.fallbackColor !== undefined
        ? {
            fallbackColor: [
              field.fallbackColor[0],
              field.fallbackColor[1],
              field.fallbackColor[2],
              field.fallbackColor[3],
            ],
          }
        : {}),
    }));
  }
  return out;
}

function validateNodeParams(
  raw: unknown,
  nodeId: string,
): { ok: true; params: MaterialNodeParams } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: `Node "${nodeId}" has invalid "params" (expected object).` };
  }

  const out: MaterialNodeParams = {};

  const checkOptString = (
    key: 'paramName' | 'swizzle' | 'customFnName' | 'customCode' | 'customGlslCode',
  ): string | null => {
    const val = raw[key];
    if (val === undefined) return null;
    if (typeof val !== 'string') {
      return `Node "${nodeId}" param "${key}" must be a string.`;
    }
    out[key] = val;
    return null;
  };

  for (const key of [
    'paramName',
    'swizzle',
    'customFnName',
    'customCode',
    'customGlslCode',
  ] as const) {
    const err = checkOptString(key);
    if (err) return { ok: false, error: err };
  }

  for (const key of ['scalar', 'uintValue', 'a', 'b', 't', 'min', 'max', 'power', 'strength'] as const) {
    const val = raw[key];
    if (val === undefined) continue;
    if (!isFiniteNumber(val)) {
      return { ok: false, error: `Node "${nodeId}" param "${key}" must be a finite number.` };
    }
    out[key] = val;
  }

  if (raw.vec2 !== undefined) {
    if (!isNumberTuple(raw.vec2, 2)) {
      return { ok: false, error: `Node "${nodeId}" param "vec2" must be a 2-number tuple.` };
    }
    out.vec2 = [raw.vec2[0], raw.vec2[1]];
  }

  if (raw.vec3 !== undefined) {
    if (!isNumberTuple(raw.vec3, 3)) {
      return { ok: false, error: `Node "${nodeId}" param "vec3" must be a 3-number tuple.` };
    }
    out.vec3 = [raw.vec3[0], raw.vec3[1], raw.vec3[2]];
  }

  if (raw.color3 !== undefined) {
    if (!isNumberTuple(raw.color3, 3)) {
      return { ok: false, error: `Node "${nodeId}" param "color3" must be a 3-number tuple.` };
    }
    out.color3 = [raw.color3[0], raw.color3[1], raw.color3[2]];
  }

  if (raw.fallbackColor !== undefined) {
    if (!isNumberTuple(raw.fallbackColor, 4)) {
      return {
        ok: false,
        error: `Node "${nodeId}" param "fallbackColor" must be a 4-number RGBA tuple.`,
      };
    }
    out.fallbackColor = [
      raw.fallbackColor[0],
      raw.fallbackColor[1],
      raw.fallbackColor[2],
      raw.fallbackColor[3],
    ];
  }

  if (raw.sampler !== undefined) {
    if (typeof raw.sampler !== 'string' || !VALID_SAMPLERS.has(raw.sampler as SamplerPreset)) {
      return {
        ok: false,
        error: `Node "${nodeId}" has unsupported sampler preset "${String(raw.sampler)}".`,
      };
    }
    out.sampler = raw.sampler as SamplerPreset;
  }

  if (raw.customOutputType !== undefined) {
    if (
      typeof raw.customOutputType !== 'string' ||
      !VALID_NUMERIC_TYPES.has(raw.customOutputType as NumericSocketType)
    ) {
      return {
        ok: false,
        error: `Node "${nodeId}" has invalid customOutputType "${String(raw.customOutputType)}".`,
      };
    }
    out.customOutputType = raw.customOutputType as NumericSocketType;
  }

  if (raw.customInputs !== undefined) {
    if (!Array.isArray(raw.customInputs)) {
      return { ok: false, error: `Node "${nodeId}" param "customInputs" must be an array.` };
    }
    const parsedInputs: CustomHlslInputDef[] = [];
    const seenPins = new Set<string>();
    for (let i = 0; i < raw.customInputs.length; i += 1) {
      const entry = raw.customInputs[i];
      if (!isRecord(entry)) {
        return {
          ok: false,
          error: `Node "${nodeId}" customInputs[${i}] must be an object.`,
        };
      }
      if (
        typeof entry.id !== 'string' ||
        !VALID_CUSTOM_PIN_IDS.has(entry.id as CustomHlslPinId)
      ) {
        return {
          ok: false,
          error: `Node "${nodeId}" customInputs[${i}] has invalid pin id "${String(entry.id)}".`,
        };
      }
      if (seenPins.has(entry.id)) {
        return {
          ok: false,
          error: `Node "${nodeId}" customInputs contains duplicate pin id "${entry.id}".`,
        };
      }
      seenPins.add(entry.id);
      if (typeof entry.name !== 'string') {
        return {
          ok: false,
          error: `Node "${nodeId}" customInputs[${i}] name must be a string.`,
        };
      }
      if (
        typeof entry.type !== 'string' ||
        !VALID_NUMERIC_TYPES.has(entry.type as NumericSocketType)
      ) {
        return {
          ok: false,
          error: `Node "${nodeId}" customInputs[${i}] has invalid type "${String(entry.type)}".`,
        };
      }
      parsedInputs.push({
        id: entry.id as CustomHlslPinId,
        name: entry.name,
        type: entry.type as NumericSocketType,
      });
    }
    out.customInputs = parsedInputs;
  }

  if (raw.constantFields !== undefined) {
    if (!Array.isArray(raw.constantFields)) {
      return { ok: false, error: `Node "${nodeId}" param "constantFields" must be an array.` };
    }
    const parsedFields: MaterialConstantField[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < raw.constantFields.length; i += 1) {
      const entry = raw.constantFields[i];
      if (!isRecord(entry)) {
        return { ok: false, error: `Node "${nodeId}" constantFields[${i}] must be an object.` };
      }
      if (typeof entry.id !== 'string' || entry.id.trim().length === 0) {
        return {
          ok: false,
          error: `Node "${nodeId}" constantFields[${i}].id must be a non-empty string.`,
        };
      }
      if (seenIds.has(entry.id)) {
        return {
          ok: false,
          error: `Node "${nodeId}" constantFields contains duplicate id "${entry.id}".`,
        };
      }
      seenIds.add(entry.id);
      if (typeof entry.name !== 'string') {
        return {
          ok: false,
          error: `Node "${nodeId}" constantFields[${i}].name must be a string.`,
        };
      }
      // Backward-compatible migration: legacy constantFields with type "texture2d" map to "uint".
      const normalizedType = entry.type === 'texture2d' ? 'uint' : entry.type;
      if (
        typeof normalizedType !== 'string' ||
        !VALID_CONSTANT_FIELD_TYPES.has(normalizedType as MaterialConstantFieldType)
      ) {
        return {
          ok: false,
          error: `Node "${nodeId}" constantFields[${i}] has invalid type "${String(entry.type)}".`,
        };
      }

      const field: MaterialConstantField = {
        id: entry.id,
        name: entry.name,
        type: normalizedType as MaterialConstantFieldType,
      };
      if (entry.scalar !== undefined) {
        if (!isFiniteNumber(entry.scalar)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].scalar must be a finite number.`,
          };
        }
        field.scalar = entry.scalar;
      }
      if (entry.uintValue !== undefined) {
        if (!isFiniteNumber(entry.uintValue)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].uintValue must be a finite number.`,
          };
        }
        field.uintValue = Math.max(0, Math.floor(entry.uintValue));
      }
      if (entry.vec2 !== undefined) {
        if (!isNumberTuple(entry.vec2, 2)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].vec2 must be a 2-number tuple.`,
          };
        }
        field.vec2 = [entry.vec2[0], entry.vec2[1]];
      }
      if (entry.vec3 !== undefined) {
        if (!isNumberTuple(entry.vec3, 3)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].vec3 must be a 3-number tuple.`,
          };
        }
        field.vec3 = [entry.vec3[0], entry.vec3[1], entry.vec3[2]];
      }
      if (entry.vec4 !== undefined) {
        if (!isNumberTuple(entry.vec4, 4)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].vec4 must be a 4-number tuple.`,
          };
        }
        field.vec4 = [entry.vec4[0], entry.vec4[1], entry.vec4[2], entry.vec4[3]];
      }
      if (entry.color3 !== undefined) {
        if (!isNumberTuple(entry.color3, 3)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].color3 must be a 3-number tuple.`,
          };
        }
        field.color3 = [entry.color3[0], entry.color3[1], entry.color3[2]];
      }
      if (entry.fallbackColor !== undefined) {
        if (!isNumberTuple(entry.fallbackColor, 4)) {
          return {
            ok: false,
            error: `Node "${nodeId}" constantFields[${i}].fallbackColor must be a 4-number RGBA tuple.`,
          };
        }
        field.fallbackColor = [
          entry.fallbackColor[0],
          entry.fallbackColor[1],
          entry.fallbackColor[2],
          entry.fallbackColor[3],
        ];
      }
      parsedFields.push(field);
    }
    out.constantFields = parsedFields;
  }

  return { ok: true, params: out };
}

export function serializeMaterialGraph(graph: MaterialGraph): string {
  const doc: VmatDocumentV1 = {
    format: VMAT_FORMAT,
    version: VMAT_VERSION,
    materialName: graph.materialName,
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      position: {
        x: Number(node.position.x.toFixed(2)),
        y: Number(node.position.y.toFixed(2)),
      },
      ...(node.label !== undefined ? { label: node.label } : {}),
      params: cloneNodeParams(node.params),
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle,
      target: edge.target,
      targetHandle: edge.targetHandle,
    })),
  };

  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function parseMaterialGraphJson(raw: string): ParseMaterialGraphResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, error: 'Empty .vmat.json content.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return { ok: false, error: `Malformed JSON: ${detail}` };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Invalid .vmat.json document: expected a JSON object at root.' };
  }

  if (parsed.format !== VMAT_FORMAT) {
    return {
      ok: false,
      error: `Unsupported material file format "${String(parsed.format ?? '')}" (expected "${VMAT_FORMAT}").`,
    };
  }

  if (parsed.version !== VMAT_VERSION) {
    return {
      ok: false,
      error: `Unsupported .vmat.json version "${String(parsed.version ?? '')}" (expected ${VMAT_VERSION}).`,
    };
  }

  if (typeof parsed.materialName !== 'string') {
    return { ok: false, error: 'Field "materialName" must be a string.' };
  }

  if (!Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
    return { ok: false, error: 'Field "nodes" must be a non-empty array.' };
  }

  if (!Array.isArray(parsed.edges)) {
    return { ok: false, error: 'Field "edges" must be an array.' };
  }

  const nodeIds = new Set<string>();
  const nodes: MaterialNode[] = [];

  for (let i = 0; i < parsed.nodes.length; i += 1) {
    const item = parsed.nodes[i];
    if (!isRecord(item)) {
      return { ok: false, error: `nodes[${i}] must be an object.` };
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      return { ok: false, error: `nodes[${i}].id must be a non-empty string.` };
    }
    if (nodeIds.has(item.id)) {
      return { ok: false, error: `Duplicate node id "${item.id}".` };
    }
    nodeIds.add(item.id);

    if (!isMaterialNodeKind(item.kind)) {
      return {
        ok: false,
        error: `Node "${item.id}" has unknown node kind "${String(item.kind)}".`,
      };
    }

    if (
      !isRecord(item.position) ||
      !isFiniteNumber(item.position.x) ||
      !isFiniteNumber(item.position.y)
    ) {
      return {
        ok: false,
        error: `Node "${item.id}" must have a numeric position { x, y }.`,
      };
    }

    if (item.label !== undefined && typeof item.label !== 'string') {
      return { ok: false, error: `Node "${item.id}" label must be a string.` };
    }

    const paramsRes = validateNodeParams(item.params ?? {}, item.id);
    if (!paramsRes.ok) {
      return paramsRes;
    }

    nodes.push({
      id: item.id,
      kind: item.kind,
      position: { x: item.position.x, y: item.position.y },
      ...(item.label !== undefined ? { label: item.label } : {}),
      params: paramsRes.params,
    });
  }

  const edgeIds = new Set<string>();
  const edges: MaterialEdge[] = [];

  for (let i = 0; i < parsed.edges.length; i += 1) {
    const item = parsed.edges[i];
    if (!isRecord(item)) {
      return { ok: false, error: `edges[${i}] must be an object.` };
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      return { ok: false, error: `edges[${i}].id must be a non-empty string.` };
    }
    if (edgeIds.has(item.id)) {
      return { ok: false, error: `Duplicate edge id "${item.id}".` };
    }
    edgeIds.add(item.id);

    if (
      typeof item.source !== 'string' ||
      typeof item.sourceHandle !== 'string' ||
      typeof item.target !== 'string' ||
      typeof item.targetHandle !== 'string' ||
      item.source.length === 0 ||
      item.sourceHandle.length === 0 ||
      item.target.length === 0 ||
      item.targetHandle.length === 0
    ) {
      return {
        ok: false,
        error: `Edge "${item.id}" requires non-empty source, sourceHandle, target, and targetHandle.`,
      };
    }

    if (!nodeIds.has(item.source) || !nodeIds.has(item.target)) {
      return {
        ok: false,
        error: `Edge "${item.id}" references missing node(s): ${item.source} -> ${item.target}.`,
      };
    }

    edges.push({
      id: item.id,
      source: item.source,
      sourceHandle: item.sourceHandle,
      target: item.target,
      targetHandle: item.targetHandle,
    });
  }

  return {
    ok: true,
    graph: {
      materialName: parsed.materialName,
      nodes,
      edges,
    },
  };
}

export function saveMaterialGraphToStorage(
  graph: MaterialGraph,
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  try {
    const target = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined);
    if (!target) return false;
    target.setItem(VMAT_STORAGE_KEY, serializeMaterialGraph(graph));
    return true;
  } catch {
    return false;
  }
}

export function loadMaterialGraphFromStorage(
  storage?: Pick<Storage, 'getItem'>,
): MaterialGraph | null {
  try {
    const target = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined);
    if (!target) return null;
    const raw = target.getItem(VMAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseMaterialGraphJson(raw);
    return parsed.ok ? parsed.graph : null;
  } catch {
    return null;
  }
}

export function clearMaterialGraphStorage(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    const target = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined);
    target?.removeItem(VMAT_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments.
  }
}
