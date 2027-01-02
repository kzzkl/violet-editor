import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import { compileMaterialGraph, sanitizeIdentifier } from '@/material/compiler';
import { createDefaultMaterialGraph } from '@/material/defaultGraph';
import {
  MATERIAL_CONSTANT_ADD_HANDLE,
  SOCKET_COLORS,
  canConnectSocketTypes,
  constantFieldToSocketType,
  createDefaultConstantField,
  createMaterialNode,
  getNodeInputs,
  getNodeOutputs,
} from '@/material/nodeRegistry';
import type {
  CompileResult,
  MaterialConstantField,
  MaterialConstantFieldType,
  MaterialEdge,
  MaterialGraph,
  MaterialNode,
  MaterialNodeKind,
  MaterialNodeParams,
  SocketDef,
} from '@/material/types';

export interface MaterialFlowNodeData extends Record<string, unknown> {
  kind: MaterialNodeKind;
  params: MaterialNodeParams;
}

export type MaterialFlowNodeType = Node<MaterialFlowNodeData, 'materialNode'>;

export interface MaterialGraphSnapshot {
  materialName: string;
  nodes: MaterialFlowNodeType[];
  edges: Edge[];
  nextNodeSeq: number;
}

export interface MaterialEditorState {
  materialName: string;
  nodes: MaterialFlowNodeType[];
  edges: Edge[];
  compileResult: CompileResult;
  nextNodeSeq: number;
  past: MaterialGraphSnapshot[];
  future: MaterialGraphSnapshot[];
  /**
   * Captured when a node drag starts (`dragging: true`) and committed as one
   * coalesced history entry when the drag completes (`dragging: false`).
   */
  dragSnapshot: MaterialGraphSnapshot | null;
}

export type MaterialEditorAction =
  | { type: 'SET_MATERIAL_NAME'; name: string }
  | { type: 'NODES_CHANGE'; changes: NodeChange<MaterialFlowNodeType>[] }
  | { type: 'EDGES_CHANGE'; changes: EdgeChange[] }
  | { type: 'SELECT_ONLY_EDGE'; edgeId: string }
  | { type: 'UPDATE_PARAMS'; nodeId: string; patch: Partial<MaterialNodeParams> }
  | {
      type: 'ADD_CONSTANT_FIELD';
      nodeId: string;
      fieldType?: MaterialConstantFieldType;
    }
  | {
      type: 'UPDATE_CONSTANT_FIELD';
      nodeId: string;
      fieldId: string;
      patch: Partial<MaterialConstantField>;
    }
  | { type: 'REMOVE_CONSTANT_FIELD'; nodeId: string; fieldId: string }
  | { type: 'REORDER_CONSTANT_FIELD'; nodeId: string; fromIndex: number; toIndex: number }
  | {
      type: 'ADD_NODE';
      kind: MaterialNodeKind;
      position?: { x: number; y: number };
      avoidOverlap?: boolean;
    }
  | { type: 'DELETE_NODE'; nodeId: string }
  | { type: 'CONNECT'; connection: Connection }
  | { type: 'RECONNECT'; oldEdge: Edge; newConnection: Connection }
  | { type: 'REMOVE_EDGE'; edgeId: string }
  | { type: 'DISCONNECT_INPUT'; nodeId: string; handleId: string }
  | { type: 'REMOVE_SELECTED_EDGES' }
  | { type: 'LOAD_GRAPH'; graph: MaterialGraph; recordHistory?: boolean }
  | { type: 'RESET_DEFAULT' }
  | { type: 'UNDO' }
  | { type: 'REDO' };

const MAX_HISTORY_ENTRIES = 60;

function cloneConstantField(field: MaterialConstantField): MaterialConstantField {
  return {
    id: field.id,
    name: field.name,
    type: field.type,
    ...(field.scalar !== undefined ? { scalar: field.scalar } : {}),
    ...(field.uintValue !== undefined ? { uintValue: field.uintValue } : {}),
    ...(field.vec2 ? { vec2: [field.vec2[0], field.vec2[1]] } : {}),
    ...(field.vec3 ? { vec3: [field.vec3[0], field.vec3[1], field.vec3[2]] } : {}),
    ...(field.vec4 ? { vec4: [field.vec4[0], field.vec4[1], field.vec4[2], field.vec4[3]] } : {}),
    ...(field.color3 ? { color3: [field.color3[0], field.color3[1], field.color3[2]] } : {}),
    ...(field.fallbackColor
      ? {
          fallbackColor: [
            field.fallbackColor[0],
            field.fallbackColor[1],
            field.fallbackColor[2],
            field.fallbackColor[3],
          ],
        }
      : {}),
  };
}

