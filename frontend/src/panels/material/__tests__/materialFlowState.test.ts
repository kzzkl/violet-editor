import { describe, expect, it } from 'vitest';
import {
  createInitialMaterialEditorState,
  materialEditorReducer,
} from '@/panels/material/materialFlowState';

describe('materialFlowState reducer', () => {
  it('preserves ReactFlow v12 measured dimensions across node drag and param updates (prevents canvas flicker)', () => {
    let state = createInitialMaterialEditorState();

    // Simulate ReactFlow v12 measuring a node's DOM dimensions.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'dimensions',
          id: 'n_roughness',
          dimensions: { width: 210, height: 112 },
          resizing: false,
        },
      ],
    });

    const measuredBeforeDrag = state.nodes.find((n) => n.id === 'n_roughness')?.measured;
    expect(measuredBeforeDrag).toEqual({ width: 210, height: 112 });

    const compileBeforeDrag = state.compileResult;

    // Simulate dragging the node: measured must stay intact and compileResult should not churn.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'position',
          id: 'n_roughness',
          position: { x: 420, y: 260 },
          dragging: true,
        },
      ],
    });

    const nodeAfterDrag = state.nodes.find((n) => n.id === 'n_roughness');
    expect(nodeAfterDrag?.position).toEqual({ x: 420, y: 260 });
    expect(nodeAfterDrag?.measured).toEqual({ width: 210, height: 112 });
    expect(state.compileResult).toBe(compileBeforeDrag);

    // Simulate scrubbing a numeric parameter slider: measured must still stay intact.
    state = materialEditorReducer(state, {
      type: 'UPDATE_PARAMS',
      nodeId: 'n_roughness',
      patch: { scalar: 0.72 },
    });

    const nodeAfterParam = state.nodes.find((n) => n.id === 'n_roughness');
    expect(nodeAfterParam?.data.params.scalar).toBe(0.72);
    expect(nodeAfterParam?.measured).toEqual({ width: 210, height: 112 });
    expect(state.compileResult.cppHeader).toContain('0.72f');
  });

  it('supports selecting, deleting, reconnecting, and disconnecting edges', () => {
    let state = createInitialMaterialEditorState();
    const initialEdgeCount = state.edges.length;
    const roughnessEdge = state.edges.find((e) => e.id === 'e_roughness_out');
    expect(roughnessEdge).toBeDefined();

    // 1. Select edge via EDGES_CHANGE (must persist `selected: true`).
    const compileBeforeSelect = state.compileResult;
    state = materialEditorReducer(state, {
      type: 'EDGES_CHANGE',
      changes: [{ type: 'select', id: 'e_roughness_out', selected: true }],
    });
    expect(state.edges.find((e) => e.id === 'e_roughness_out')?.selected).toBe(true);
    expect(state.compileResult).toBe(compileBeforeSelect);

    // 2. Delete selected edge via EDGES_CHANGE remove (keyboard Delete/Backspace).
    state = materialEditorReducer(state, {
      type: 'EDGES_CHANGE',
      changes: [{ type: 'remove', id: 'e_roughness_out' }],
    });
    expect(state.edges).toHaveLength(initialEdgeCount - 1);
    expect(state.compileResult.prunedNodeIds).toContain('n_roughness');

    // 3. Re-connect edge and then disconnect via DISCONNECT_INPUT (right-click input handle).
    state = materialEditorReducer(state, {
      type: 'CONNECT',
      connection: {
        source: 'n_roughness',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'roughness',
      },
    });
    expect(state.compileResult.prunedNodeIds).not.toContain('n_roughness');

    state = materialEditorReducer(state, {
      type: 'DISCONNECT_INPUT',
      nodeId: 'n_output',
      handleId: 'roughness',
    });
    expect(state.edges.some((e) => e.target === 'n_output' && e.targetHandle === 'roughness')).toBe(
      false,
    );

    // 4. Reconnect an existing edge onto another valid input socket.
    const metallicEdge = state.edges.find((e) => e.id === 'e_metallic_out')!;
    state = materialEditorReducer(state, {
      type: 'RECONNECT',
      oldEdge: metallicEdge,
      newConnection: {
        source: 'n_metallic',
        sourceHandle: 'out',
        target: 'n_output',
        targetHandle: 'roughness',
      },
    });
    expect(state.edges.some((e) => e.id === 'e_metallic_out')).toBe(false);
    expect(
      state.edges.some(
        (e) =>
          e.source === 'n_metallic' &&
          e.target === 'n_output' &&
          e.targetHandle === 'roughness',
      ),
    ).toBe(true);

    // 5. Disconnect via REMOVE_EDGE (drag-off / double-click / right-click on edge).
    const reconnected = state.edges.find(
      (e) => e.source === 'n_metallic' && e.targetHandle === 'roughness',
    )!;
    state = materialEditorReducer(state, { type: 'REMOVE_EDGE', edgeId: reconnected.id });
    expect(state.edges.some((e) => e.id === reconnected.id)).toBe(false);
  });

  it('prevents deleting the master PBR Surface Output node', () => {
    let state = createInitialMaterialEditorState();
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [{ type: 'remove', id: 'n_output' }],
    });
    expect(state.nodes.some((n) => n.id === 'n_output')).toBe(true);

    state = materialEditorReducer(state, { type: 'DELETE_NODE', nodeId: 'n_output' });
    expect(state.nodes.some((n) => n.id === 'n_output')).toBe(true);
  });
});
