import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorTransport } from '@/protocol/types';

async function loadFreshStoreModules() {
  vi.resetModules();
  const [storeModule, streamModule] = await Promise.all([
    import('@/stores/editorStore'),
    import('@/profiler/profilerStream'),
  ]);
  return {
    ...storeModule,
    profilerStream: streamModule.profilerStream,
  };
}

describe('useEditorStore', () => {
  let activeTransport: EditorTransport | null = null;
  let resetStream: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    activeTransport?.disconnect();
    activeTransport = null;
    resetStream?.();
    resetStream = null;
    vi.useRealTimers();
  });

  it('initializes mock workspace state and selects the first scene entity', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();

    await useEditorStore.getState().initialize();
    // Calling initialize() again should be a no-op.
    await useEditorStore.getState().initialize();

    const state = useEditorStore.getState();
    expect(state.mode).toBe('mock');
    expect(state.connected).toBe(true);
    expect(state.scene.length).toBeGreaterThan(0);
    expect(state.selectedEntityId).toBe(state.scene[0].id);
    expect(state.selectedEntityIds).toEqual([state.scene[0].id]);
    expect(state.inspectedComponents.length).toBeGreaterThan(0);
    expect(state.rendererState?.activeRenderer).toBe('deferred');
    expect(state.rdgGraph?.passes.length).toBeGreaterThan(0);
    expect(state.logs.length).toBeGreaterThan(0);
  });

  it('selects entities and propagates property edits optimistically and to transport', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();
    await useEditorStore.getState().initialize();

    await useEditorStore.getState().selectEntity(2);
    expect(useEditorStore.getState().selectedEntityId).toBe(2);

    await useEditorStore.getState().setEntityProperty('light_component', 'intensity', 22.5);

    const light = useEditorStore
      .getState()
      .inspectedComponents.find((c) => c.component === 'light_component');
    expect(light?.properties.find((p) => p.key === 'intensity')?.value).toBe(22.5);

    // Re-selecting entity verifies persistence in transport layer.
    await useEditorStore.getState().selectEntity(1);
    await useEditorStore.getState().selectEntity(2);
    const reloadedLight = useEditorStore
      .getState()
      .inspectedComponents.find((c) => c.component === 'light_component');
    expect(reloadedLight?.properties.find((p) => p.key === 'intensity')?.value).toBe(22.5);
  });

  it('supports multi-select toggling and batch-editing shared properties across selected entities', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();
    await useEditorStore.getState().initialize();

    await useEditorStore.getState().selectEntity(4);
    await useEditorStore.getState().selectEntity(5, { multi: true });

    let state = useEditorStore.getState();
    expect(state.selectedEntityIds).toEqual([4, 5]);
    expect(state.selectedEntityId).toBe(5);
    expect(state.inspectedComponentsById[4]?.length).toBeGreaterThan(0);
    expect(state.inspectedComponentsById[5]?.length).toBeGreaterThan(0);

    // Batch-edit roughness across both selected meshes
    await useEditorStore.getState().setMultiEntityProperty('mesh_component', 'roughness', 0.22);

    state = useEditorStore.getState();
    const rough4 = state.inspectedComponentsById[4]
      ?.find((c) => c.component === 'mesh_component')
      ?.properties.find((p) => p.key === 'roughness')?.value;
    const rough5 = state.inspectedComponentsById[5]
      ?.find((c) => c.component === 'mesh_component')
      ?.properties.find((p) => p.key === 'roughness')?.value;
    expect(rough4).toBe(0.22);
    expect(rough5).toBe(0.22);

    // Verify persistence on transport after re-selecting entity 4 individually
    await useEditorStore.getState().selectEntity(4);
    const reloadedRough4 = useEditorStore
      .getState()
      .inspectedComponents.find((c) => c.component === 'mesh_component')
      ?.properties.find((p) => p.key === 'roughness')?.value;
    expect(reloadedRough4).toBe(0.22);

    // Multi-toggle removes entity when clicked again
    await useEditorStore.getState().selectEntity(5, { multi: true });
    await useEditorStore.getState().selectEntity(4, { multi: true });
    expect(useEditorStore.getState().selectedEntityIds).toEqual([5]);
    expect(useEditorStore.getState().selectedEntityId).toBe(5);
  });

  it('supports mock scene CRUD, visibility toggles, and full scene inspection for snapshots', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();
    await useEditorStore.getState().initialize();

    const created = await useEditorStore.getState().createEntity({
      parentId: 3,
      name: 'Courtyard Pillar',
      template: 'mesh',
    });
    expect(created.parentId).toBe(3);
    expect(useEditorStore.getState().selectedEntityId).toBe(created.id);

    useEditorStore.getState().toggleEntityVisibility(created.id);
    expect(useEditorStore.getState().hiddenEntityIds).toContain(created.id);

    const duplicated = await useEditorStore.getState().duplicateEntity(created.id);
    expect(duplicated.name).toBe('Courtyard Pillar (Copy)');
    expect(useEditorStore.getState().selectedEntityId).toBe(duplicated.id);

    const allInspected = await useEditorStore.getState().inspectAllSceneEntities();
    expect(allInspected[created.id]).toBeDefined();
    expect(allInspected[duplicated.id]).toBeDefined();

    // Deleting selected entity falls back cleanly to another entity and clears hidden state
    const deletedIds = await useEditorStore.getState().deleteEntity(created.id);
    expect(deletedIds).toEqual([created.id]);
    expect(useEditorStore.getState().hiddenEntityIds).not.toContain(created.id);
    expect(useEditorStore.getState().inspectedComponentsById[created.id]).toBeUndefined();
  });

  it('updates renderer configuration, viewport rects, debug modes, and logs', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();
    await useEditorStore.getState().initialize();

    await useEditorStore.getState().setActiveRenderer('path_tracing');
    expect(useEditorStore.getState().rendererState?.activeRenderer).toBe('path_tracing');

    await useEditorStore.getState().setFeatureEnabled('bloom', false);
    expect(
      useEditorStore.getState().rendererState?.features.find((f) => f.id === 'bloom')?.enabled,
    ).toBe(false);

    useEditorStore.getState().updateViewportRect({
      id: 'main',
      x: 10,
      y: 20,
      width: 1280,
      height: 720,
      visible: true,
    });
    expect(useEditorStore.getState().viewportRects.main?.width).toBe(1280);

    useEditorStore.getState().setViewportDebugMode('main', 'vsm_pages');
    expect(useEditorStore.getState().viewportDebugModes.main).toBe('vsm_pages');

    useEditorStore.getState().removeViewportRect('main');
    expect(useEditorStore.getState().viewportRects.main).toBeUndefined();

    useEditorStore.getState().clearLogs();
    expect(useEditorStore.getState().logs).toEqual([]);
  });

  it('routes profiler.frame into non-reactive profilerStream with zero Zustand subscriber calls and respects pause', async () => {
    const { useEditorStore, editorTransport, profilerStream } = await loadFreshStoreModules();
    activeTransport = editorTransport;
    resetStream = () => profilerStream.reset();
    await useEditorStore.getState().initialize();

    const storeSubscriber = vi.fn();
    const unsubscribe = useEditorStore.subscribe(storeSubscriber);

    try {
      // Simulate a burst of 260 profiler frames (exceeding default 240 ring buffer capacity).
      vi.advanceTimersByTime(260 * 100);

      expect(profilerStream.size).toBe(240);
      expect(profilerStream.getLatestFrame()?.frameIndex).toBe(260);
      // Hard Invariant #4 / P-005: high-frequency profiler frames must NEVER trigger Zustand updates.
      expect(storeSubscriber).toHaveBeenCalledTimes(0);

      // Pause toggle updates Zustand once and stops new frames from entering profilerStream.
      const frozenFrameIndex = profilerStream.getLatestFrame()?.frameIndex;
      useEditorStore.getState().setProfilerPaused(true);
      expect(profilerStream.isPaused()).toBe(true);
      expect(storeSubscriber).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(500);
      expect(profilerStream.getLatestFrame()?.frameIndex).toBe(frozenFrameIndex);
      expect(storeSubscriber).toHaveBeenCalledTimes(1);

      // Resuming re-enables ingestion into profilerStream without per-frame Zustand churn.
      useEditorStore.getState().setProfilerPaused(false);
      expect(storeSubscriber).toHaveBeenCalledTimes(2);

      vi.advanceTimersByTime(300);
      expect(profilerStream.getLatestFrame()?.frameIndex).toBeGreaterThan(frozenFrameIndex ?? 0);
      expect(storeSubscriber).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
  });
});
