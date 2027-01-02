import { describe, expect, it } from 'vitest';
import { MATERIAL_CONSTANT_ADD_HANDLE } from '@/material/nodeRegistry';
import { getMaterialPreset } from '@/material/presets';
import {
  createInitialMaterialEditorState,
  isValidMaterialConnection,
  materialEditorReducer,
} from '@/panels/material/materialFlowState';
import { filterNodeDefinitions, fuzzyScore } from '@/panels/material/nodeSearch';

describe('materialFlowState reducer', () => {
  it('preserves ReactFlow v12 measured dimensions across node drag and param updates (prevents canvas flicker)', () => {
    let state = createInitialMaterialEditorState();

    // Simulate ReactFlow v12 measuring a node's DOM dimensions.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'dimensions',
          id: 'n_constants',
          dimensions: { width: 264, height: 420 },
          resizing: false,
        },
      ],
    });

    const measuredBeforeDrag = state.nodes.find((n) => n.id === 'n_constants')?.measured;
    expect(measuredBeforeDrag).toEqual({ width: 264, height: 420 });

    const compileBeforeDrag = state.compileResult;

    // Simulate dragging the node: measured must stay intact and compileResult should not churn.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'position',
          id: 'n_constants',
          position: { x: 120, y: 160 },
          dragging: true,
        },
      ],
    });

    const nodeAfterDrag = state.nodes.find((n) => n.id === 'n_constants');
    expect(nodeAfterDrag?.position).toEqual({ x: 120, y: 160 });
    expect(nodeAfterDrag?.measured).toEqual({ width: 264, height: 420 });
    expect(state.compileResult).toBe(compileBeforeDrag);

    // Simulate scrubbing a numeric constant field slider: measured must still stay intact.
    state = materialEditorReducer(state, {
      type: 'UPDATE_CONSTANT_FIELD',
      nodeId: 'n_constants',
      fieldId: 'f_roughness',
      patch: { scalar: 0.72 },
    });

    const nodeAfterParam = state.nodes.find((n) => n.id === 'n_constants');
    const roughField = nodeAfterParam?.data.params.constantFields?.find(
      (f) => f.id === 'f_roughness',
    );
    expect(roughField?.scalar).toBe(0.72);
    expect(nodeAfterParam?.measured).toEqual({ width: 264, height: 420 });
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
    expect(state.compileResult.constantLayout.some((f) => f.name === 'roughness')).toBe(false);

    // 3. Re-connect edge and then disconnect via DISCONNECT_INPUT (right-click input handle).
    state = materialEditorReducer(state, {
      type: 'CONNECT',
      connection: {
        source: 'n_constants',
        sourceHandle: 'f_roughness',
        target: 'n_output',
        targetHandle: 'roughness',
      },
    });
    expect(state.compileResult.constantLayout.some((f) => f.name === 'roughness')).toBe(true);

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
        source: 'n_constants',
        sourceHandle: 'f_metallic',
        target: 'n_output',
        targetHandle: 'roughness',
      },
    });
    expect(state.edges.some((e) => e.id === 'e_metallic_out')).toBe(false);
    expect(
      state.edges.some(
        (e) =>
          e.source === 'n_constants' &&
          e.sourceHandle === 'f_metallic' &&
          e.target === 'n_output' &&
          e.targetHandle === 'roughness',
      ),
    ).toBe(true);

    // 5. Disconnect via REMOVE_EDGE (drag-off / double-click / right-click on edge).
    const reconnected = state.edges.find(
      (e) => e.source === 'n_constants' && e.targetHandle === 'roughness',
    )!;
    state = materialEditorReducer(state, { type: 'REMOVE_EDGE', edgeId: reconnected.id });
    expect(state.edges.some((e) => e.id === reconnected.id)).toBe(false);
  });

  it('promotes wires connected to Material Constant "+" socket into typed constant fields, with rename/reorder/type-change/undo', () => {
    let state = createInitialMaterialEditorState();
    const initialFieldCount =
      state.nodes.find((n) => n.id === 'n_constants')!.data.params.constantFields!.length;

    // "+" socket accepts both numeric and texture2d targets.
    expect(
      isValidMaterialConnection(
        {
          source: 'n_constants',
          sourceHandle: MATERIAL_CONSTANT_ADD_HANDLE,
          target: 'n_output',
          targetHandle: 'opacity',
        },
        state.nodes,
      ),
    ).toBe(true);

    // Connect PBR Output.opacity -> Material Constant "+" -> creates float `opacity` field & wires it.
    state = materialEditorReducer(state, {
      type: 'CONNECT',
      connection: {
        source: 'n_constants',
        sourceHandle: MATERIAL_CONSTANT_ADD_HANDLE,
        target: 'n_output',
        targetHandle: 'opacity',
      },
    });

    const fieldsAfterOpacity = state.nodes.find((n) => n.id === 'n_constants')!.data.params
      .constantFields!;
    expect(fieldsAfterOpacity).toHaveLength(initialFieldCount + 1);
    const opacityField = fieldsAfterOpacity[fieldsAfterOpacity.length - 1];
    expect(opacityField.name).toBe('opacity');
    expect(opacityField.type).toBe('float');
    expect(opacityField.scalar).toBe(1.0);
    expect(state.compileResult.fullHlsli).toContain('float opacity;');
    expect(state.compileResult.surfaceOnly).toContain('surface.opacity = opacity;');

    // Rename the variable inline -> updates HLSL & C++ identifiers immediately.
    state = materialEditorReducer(state, {
      type: 'UPDATE_CONSTANT_FIELD',
      nodeId: 'n_constants',
      fieldId: opacityField.id,
      patch: { name: 'alpha_mask_value' },
    });
    expect(state.compileResult.fullHlsli).toContain('float alpha_mask_value;');
    expect(state.compileResult.cppHeader).toContain('void set_alpha_mask_value(float value)');

    // Reorder fields (move `albedo_texture` before `albedo`) -> updates HLSL struct byte offsets.
    const orderBefore = state.compileResult.constantLayout.map((f) => f.name);
    expect(orderBefore[0]).toBe('albedo');
    expect(orderBefore[1]).toBe('albedo_texture');
    state = materialEditorReducer(state, {
      type: 'REORDER_CONSTANT_FIELD',
      nodeId: 'n_constants',
      fromIndex: 1,
      toIndex: 0,
    });
    const orderAfter = state.compileResult.constantLayout.map((f) => f.name);
    expect(orderAfter[0]).toBe('albedo_texture');
    expect(orderAfter[1]).toBe('albedo');

    // Changing a numeric field's type to `uint` drops now-incompatible float outgoing edges.
    state = materialEditorReducer(state, {
      type: 'UPDATE_CONSTANT_FIELD',
      nodeId: 'n_constants',
      fieldId: opacityField.id,
      patch: { type: 'uint' },
    });
    expect(
      state.edges.some((e) => e.source === 'n_constants' && e.sourceHandle === opacityField.id),
    ).toBe(false);

    // Undo reverts type change, reorder, rename, and drag-to-add cleanly.
    state = materialEditorReducer(state, { type: 'UNDO' });
    state = materialEditorReducer(state, { type: 'UNDO' });
    state = materialEditorReducer(state, { type: 'UNDO' });
    state = materialEditorReducer(state, { type: 'UNDO' });
    expect(
      state.nodes.find((n) => n.id === 'n_constants')!.data.params.constantFields,
    ).toHaveLength(initialFieldCount);
    expect(state.edges.some((e) => e.target === 'n_output' && e.targetHandle === 'opacity')).toBe(
      false,
    );
  });

  it('connects Sample Texture2D.tex directly to a newly created uint field when dropped on Material Constant "+"', () => {
    let state = createInitialMaterialEditorState();
    state = materialEditorReducer(state, {
      type: 'ADD_NODE',
      kind: 'sample_texture2d',
      position: { x: 640, y: 600 },
    });
    const sampleNode = state.nodes[state.nodes.length - 1];
    const fieldCountBefore =
      state.nodes.find((n) => n.id === 'n_constants')!.data.params.constantFields!.length;
    const nodeCountBefore = state.nodes.length;

    // Connect Sample Texture2D.tex (`texture2d`) to Material Constant "+" -> creates uint field and wires directly!
    state = materialEditorReducer(state, {
      type: 'CONNECT',
      connection: {
        source: 'n_constants',
        sourceHandle: MATERIAL_CONSTANT_ADD_HANDLE,
        target: sampleNode.id,
        targetHandle: 'tex',
      },
    });

    const fieldsAfter = state.nodes.find((n) => n.id === 'n_constants')!.data.params.constantFields!;
    expect(fieldsAfter).toHaveLength(fieldCountBefore + 1);
    const createdField = fieldsAfter[fieldsAfter.length - 1];
    expect(createdField.type).toBe('uint');

    // No extra bridge node is needed; Material Constant uint connects directly to Sample Texture2D.tex.
    expect(state.nodes).toHaveLength(nodeCountBefore);
    expect(
      state.edges.some(
        (e) =>
          e.source === 'n_constants' &&
          e.sourceHandle === createdField.id &&
          e.target === sampleNode.id &&
          e.targetHandle === 'tex',
      ),
    ).toBe(true);
    expect(state.compileResult.ok).toBe(true);
  });

  it('prevents deleting the master PBR Surface Output node and sole Material Constant node', () => {
    let state = createInitialMaterialEditorState();
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        { type: 'remove', id: 'n_output' },
        { type: 'remove', id: 'n_constants' },
      ],
    });
    expect(state.nodes.some((n) => n.id === 'n_output')).toBe(true);
    expect(state.nodes.some((n) => n.id === 'n_constants')).toBe(true);

    state = materialEditorReducer(state, { type: 'DELETE_NODE', nodeId: 'n_output' });
    state = materialEditorReducer(state, { type: 'DELETE_NODE', nodeId: 'n_constants' });
    expect(state.nodes.some((n) => n.id === 'n_output')).toBe(true);
    expect(state.nodes.some((n) => n.id === 'n_constants')).toBe(true);
  });

  it('supports Undo/Redo across edits while preserving ReactFlow v12 measured dimensions (P-008)', () => {
    let state = createInitialMaterialEditorState();

    // Measure Fresnel node dimensions.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'dimensions',
          id: 'n_fresnel',
          dimensions: { width: 214, height: 118 },
          resizing: false,
        },
      ],
    });
    expect(state.past).toHaveLength(0);

    // Edit parameter -> pushes 1 history entry.
    state = materialEditorReducer(state, {
      type: 'UPDATE_PARAMS',
      nodeId: 'n_fresnel',
      patch: { power: 6.5 },
    });
    expect(state.past).toHaveLength(1);
    expect(state.future).toHaveLength(0);

    // Undo restores previous power AND keeps `measured` intact.
    state = materialEditorReducer(state, { type: 'UNDO' });
    const undoneNode = state.nodes.find((n) => n.id === 'n_fresnel');
    expect(undoneNode?.data.params.power).toBe(4.0);
    expect(undoneNode?.measured).toEqual({ width: 214, height: 118 });
    expect(state.past).toHaveLength(0);
    expect(state.future).toHaveLength(1);

    // Redo re-applies 6.5 AND keeps `measured` intact.
    state = materialEditorReducer(state, { type: 'REDO' });
    const redoneNode = state.nodes.find((n) => n.id === 'n_fresnel');
    expect(redoneNode?.data.params.power).toBe(6.5);
    expect(redoneNode?.measured).toEqual({ width: 214, height: 118 });

    // Deleting a measured node and undoing resurrects it with its recorded `measured` intact.
    state = materialEditorReducer(state, { type: 'DELETE_NODE', nodeId: 'n_fresnel' });
    expect(state.nodes.some((n) => n.id === 'n_fresnel')).toBe(false);

    state = materialEditorReducer(state, { type: 'UNDO' });
    const resurrected = state.nodes.find((n) => n.id === 'n_fresnel');
    expect(resurrected).toBeDefined();
    expect(resurrected?.measured).toEqual({ width: 214, height: 118 });
    expect(state.edges.some((e) => e.id === 'e_emissive_f')).toBe(true);
  });

  it('coalesces continuous drag moves into a single undoable step and preserves measured dimensions', () => {
    let state = createInitialMaterialEditorState();
    const startPos = { ...state.nodes.find((n) => n.id === 'n_fresnel')!.position };

    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [
        {
          type: 'dimensions',
          id: 'n_fresnel',
          dimensions: { width: 210, height: 112 },
          resizing: false,
        },
      ],
    });

    // Simulate 3 continuous drag frames (`dragging: true`).
    for (const pos of [
      { x: 360, y: 540 },
      { x: 400, y: 560 },
      { x: 460, y: 610 },
    ]) {
      state = materialEditorReducer(state, {
        type: 'NODES_CHANGE',
        changes: [{ type: 'position', id: 'n_fresnel', position: pos, dragging: true }],
      });
    }
    // Mid-drag must not spam history.
    expect(state.past).toHaveLength(0);
    expect(state.dragSnapshot).not.toBeNull();

    // Drag release (`dragging: false`) commits exactly 1 undo step.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [{ type: 'position', id: 'n_fresnel', dragging: false }],
    });
    expect(state.past).toHaveLength(1);
    expect(state.dragSnapshot).toBeNull();
    expect(state.nodes.find((n) => n.id === 'n_fresnel')?.position).toEqual({ x: 460, y: 610 });

    // Undo jumps all the way back to pre-drag position in 1 step and preserves measured.
    state = materialEditorReducer(state, { type: 'UNDO' });
    const afterUndo = state.nodes.find((n) => n.id === 'n_fresnel');
    expect(afterUndo?.position).toEqual(startPos);
    expect(afterUndo?.measured).toEqual({ width: 210, height: 112 });

    // Redo returns to final drag position and preserves measured.
    state = materialEditorReducer(state, { type: 'REDO' });
    const afterRedo = state.nodes.find((n) => n.id === 'n_fresnel');
    expect(afterRedo?.position).toEqual({ x: 460, y: 610 });
    expect(afterRedo?.measured).toEqual({ width: 210, height: 112 });

    // A click with no movement (`dragging: true` -> `dragging: false` at same position) pushes no history.
    const pastLenBeforeNoop = state.past.length;
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [{ type: 'position', id: 'n_fresnel', position: { x: 460, y: 610 }, dragging: true }],
    });
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [{ type: 'position', id: 'n_fresnel', dragging: false }],
    });
    expect(state.past).toHaveLength(pastLenBeforeNoop);
  });

  it('supports adding nodes at custom positions, loading presets with undo, and fuzzy node search', () => {
    let state = createInitialMaterialEditorState();
    state = materialEditorReducer(state, {
      type: 'ADD_NODE',
      kind: 'custom_hlsl',
      position: { x: 222.4, y: 145.8 },
    });
    const added = state.nodes.find((n) => n.data.kind === 'custom_hlsl');
    expect(added).toBeDefined();
    expect(added?.position).toEqual({ x: 222, y: 146 });

    // Load preset and undo back to previous graph.
    const dissolve = getMaterialPreset('alpha_cutoff_dissolve').createGraph();
    state = materialEditorReducer(state, { type: 'LOAD_GRAPH', graph: dissolve });
    expect(state.materialName).toBe('alpha_cutoff_dissolve');
    expect(state.compileResult.ok).toBe(true);

    state = materialEditorReducer(state, { type: 'UNDO' });
    expect(state.materialName).toBe('custom_pbr_material');
    expect(state.nodes.some((n) => n.data.kind === 'custom_hlsl')).toBe(true);

    // Fuzzy search excludes pbr_output and ranks Custom HLSL / Fresnel accurately.
    const allSearchable = filterNodeDefinitions('');
    expect(allSearchable.some((d) => d.kind === 'pbr_output')).toBe(false);
    expect(filterNodeDefinitions('hlsl')[0]?.kind).toBe('custom_hlsl');
    expect(filterNodeDefinitions('frsn')[0]?.kind).toBe('util_fresnel');
    expect(fuzzyScore('xyz', 'Fresnel')).toBe(-1);
  });

  it('supports SELECT_ONLY_EDGE and avoids stacking when adding nodes at viewport center', () => {
    let state = createInitialMaterialEditorState();

    // SELECT_ONLY_EDGE clears node selection and selects only the requested wire without churning compileResult.
    state = materialEditorReducer(state, {
      type: 'NODES_CHANGE',
      changes: [{ type: 'select', id: 'n_fresnel', selected: true }],
    });
    const compileBeforeSelect = state.compileResult;
    state = materialEditorReducer(state, {
      type: 'SELECT_ONLY_EDGE',
      edgeId: 'e_albedo_out',
    });
    expect(state.compileResult).toBe(compileBeforeSelect);
    expect(state.nodes.some((n) => n.selected)).toBe(false);
    expect(state.edges.filter((e) => e.selected).map((e) => e.id)).toEqual(['e_albedo_out']);

    // Adding two nodes at the same viewport center with avoidOverlap cascades cleanly and highlights the latest node.
    state = materialEditorReducer(state, {
      type: 'ADD_NODE',
      kind: 'math_add',
      position: { x: 500, y: 300 },
      avoidOverlap: true,
    });
    const firstAdded = state.nodes[state.nodes.length - 1];
    expect(firstAdded.position).toEqual({ x: 500, y: 300 });
    expect(firstAdded.selected).toBe(true);

    state = materialEditorReducer(state, {
      type: 'ADD_NODE',
      kind: 'math_mul',
      position: { x: 500, y: 300 },
      avoidOverlap: true,
    });
    const secondAdded = state.nodes[state.nodes.length - 1];
    expect(secondAdded.position).toEqual({ x: 536, y: 336 });
    expect(secondAdded.selected).toBe(true);
    expect(state.nodes.find((n) => n.id === firstAdded.id)?.selected).toBe(false);

    // Drag-and-drop placement (`avoidOverlap: false`) places at exact cursor coordinates.
    state = materialEditorReducer(state, {
      type: 'ADD_NODE',
      kind: 'param_scalar',
      position: { x: 536.2, y: 336.4 },
      avoidOverlap: false,
    });
    const dropped = state.nodes[state.nodes.length - 1];
    expect(dropped.position).toEqual({ x: 536, y: 336 });
  });
});