function cloneParams(params: MaterialNodeParams): MaterialNodeParams {
  return {
    ...params,
    ...(params.vec2 ? { vec2: [params.vec2[0], params.vec2[1]] } : {}),
    ...(params.vec3 ? { vec3: [params.vec3[0], params.vec3[1], params.vec3[2]] } : {}),
    ...(params.color3 ? { color3: [params.color3[0], params.color3[1], params.color3[2]] } : {}),
    ...(params.fallbackColor
      ? {
          fallbackColor: [
            params.fallbackColor[0],
            params.fallbackColor[1],
            params.fallbackColor[2],
            params.fallbackColor[3],
          ],
        }
      : {}),
    ...(params.customInputs
      ? { customInputs: params.customInputs.map((pin) => ({ ...pin })) }
      : {}),
    ...(params.constantFields
      ? { constantFields: params.constantFields.map(cloneConstantField) }
      : {}),
  };
}

function cloneFlowNode(node: MaterialFlowNodeType): MaterialFlowNodeType {
  return {
    ...node,
    position: { x: node.position.x, y: node.position.y },
    data: {
      kind: node.data.kind,
      params: cloneParams(node.data.params),
    },
    ...(node.measured ? { measured: { ...node.measured } } : {}),
  };
}

function cloneFlowEdge(edge: Edge): Edge {
  return {
    ...edge,
    ...(edge.style ? { style: { ...edge.style } } : {}),
  };
}

function takeSnapshot(state: MaterialEditorState): MaterialGraphSnapshot {
  return {
    materialName: state.materialName,
    nodes: state.nodes.map(cloneFlowNode),
    edges: state.edges.map(cloneFlowEdge),
    nextNodeSeq: state.nextNodeSeq,
  };
}

function pushPast(
  past: MaterialGraphSnapshot[],
  snapshot: MaterialGraphSnapshot,
): MaterialGraphSnapshot[] {
  const next = [...past, snapshot];
  return next.length > MAX_HISTORY_ENTRIES
    ? next.slice(next.length - MAX_HISTORY_ENTRIES)
    : next;
}

/**
 * Restores a historical snapshot while preserving live `@xyflow/react` v12 `node.measured`
 * dimensions from currently mounted nodes (and falling back to snapshot-recorded `measured`)
 * so Undo/Redo never triggers the `visibility: hidden` canvas flicker (P-008).
 */
function restoreSnapshotPreservingMeasured(
  currentNodes: MaterialFlowNodeType[],
  snapshot: MaterialGraphSnapshot,
): { nodes: MaterialFlowNodeType[]; edges: Edge[] } {
  const liveMeasuredById = new Map<string, MaterialFlowNodeType['measured']>();
  for (const node of currentNodes) {
    if (node.measured) {
      liveMeasuredById.set(node.id, node.measured);
    }
  }

  const restoredNodes = snapshot.nodes.map((snapNode) => {
    const measured = liveMeasuredById.get(snapNode.id) ?? snapNode.measured;
    return {
      ...snapNode,
      position: { x: snapNode.position.x, y: snapNode.position.y },
      data: {
        kind: snapNode.data.kind,
        params: cloneParams(snapNode.data.params),
      },
      ...(measured ? { measured: { ...measured } } : {}),
    };
  });

  const restoredEdges = snapshot.edges.map((e) => ({
    ...cloneFlowEdge(e),
    interactionWidth: 10,
    style: {
      ...(e.style ?? {}),
      stroke: getEdgeStroke(e.source, e.sourceHandle, restoredNodes),
      strokeWidth: 2,
    },
  }));

  return { nodes: restoredNodes, edges: restoredEdges };
}

function positionsDiffer(
  beforeNodes: MaterialFlowNodeType[],
  afterNodes: MaterialFlowNodeType[],
): boolean {
  const beforePos = new Map<string, { x: number; y: number }>();
  for (const node of beforeNodes) {
    beforePos.set(node.id, node.position);
  }
  for (const node of afterNodes) {
    const prev = beforePos.get(node.id);
    if (!prev) continue;
    if (Math.abs(prev.x - node.position.x) > 1e-3 || Math.abs(prev.y - node.position.y) > 1e-3) {
      return true;
    }
  }
  return false;
}

