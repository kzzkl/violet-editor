import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorTransport } from '@/protocol/types';

async function loadFreshStoreModule() {
  vi.resetModules();
  return import('@/stores/editorStore');
}

describe('useEditorStore', () => {
  let activeTransport: EditorTransport | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    activeTransport?.disconnect();
    activeTransport = null;
    vi.useRealTimers();
  });

  it('initializes mock workspace state and selects the first scene entity', async () => {
    const { useEditorStore, editorTransport } = await loadFreshStoreModule();
    activeTransport = editorTransport;

    await useEditorStore.getState().initialize();
    // Calling initialize() again should be a no-op.
    await useEditorStore.getState().initialize();

    const state = useEditorStore.getState();
    expect(state.mode).toBe('mock');
    expect(state.connected).toBe(true);
    expect(state.scene.length).toBeGreaterThan(0);
    expect(state.selectedEntityId).toBe(state.scene[0].id);
    expect(state.inspectedComponents.length).toBeGreaterThan(0);
    expect(state.rendererState?.activeRenderer).toBe('deferred');
    expect(state.rdgGraph?.passes.length).toBeGreaterThan(0);
    expect(state.logs.length).toBeGreaterThan(0);
  });

  it('selects entities and propagates property edits optimistically and to transport', async () => {
    const { useEditorStore, editorTransport } = await loadFreshStoreModule();
    activeTransport = editorTransport;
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

  it('updates renderer configuration, viewport rects, debug modes, and logs', async () => {
    const { useEditorStore, editorTransport } = await loadFreshStoreModule();
    activeTransport = editorTransport;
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

  it('caps profiler frameTimeHistory at 120 samples and respects pause toggle', async () => {
    const { useEditorStore, editorTransport } = await loadFreshStoreModule();
    activeTransport = editorTransport;
    await useEditorStore.getState().initialize();

    vi.advanceTimersByTime(130 * 100);
    expect(useEditorStore.getState().frameTimeHistory).toHaveLength(120);

    const frozenFrameIndex = useEditorStore.getState().latestProfilerFrame?.frameIndex;
    useEditorStore.getState().setProfilerPaused(true);
    vi.advanceTimersByTime(500);
    expect(useEditorStore.getState().latestProfilerFrame?.frameIndex).toBe(frozenFrameIndex);
  });
});
