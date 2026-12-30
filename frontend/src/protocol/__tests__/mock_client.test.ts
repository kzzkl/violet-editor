import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockTransport } from '@/protocol/mock_client';
import type {
  ComponentSchema,
  LogEntry,
  ProfilerFrame,
  RdgGraphSnapshot,
  RendererState,
  SceneNode,
} from '@/protocol/types';

describe('MockTransport', () => {
  let transport: MockTransport;

  beforeEach(() => {
    vi.useFakeTimers();
    transport = new MockTransport();
  });

  afterEach(() => {
    transport.disconnect();
    vi.useRealTimers();
  });

  it('notifies status listeners on connect and disconnect', async () => {
    const statuses: boolean[] = [];
    const unsubscribe = transport.onStatusChange((connected) => statuses.push(connected));

    await transport.connect();
    transport.disconnect();
    unsubscribe();
    await transport.connect();

    expect(transport.mode).toBe('mock');
    expect(statuses).toEqual([true, false]);
  });

  it('returns deep-cloned scene hierarchy data', async () => {
    const first = await transport.request<SceneNode[]>('scene.getHierarchy');
    expect(first.length).toBeGreaterThan(0);

    const originalName = first[0].name;
    first[0].name = 'Mutated Locally';

    const second = await transport.request<SceneNode[]>('scene.getHierarchy');
    expect(second[0].name).toBe(originalName);
  });

  it('inspects entities, falls back for unknown IDs, and persists property updates with trace logs', async () => {
    const logBatches: LogEntry[][] = [];
    transport.onNotification('log.batch', (raw) => {
      logBatches.push(raw as LogEntry[]);
    });

    const lightComponents = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: 2,
    });
    expect(lightComponents.some((c) => c.component === 'light_component')).toBe(true);

    await transport.request('entity.setProperty', {
      entityId: 2,
      component: 'light_component',
      key: 'cast_shadow',
      value: false,
    });

    const updated = await transport.request<ComponentSchema[]>('entity.inspect', { entityId: 2 });
    const light = updated.find((c) => c.component === 'light_component');
    const castShadow = light?.properties.find((p) => p.key === 'cast_shadow');
    expect(castShadow?.value).toBe(false);
    expect(logBatches.length).toBe(1);
    expect(logBatches[0][0].level).toBe('trace');

    const fallback = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: 9999,
    });
    expect(fallback).toHaveLength(1);
    expect(fallback[0].component).toBe('transform_component');
  });

  it('updates renderer mode, visibility flag, feature toggle, and feature parameters', async () => {
    const initial = await transport.request<RendererState>('renderer.getState');
    expect(initial.activeRenderer).toBe('deferred');

    const ptState = await transport.request<RendererState>('renderer.setActiveRenderer', {
      renderer: 'path_tracing',
    });
    expect(ptState.activeRenderer).toBe('path_tracing');

    const visOff = await transport.request<RendererState>('renderer.setVisibilityRendering', {
      enabled: false,
    });
    expect(visOff.visibilityRendering).toBe(false);

    const toggled = await transport.request<RendererState>('renderer.setFeatureEnabled', {
      featureId: 'ssgi',
      enabled: true,
    });
    expect(toggled.features.find((f) => f.id === 'ssgi')?.enabled).toBe(true);

    await transport.request('renderer.setFeatureParam', {
      featureId: 'bloom',
      key: 'intensity',
      value: 0.75,
    });
    const afterParam = await transport.request<RendererState>('renderer.getState');
    const bloom = afterParam.features.find((f) => f.id === 'bloom');
    expect(bloom?.properties.find((p) => p.key === 'intensity')?.value).toBe(0.75);
  });

  it('returns a valid RDG snapshot where all edge endpoints reference known passes', async () => {
    const rdg = await transport.request<RdgGraphSnapshot>('renderer.getRdgGraph');
    const passIds = new Set(rdg.passes.map((p) => p.id));

    expect(rdg.passes.length).toBeGreaterThan(0);
    expect(rdg.edges.length).toBeGreaterThan(0);
    for (const edge of rdg.edges) {
      expect(passIds.has(edge.source)).toBe(true);
      expect(passIds.has(edge.target)).toBe(true);
    }
  });

  it('streams profiler frames for both deferred and path_tracing renderers and stops on disconnect', async () => {
    const frames: ProfilerFrame[] = [];
    transport.onNotification('profiler.frame', (raw) => {
      frames.push(raw as ProfilerFrame);
    });

    await transport.connect();
    vi.advanceTimersByTime(100);
    expect(frames).toHaveLength(1);
    expect(frames[0].root.children.some((c) => c.name === 'Virtual Shadow Maps')).toBe(true);

    await transport.request('renderer.setActiveRenderer', { renderer: 'path_tracing' });
    vi.advanceTimersByTime(100);
    expect(frames).toHaveLength(2);
    expect(frames[1].root.children.some((c) => c.name === 'Path Tracing Dispatch')).toBe(true);

    transport.disconnect();
    vi.advanceTimersByTime(500);
    expect(frames).toHaveLength(2);
  });

  it('acknowledges known control RPC methods and reports ok:false for unknown methods', async () => {
    await expect(transport.request('viewport.syncRects', { viewports: [] })).resolves.toEqual({
      ok: true,
    });
    await expect(transport.request('editor.undo')).resolves.toEqual({ ok: true });
    await expect(transport.request('unknown.method')).resolves.toEqual({ ok: false });
  });
});