function getEdgeStroke(
  sourceId: string,
  sourceHandle: string | null | undefined,
  nodes: MaterialFlowNodeType[],
): string {
  const srcNode = nodes.find((n) => n.id === sourceId);
  if (!srcNode || !sourceHandle) return '#8b5cf6';
  const srcSocket = getNodeOutputs(srcNode.data).find((s) => s.id === sourceHandle);
  return srcSocket ? SOCKET_COLORS[srcSocket.type] : '#8b5cf6';
}

function buildFlowEdge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  nodes: MaterialFlowNodeType[],
): Edge {
  return {
    id,
    source,
    sourceHandle,
    target,
    targetHandle,
    selectable: true,
    focusable: true,
    reconnectable: true,
    // WHY: Keep SVG hit stroke tight (10px) so adjacent wires spaced 24px apart
    // don't heavily overlap; exact nearest-curve picking in edgeHitTest handles fine selection.
    interactionWidth: 10,
    style: {
      stroke: getEdgeStroke(source, sourceHandle, nodes),
      strokeWidth: 2,
    },
  };
}

export function flowToMaterialGraph(
  materialName: string,
  nodes: MaterialFlowNodeType[],
  edges: Edge[],
): MaterialGraph {
  const materialNodes: MaterialNode[] = nodes.map((n) => ({
    id: n.id,
    kind: n.data.kind,
    position: { x: n.position.x, y: n.position.y },
    params: cloneParams(n.data.params),
  }));

  const materialEdges: MaterialEdge[] = edges
    .filter((e): e is Edge & { sourceHandle: string; targetHandle: string } =>
      Boolean(e.sourceHandle && e.targetHandle),
    )
    .map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: e.sourceHandle,
      target: e.target,
      targetHandle: e.targetHandle,
    }));

  return {
    materialName,
    nodes: materialNodes,
    edges: materialEdges,
  };
}

function computeNextNodeSeq(nodes: MaterialNode[]): number {
  let maxSeq = 0;
  for (const node of nodes) {
    const match = /_(\d+)$/.exec(node.id);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return maxSeq + 1;
}

export function createMaterialEditorStateFromGraph(graph: MaterialGraph): MaterialEditorState {
  const nodes: MaterialFlowNodeType[] = graph.nodes.map((node) => ({
    id: node.id,
    type: 'materialNode',
    position: { ...node.position },
    data: {
      kind: node.kind,
      params: cloneParams(node.params),
    },
  }));

  const edges: Edge[] = graph.edges.map((e) =>
    buildFlowEdge(e.id, e.source, e.sourceHandle, e.target, e.targetHandle, nodes),
  );

  return {
    materialName: graph.materialName,
    nodes,
    edges,
    compileResult: compileMaterialGraph(graph),
    nextNodeSeq: computeNextNodeSeq(graph.nodes),
    past: [],
    future: [],
    dragSnapshot: null,
  };
}

export function createInitialMaterialEditorState(
  initialGraph?: MaterialGraph,
): MaterialEditorState {
  return createMaterialEditorStateFromGraph(initialGraph ?? createDefaultMaterialGraph());
}

export function isValidMaterialConnection(
  conn: Edge | Connection,
  nodes: MaterialFlowNodeType[],
): boolean {
  if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) {
    return false;
  }
  if (conn.source === conn.target) return false;

  const srcNode = nodes.find((n) => n.id === conn.source);
  const dstNode = nodes.find((n) => n.id === conn.target);
  if (!srcNode || !dstNode) return false;

  const dstSocket = getNodeInputs(dstNode.data).find((s) => s.id === conn.targetHandle);
  if (!dstSocket) return false;

  // ComfyUI-style dynamic "+" socket on Material Constant accepts ANY target socket type
  // and promotes it into a matching constant field on drop.
  if (
    srcNode.data.kind === 'material_constant' &&
    conn.sourceHandle === MATERIAL_CONSTANT_ADD_HANDLE
  ) {
    return true;
  }

  const srcSocket = getNodeOutputs(srcNode.data).find((s) => s.id === conn.sourceHandle);
  if (!srcSocket) return false;

  return canConnectSocketTypes(srcSocket.type, dstSocket.type);
}

