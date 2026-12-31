import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import { compileMaterialGraph } from '@/material/compiler';
import { createDefaultMaterialGraph } from '@/material/defaultGraph';
import {
  SOCKET_COLORS,
  canConnectSocketTypes,
  createMaterialNode,
  getNodeDefinition,
} from '@/material/nodeRegistry';
import type {
  CompileResult,
  MaterialEdge,
  MaterialGraph,
  MaterialNode,
  MaterialNodeKind,
  MaterialNodeParams,
} from '@/material/types';

export interface MaterialFlowNodeData extends Record<string, unknown> {
  kind: MaterialNodeKind;
  params: MaterialNodeParams;
}

export type MaterialFlowNodeType = Node<MaterialFlowNodeData, 'materialNode'>;

export interface MaterialEditorState {
  materialName: string;
  nodes: MaterialFlowNodeType[];
  edges: Edge[];
  compileResult: CompileResult;
  nextNodeSeq: number;
}

export type MaterialEditorAction =
  | { type: 'SET_MATERIAL_NAME'; name: string }
  | { type: 'NODES_CHANGE'; changes: NodeChange<MaterialFlowNodeType>[] }
  | { type: 'EDGES_CHANGE'; changes: EdgeChange[] }
  | { type: 'UPDATE_PARAMS'; nodeId: string; patch: Partial<MaterialNodeParams> }
  | { type: 'ADD_NODE'; kind: MaterialNodeKind }
  | { type: 'DELETE_NODE'; nodeId: string }
  | { type: 'CONNECT'; connection: Connection }
  | { type: 'RECONNECT'; oldEdge: Edge; newConnection: Connection }
  | { type: 'REMOVE_EDGE'; edgeId: string }
  | { type: 'DISCONNECT_INPUT'; nodeId: string; handleId: string }
  | { type: 'REMOVE_SELECTED_EDGES' }
  | { type: 'RESET_DEFAULT' };

function getEdgeStroke(
  sourceId: string,
  sourceHandle: string | null | undefined,
  nodes: MaterialFlowNodeType[],
): string {
  const srcNode = nodes.find((n) => n.id === sourceId);
  if (!srcNode || !sourceHandle) return '#8b5cf6';
  const srcSocket = getNodeDefinition(srcNode.data.kind).outputs.find(
    (s) => s.id === sourceHandle,
  );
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
    interactionWidth: 20,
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
    position: n.position,
    params: n.data.params,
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

export function createMaterialEditorStateFromGraph(graph: MaterialGraph): MaterialEditorState {
  const nodes: MaterialFlowNodeType[] = graph.nodes.map((node) => ({
    id: node.id,
    type: 'materialNode',
    position: { ...node.position },
    data: {
      kind: node.kind,
      params: { ...node.params },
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
    nextNodeSeq: 1,
  };
}

export function createInitialMaterialEditorState(): MaterialEditorState {
  return createMaterialEditorStateFromGraph(createDefaultMaterialGraph());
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

  const srcSocket = getNodeDefinition(srcNode.data.kind).outputs.find(
    (s) => s.id === conn.sourceHandle,
  );
  const dstSocket = getNodeDefinition(dstNode.data.kind).inputs.find(
    (s) => s.id === conn.targetHandle,
  );
  if (!srcSocket || !dstSocket) return false;

  return canConnectSocketTypes(srcSocket.type, dstSocket.type);
}

function recompile(
  materialName: string,
  nodes: MaterialFlowNodeType[],
  edges: Edge[],
): CompileResult {
  return compileMaterialGraph(flowToMaterialGraph(materialName, nodes, edges));
}

export function materialEditorReducer(
  state: MaterialEditorState,
  action: MaterialEditorAction,
): MaterialEditorState {
  switch (action.type) {
    case 'SET_MATERIAL_NAME': {
      return {
        ...state,
        materialName: action.name,
        compileResult: recompile(action.name, state.nodes, state.edges),
      };
    }

    case 'NODES_CHANGE': {
      // Protect master PBR output node from keyboard deletion.
      const filteredChanges = action.changes.filter((c) => {
        if (c.type !== 'remove') return true;
        const target = state.nodes.find((n) => n.id === c.id);
        return target?.data.kind !== 'pbr_output';
      });
      if (filteredChanges.length === 0) return state;

      // WHY: Always route ReactFlow node updates (including `dimensions`, `position`, `select`)
      // through `applyNodeChanges` so `@xyflow/react` v12 preserves `node.measured`.
      // Rebuilding nodes without `measured` triggers a 1-frame `visibility: hidden` flash on every drag tick (P-008).
      const nextNodes = applyNodeChanges(filteredChanges, state.nodes);
      const hasRemoval = filteredChanges.some((c) => c.type === 'remove');

      if (!hasRemoval) {
        return {
          ...state,
          nodes: nextNodes,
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
            params: { ...node.data.params, ...action.patch },
          },
        };
      });
      if (!changed) return state;
      return {
        ...state,
        nodes: nextNodes,
        compileResult: recompile(state.materialName, nextNodes, state.edges),
      };
    }

    case 'ADD_NODE': {
      const seq = state.nextNodeSeq;
      const id = `n_${action.kind}_${seq}`;
      const offset = ((seq - 1) % 8) * 28;
      const created = createMaterialNode(action.kind, id, {
        x: 180 + offset,
        y: 120 + offset,
      });
      const flowNode: MaterialFlowNodeType = {
        id: created.id,
        type: 'materialNode',
        position: created.position,
        data: {
          kind: created.kind,
          params: created.params,
        },
      };
      const nextNodes = [...state.nodes, flowNode];
      return {
        ...state,
        nodes: nextNodes,
        nextNodeSeq: seq + 1,
        compileResult: recompile(state.materialName, nextNodes, state.edges),
      };
    }

    case 'DELETE_NODE': {
      const target = state.nodes.find((n) => n.id === action.nodeId);
      if (!target || target.data.kind === 'pbr_output') return state;
      const nextNodes = state.nodes.filter((n) => n.id !== action.nodeId);
      const nextEdges = state.edges.filter(
        (e) => e.source !== action.nodeId && e.target !== action.nodeId,
      );
      return {
        ...state,
        nodes: nextNodes,
        edges: nextEdges,
        compileResult: recompile(state.materialName, nextNodes, nextEdges),
      };
    }

    case 'CONNECT': {
      const conn = action.connection;
      if (!isValidMaterialConnection(conn, state.nodes)) return state;
      if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) {
        return state;
      }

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
      };
    }

    case 'RECONNECT': {
      const conn = action.newConnection;
      if (!isValidMaterialConnection(conn, state.nodes)) return state;
      if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) {
        return state;
      }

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
      };
    }

    case 'REMOVE_EDGE': {
      const nextEdges = state.edges.filter((e) => e.id !== action.edgeId);
      if (nextEdges.length === state.edges.length) return state;
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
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
      };
    }

    case 'REMOVE_SELECTED_EDGES': {
      const nextEdges = state.edges.filter((e) => !e.selected);
      if (nextEdges.length === state.edges.length) return state;
      return {
        ...state,
        edges: nextEdges,
        compileResult: recompile(state.materialName, state.nodes, nextEdges),
      };
    }

    case 'RESET_DEFAULT': {
      return createInitialMaterialEditorState();
    }
  }
}