function makeUniqueFieldIdentity(
  existingFields: readonly MaterialConstantField[],
  baseName: string,
): { id: string; name: string } {
  const usedNames = new Set(existingFields.map((f) => sanitizeIdentifier(f.name, 'param')));
  const usedIds = new Set(existingFields.map((f) => f.id));

  const cleanBase = sanitizeIdentifier(baseName, 'param');
  let name = cleanBase;
  let suffix = 2;
  while (usedNames.has(name)) {
    name = `${cleanBase}_${suffix}`;
    suffix += 1;
  }

  let id = `f_${name}`;
  let idSuffix = 2;
  while (usedIds.has(id)) {
    id = `f_${name}_${idSuffix}`;
    idSuffix += 1;
  }

  return { id, name };
}

function inferConstantFieldForTarget(
  existingFields: readonly MaterialConstantField[],
  dstNode: MaterialFlowNodeType,
  dstSocket: SocketDef,
): MaterialConstantField {
  let fieldType: MaterialConstantFieldType;
  if (dstSocket.type === 'uint' || dstSocket.type === 'texture2d') {
    fieldType = 'uint';
  } else if (
    dstSocket.type === 'float3' &&
    /albedo|color|tint|emissive/i.test(`${dstSocket.id} ${dstSocket.label}`)
  ) {
    fieldType = 'color3';
  } else {
    fieldType = dstSocket.type;
  }

  const rawBase =
    dstSocket.type === 'texture2d' || dstNode.data.kind === 'bindless_texture2d'
      ? 'texture'
      : dstSocket.type === 'uint'
        ? dstSocket.id || 'uint_param'
        : dstSocket.id.length <= 2
          ? `${dstNode.data.kind.replace(/^(math|util)_/, '')}_${dstSocket.id}`
          : dstSocket.id;

  const { id, name } = makeUniqueFieldIdentity(existingFields, rawBase);
  const overrides: Partial<MaterialConstantField> = {};

  if (fieldType === 'float' && typeof dstSocket.defaultValue === 'number') {
    overrides.scalar = dstSocket.defaultValue;
  } else if (fieldType === 'uint') {
    overrides.uintValue =
      typeof dstSocket.defaultValue === 'number' ? Math.max(0, Math.floor(dstSocket.defaultValue)) : 0;
  } else if (
    fieldType === 'float2' &&
    Array.isArray(dstSocket.defaultValue) &&
    dstSocket.defaultValue.length === 2
  ) {
    overrides.vec2 = [dstSocket.defaultValue[0], dstSocket.defaultValue[1]];
  } else if (
    fieldType === 'float3' &&
    Array.isArray(dstSocket.defaultValue) &&
    dstSocket.defaultValue.length === 3
  ) {
    overrides.vec3 = [
      dstSocket.defaultValue[0],
      dstSocket.defaultValue[1],
      dstSocket.defaultValue[2],
    ];
  } else if (
    fieldType === 'color3' &&
    Array.isArray(dstSocket.defaultValue) &&
    dstSocket.defaultValue.length === 3
  ) {
    overrides.color3 = [
      dstSocket.defaultValue[0],
      dstSocket.defaultValue[1],
      dstSocket.defaultValue[2],
    ];
  } else if (
    fieldType === 'float4' &&
    Array.isArray(dstSocket.defaultValue) &&
    dstSocket.defaultValue.length === 4
  ) {
    overrides.vec4 = [
      dstSocket.defaultValue[0],
      dstSocket.defaultValue[1],
      dstSocket.defaultValue[2],
      dstSocket.defaultValue[3],
    ];
  }

  return createDefaultConstantField(id, name, fieldType, overrides);
}

function promoteConnectionFromMaterialConstant(
  state: MaterialEditorState,
  conn: Connection,
  replaceOldEdgeId?: string,
): MaterialEditorState | null {
  if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) return null;
  const srcNode = state.nodes.find((n) => n.id === conn.source);
  const dstNode = state.nodes.find((n) => n.id === conn.target);
  if (
    !srcNode ||
    !dstNode ||
    srcNode.data.kind !== 'material_constant' ||
    conn.sourceHandle !== MATERIAL_CONSTANT_ADD_HANDLE
  ) {
    return null;
  }

  const dstSocket = getNodeInputs(dstNode.data).find((s) => s.id === conn.targetHandle);
  if (!dstSocket) return null;

  const existingFields = srcNode.data.params.constantFields ?? [];
  const newField = inferConstantFieldForTarget(existingFields, dstNode, dstSocket);

  const nextNodes = state.nodes.map((node) =>
    node.id === srcNode.id
      ? {
          ...node,
          data: {
            ...node.data,
            params: cloneParams({
              ...node.data.params,
              constantFields: [...existingFields, newField],
            }),
          },
        }
      : node,
  );

  const baseEdges = state.edges.filter(
    (e) =>
      (replaceOldEdgeId ? e.id !== replaceOldEdgeId : true) &&
      !(e.target === dstNode.id && e.targetHandle === dstSocket.id),
  );

  const edgeId = `e_${srcNode.id}_${newField.id}_${dstNode.id}_${dstSocket.id}`;
  const nextEdge = buildFlowEdge(
    edgeId,
    srcNode.id,
    newField.id,
    dstNode.id,
    dstSocket.id,
    nextNodes,
  );
  const nextEdges = [...baseEdges.filter((e) => e.id !== edgeId), nextEdge];
  return {
    ...state,
    nodes: nextNodes,
    edges: nextEdges,
    compileResult: recompile(state.materialName, nextNodes, nextEdges),
    past: pushPast(state.past, takeSnapshot(state)),
    future: [],
    dragSnapshot: null,
  };
}

function isProtectedNode(node: MaterialFlowNodeType, allNodes: readonly MaterialFlowNodeType[]): boolean {
  if (node.data.kind === 'pbr_output') return true;
  if (node.data.kind === 'material_constant') {
    const constantCount = allNodes.filter((n) => n.data.kind === 'material_constant').length;
    return constantCount <= 1;
  }
  return false;
}

function recompile(
  materialName: string,
  nodes: MaterialFlowNodeType[],
  edges: Edge[],
): CompileResult {
  return compileMaterialGraph(flowToMaterialGraph(materialName, nodes, edges));
}

export function findNonOverlappingPosition(
  preferred: { x: number; y: number },
  existingNodes: readonly MaterialFlowNodeType[],
): { x: number; y: number } {
  let candidate = { x: Math.round(preferred.x), y: Math.round(preferred.y) };
  for (let step = 0; step < 16; step += 1) {
    const occupied = existingNodes.some(
      (n) =>
        Math.abs(n.position.x - candidate.x) < 30 &&
        Math.abs(n.position.y - candidate.y) < 30,
    );
    if (!occupied) return candidate;
    candidate = { x: candidate.x + 36, y: candidate.y + 36 };
  }
  return candidate;
}

export function materialEditorReducer(
  state: MaterialEditorState,
  action: MaterialEditorAction,
): MaterialEditorState {
  switch (action.type) {
    case 'SET_MATERIAL_NAME': {
      if (action.name === state.materialName) return state;
      return {
        ...state,
        materialName: action.name,
        compileResult: recompile(action.name, state.nodes, state.edges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'NODES_CHANGE': {
      // Protect master PBR output node and sole Material Constant node from keyboard deletion.
      const filteredChanges = action.changes.filter((c) => {
        if (c.type !== 'remove') return true;
        const target = state.nodes.find((n) => n.id === c.id);
        return target ? !isProtectedNode(target, state.nodes) : true;
      });
      if (filteredChanges.length === 0) return state;

      const hasDragStart = filteredChanges.some(
        (c) => c.type === 'position' && c.dragging === true,
      );
      const hasDragEnd = filteredChanges.some(
        (c) => c.type === 'position' && c.dragging === false,
      );
      const hasRemoval = filteredChanges.some((c) => c.type === 'remove');

      let dragSnapshot = state.dragSnapshot;
      if (hasDragStart && dragSnapshot === null) {
        dragSnapshot = takeSnapshot(state);
      }

      // WHY: Always route ReactFlow node updates (including `dimensions`, `position`, `select`)
      // through `applyNodeChanges` so `@xyflow/react` v12 preserves `node.measured`.
      // Rebuilding nodes without `measured` triggers a 1-frame `visibility: hidden` flash on every drag tick (P-008).
      const nextNodes = applyNodeChanges(filteredChanges, state.nodes);

      let past = state.past;
      let future = state.future;

      if (hasRemoval) {
        past = pushPast(past, takeSnapshot(state));
        future = [];
        dragSnapshot = null;
      } else if (hasDragEnd && dragSnapshot !== null) {
        if (positionsDiffer(dragSnapshot.nodes, nextNodes)) {
          past = pushPast(past, dragSnapshot);
          future = [];
        }
        dragSnapshot = null;
      }

      if (!hasRemoval) {
        return {
          ...state,
          nodes: nextNodes,
          past,
          future,
          dragSnapshot,
        };
      }

      const survivingIds = new Set(nextNodes.map((n) => n.id));
      const nextEdges = state.edges.filter(
        (e) => survivingIds.has(e.source) && survivingIds.has(e.target),
      );
      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
        past,
        future,
        dragSnapshot,
      };
    }

    case 'EDGES_CHANGE': {
      // WHY: Preserves edge `selected` state via `applyEdgeChanges` so users can select and Delete/Backspace edges.
      const nextEdges = applyEdgeChanges(action.changes, state.edges);
      const hasSemanticChange = action.changes.some(
        (c) => c.type === 'remove' || c.type === 'add' || c.type === 'replace',
      );
      if (!hasSemanticChange) {
        return {
          ...state,
          edges: nextEdges,
        };
      }
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'SELECT_ONLY_EDGE': {
      const targetExists = state.edges.some((e) => e.id === action.edgeId);
      if (!targetExists) return state;

      let nodesChanged = false;
      const nextNodes = state.nodes.map((node) => {
        if (!node.selected) return node;
        nodesChanged = true;
        return { ...node, selected: false };
      });

      let edgesChanged = false;
      const nextEdges = state.edges.map((edge) => {
        const shouldSelect = edge.id === action.edgeId;
        if (Boolean(edge.selected) === shouldSelect) return edge;
        edgesChanged = true;
        return { ...edge, selected: shouldSelect };
      });

      if (!nodesChanged && !edgesChanged) return state;
      return {
        ...state,
        nodes: nodesChanged ? nextNodes : state.nodes,
        edges: edgesChanged ? nextEdges : state.edges,
      };
    }

    case 'UPDATE_PARAMS': {
      let changed = false;
      const nextNodes = state.nodes.map((node) => {
        if (node.id !== action.nodeId) return node;
        changed = true;
        // Preserve all ReactFlow internal fields (`measured`, `selected`, `position`, etc.).
        return {
          ...node,
          data: {
            ...node.data,
            params: cloneParams({ ...node.data.params, ...action.patch }),
          },
        };
      });
      if (!changed) return state;

      // Refresh outgoing edge colors when custom HLSL output socket type changes.
      const nextEdges =
        action.patch.customOutputType !== undefined
          ? state.edges.map((edge) =>
              edge.source === action.nodeId
                ? {
                    ...edge,
                    style: {
                      ...(edge.style ?? {}),
                      stroke: getEdgeStroke(edge.source, edge.sourceHandle, nextNodes),
                      strokeWidth: 2,
                    },
                  }
                : edge,
            )
          : state.edges;

      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'ADD_CONSTANT_FIELD': {
      const targetNode = state.nodes.find((n) => n.id === action.nodeId);
      if (!targetNode || targetNode.data.kind !== 'material_constant') return state;
      const existingFields = targetNode.data.params.constantFields ?? [];
      const fieldType = action.fieldType ?? 'float';
      const baseName = fieldType === 'uint' ? 'texture' : fieldType === 'color3' ? 'color' : 'param';
      const { id, name } = makeUniqueFieldIdentity(existingFields, baseName);
      const newField = createDefaultConstantField(id, name, fieldType);

      const nextNodes = state.nodes.map((node) =>
        node.id === action.nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                params: cloneParams({
                  ...node.data.params,
                  constantFields: [...existingFields, newField],
                }),
              },
            }
          : node,
      );

      return {
        ...state,
        nodes: nextNodes,
        compileResult: recompile(state.materialName, nextNodes, state.edges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'UPDATE_CONSTANT_FIELD': {
      const targetNode = state.nodes.find((n) => n.id === action.nodeId);
      if (!targetNode || targetNode.data.kind !== 'material_constant') return state;
      const existingFields = targetNode.data.params.constantFields ?? [];
      const idx = existingFields.findIndex((f) => f.id === action.fieldId);
      if (idx === -1) return state;

      const prevField = existingFields[idx];
      const nextType = action.patch.type ?? prevField.type;
      const defaultsForType =
        action.patch.type && action.patch.type !== prevField.type
          ? createDefaultConstantField(prevField.id, prevField.name, nextType)
          : null;

      const updatedField: MaterialConstantField = cloneConstantField({
        ...(defaultsForType ?? {}),
        ...prevField,
        ...action.patch,
        id: prevField.id,
        type: nextType,
      });

      const nextFields = existingFields.map((f, i) => (i === idx ? updatedField : f));
      const nextNodes = state.nodes.map((node) =>
        node.id === action.nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                params: cloneParams({
                  ...node.data.params,
                  constantFields: nextFields,
                }),
              },
            }
          : node,
      );

      let nextEdges = state.edges;
      if (action.patch.type && action.patch.type !== prevField.type) {
        const nextSocketType = constantFieldToSocketType(nextType);
        nextEdges = state.edges
          .filter((edge) => {
            if (edge.source !== action.nodeId || edge.sourceHandle !== action.fieldId) return true;
            const dstNode = nextNodes.find((n) => n.id === edge.target);
            const dstSocket = dstNode
              ? getNodeInputs(dstNode.data).find((s) => s.id === edge.targetHandle)
              : undefined;
            return dstSocket ? canConnectSocketTypes(nextSocketType, dstSocket.type) : false;
          })
          .map((edge) =>
            edge.source === action.nodeId && edge.sourceHandle === action.fieldId
              ? {
                  ...edge,
                  style: {
                    ...(edge.style ?? {}),
                    stroke: SOCKET_COLORS[nextSocketType],
                    strokeWidth: 2,
                  },
                }
              : edge,
          );
      }

      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'REMOVE_CONSTANT_FIELD': {
      const targetNode = state.nodes.find((n) => n.id === action.nodeId);
      if (!targetNode || targetNode.data.kind !== 'material_constant') return state;
      const existingFields = targetNode.data.params.constantFields ?? [];
      const nextFields = existingFields.filter((f) => f.id !== action.fieldId);
      if (nextFields.length === existingFields.length) return state;

      const nextNodes = state.nodes.map((node) =>
        node.id === action.nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                params: cloneParams({
                  ...node.data.params,
                  constantFields: nextFields,
                }),
              },
            }
          : node,
      );
      const nextEdges = state.edges.filter(
        (e) => !(e.source === action.nodeId && e.sourceHandle === action.fieldId),
      );

      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'REORDER_CONSTANT_FIELD': {
      const targetNode = state.nodes.find((n) => n.id === action.nodeId);
      if (!targetNode || targetNode.data.kind !== 'material_constant') return state;
      const existingFields = targetNode.data.params.constantFields ?? [];
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= existingFields.length ||
        toIndex >= existingFields.length
      ) {
        return state;
      }

      const nextFields = existingFields.slice();
      const [moved] = nextFields.splice(fromIndex, 1);
      nextFields.splice(toIndex, 0, moved);

      const nextNodes = state.nodes.map((node) =>
        node.id === action.nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                params: cloneParams({
                  ...node.data.params,
                  constantFields: nextFields,
                }),
              },
            }
          : node,
      );

      return {
        ...state,
        nodes: nextNodes,
        compileResult: recompile(state.materialName, nextNodes, state.edges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'ADD_NODE': {
      const seq = state.nextNodeSeq;
      let id = `n_${action.kind}_${seq}`;
      const existingIds = new Set(state.nodes.map((n) => n.id));
      let nextSeq = seq + 1;
      while (existingIds.has(id)) {
        id = `n_${action.kind}_${nextSeq}`;
        nextSeq += 1;
      }

      const offset = ((seq - 1) % 8) * 28;
      const basePos = action.position ?? { x: 180 + offset, y: 120 + offset };
      const position = action.avoidOverlap
        ? findNonOverlappingPosition(basePos, state.nodes)
        : { x: Math.round(basePos.x), y: Math.round(basePos.y) };

      const created = createMaterialNode(action.kind, id, position);
      const flowNode: MaterialFlowNodeType = {
        id: created.id,
        type: 'materialNode',
        position: created.position,
        selected: true,
        data: {
          kind: created.kind,
          params: created.params,
        },
      };
      // Deselect existing nodes so the newly spawned node is immediately visible/highlighted.
      const prevNodes = state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
      const nextNodes = [...prevNodes, flowNode];
      return {
        ...state,
        nodes: nextNodes,
        nextNodeSeq: nextSeq,
        compileResult: recompile(state.materialName, nextNodes, state.edges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'DELETE_NODE': {
      const target = state.nodes.find((n) => n.id === action.nodeId);
      if (!target || isProtectedNode(target, state.nodes)) return state;
      const nextNodes = state.nodes.filter((n) => n.id !== action.nodeId);
      const nextEdges = state.edges.filter(
        (e) => e.source !== action.nodeId && e.target !== action.nodeId,
      );
      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'CONNECT': {
      const conn = action.connection;
      if (!isValidMaterialConnection(conn, state.nodes)) return state;
      if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) {
        return state;
      }

      const promoted = promoteConnectionFromMaterialConstant(state, conn);
      if (promoted) return promoted;

      const id = `e_${conn.source}_${conn.sourceHandle}_${conn.target}_${conn.targetHandle}`;
      const nextEdge = buildFlowEdge(
        id,
        conn.source,
        conn.sourceHandle,
        conn.target,
        conn.targetHandle,
        state.nodes,
      );

      // Single incoming wire per target socket: replace any existing connection on that input handle.
      const nextEdges = [
        ...state.edges.filter(
          (e) =>
            e.id !== id &&
            !(e.target === nextEdge.target && e.targetHandle === nextEdge.targetHandle),
        ),
        nextEdge,
      ];

      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'RECONNECT': {
      const conn = action.newConnection;
      if (!isValidMaterialConnection(conn, state.nodes)) return state;
      if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) {
        return state;
      }

      const promoted = promoteConnectionFromMaterialConstant(state, conn, action.oldEdge.id);
      if (promoted) return promoted;

      const id = `e_${conn.source}_${conn.sourceHandle}_${conn.target}_${conn.targetHandle}`;
      const nextEdge = buildFlowEdge(
        id,
        conn.source,
        conn.sourceHandle,
        conn.target,
        conn.targetHandle,
        state.nodes,
      );

      const nextEdges = [
        ...state.edges.filter(
          (e) =>
            e.id !== action.oldEdge.id &&
            e.id !== id &&
            !(e.target === nextEdge.target && e.targetHandle === nextEdge.targetHandle),
        ),
        nextEdge,
      ];

      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'REMOVE_EDGE': {
      const nextEdges = state.edges.filter((e) => e.id !== action.edgeId);
      if (nextEdges.length === state.edges.length) return state;
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'DISCONNECT_INPUT': {
      const nextEdges = state.edges.filter(
        (e) => !(e.target === action.nodeId && e.targetHandle === action.handleId),
      );
      if (nextEdges.length === state.edges.length) return state;
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'REMOVE_SELECTED_EDGES': {
      const nextEdges = state.edges.filter((e) => !e.selected);
      if (nextEdges.length === state.edges.length) return state;
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'LOAD_GRAPH': {
      const loaded = createMaterialEditorStateFromGraph(action.graph);
      if (action.recordHistory === false) {
        return loaded;
      }
      return {
        ...loaded,
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'RESET_DEFAULT': {
      const fresh = createInitialMaterialEditorState();
      return {
        ...fresh,
        past: pushPast(state.past, takeSnapshot(state)),
        future: [],
        dragSnapshot: null,
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const currentSnap = takeSnapshot(state);
      const { nodes, edges } = restoreSnapshotPreservingMeasured(state.nodes, previous);
      return {
        materialName: previous.materialName,
        nodes,
        edges,
        compileResult: recompile(previous.materialName, nodes, edges),
        nextNodeSeq: previous.nextNodeSeq,
        past: nextPast,
        future: [currentSnap, ...state.future].slice(0, MAX_HISTORY_ENTRIES),
        dragSnapshot: null,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const currentSnap = takeSnapshot(state);
      const { nodes, edges } = restoreSnapshotPreservingMeasured(state.nodes, next);
      return {
        materialName: next.materialName,
        nodes,
        edges,
        compileResult: recompile(next.materialName, nodes, edges),
        nextNodeSeq: next.nextNodeSeq,
        past: pushPast(state.past, currentSnap),
        future: nextFuture,
        dragSnapshot: null,
      };
    }
  }
}
