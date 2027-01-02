import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockTransport } from '@/protocol/mock_client';
import type {
  ComponentSchema,
  LogEntry,
  ProfilerFrame,
  RdgGraphSnapshot,
  RendererState,
  SceneDeleteResult,
  SceneMutationResult,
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

  it('inspects entities with extended texture/bitmask/curve/defaultValue schemas and persists updates', async () => {
    const logBatches: LogEntry[][] = [];
    transport.onNotification('log.batch', (raw) => {
      logBatches.push(raw as LogEntry[]);
    });

    const lightComponents = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: 2,
    });
    const light = lightComponents.find((c) => c.component === 'light_component');
    expect(light).toBeDefined();
    expect(light?.properties.find((p) => p.key === 'falloff_curve')?.kind).toBe('curve');
    expect(light?.properties.find((p) => p.key === 'light_layers')?.kind).toBe('bitmask');
    expect(light?.properties.find((p) => p.key === 'intensity')?.defaultValue).toBe(10);

    const meshComponents = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: 4,
    });
    const mesh = meshComponents.find((c) => c.component === 'mesh_component');
    expect(mesh?.properties.find((p) => p.key === 'albedo_map')?.kind).toBe('texture');
    expect(mesh?.properties.find((p) => p.key === 'render_layers')?.kind).toBe('bitmask');

    await transport.request('entity.setProperty', {
      entityId: 2,
      component: 'light_component',
      key: 'cast_shadow',
      value: false,
    });

    const updated = await transport.request<ComponentSchema[]>('entity.inspect', { entityId: 2 });
    const updatedLight = updated.find((c) => c.component === 'light_component');
    const castShadow = updatedLight?.properties.find((p) => p.key === 'cast_shadow');
    expect(castShadow?.value).toBe(false);
    expect(castShadow?.defaultValue).toBe(true);
    expect(logBatches.length).toBe(1);
    expect(logBatches[0][0].level).toBe('trace');

    const fallback = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: 9999,
    });
    expect(fallback).toHaveLength(1);
    expect(fallback[0].component).toBe('transform_component');
  });

  it('supports scene.createEntity, scene.duplicateEntity, and scene.deleteEntity with scene.changed events', async () => {
    const changedEvents: SceneNode[][] = [];
    transport.onNotification('scene.changed', (raw) => {
      changedEvents.push(raw as SceneNode[]);
    });

    // Create root mesh entity
    const createdRoot = await transport.request<SceneMutationResult>('scene.createEntity', {
      parentId: null,
      name: 'Hero Statue',
      template: 'mesh',
    });
    expect(createdRoot.entity.name).toBe('Hero Statue');
    expect(createdRoot.entity.parentId).toBeNull();
    expect(createdRoot.entity.components).toContain('mesh_component');

    // Create child light under Hero Statue
    const createdChild = await transport.request<SceneMutationResult>('scene.createEntity', {
      parentId: createdRoot.entity.id,
      name: 'Accent Rim Light',
      template: 'light',
    });
    expect(createdChild.entity.parentId).toBe(createdRoot.entity.id);

    // Duplicate Hero Statue subtree (should clone both parent and child with fresh IDs)
    const duplicated = await transport.request<SceneMutationResult>('scene.duplicateEntity', {
      entityId: createdRoot.entity.id,
    });
    expect(duplicated.entity.id).not.toBe(createdRoot.entity.id);
    expect(duplicated.entity.name).toBe('Hero Statue (Copy)');
    expect(duplicated.entity.children).toHaveLength(1);
    expect(duplicated.entity.children[0].id).not.toBe(createdChild.entity.id);
    expect(duplicated.entity.children[0].parentId).toBe(duplicated.entity.id);

    // Editing duplicate's property must not leak to original
    await transport.request('entity.setProperty', {
      entityId: duplicated.entity.id,
      component: 'mesh_component',
      key: 'roughness',
      value: 0.12,
    });
    const origComps = await transport.request<ComponentSchema[]>('entity.inspect', {
      entityId: createdRoot.entity.id,
    });
    const origRoughness = origComps
      .find((c) => c.component === 'mesh_component')
      ?.properties.find((p) => p.key === 'roughness')?.value;
    expect(origRoughness).not.toBe(0.12);

    // Delete duplicated subtree removes both parent and child IDs
    const deleted = await transport.request<SceneDeleteResult>('scene.deleteEntity', {
      entityId: duplicated.entity.id,
    });
    expect(deleted.deletedIds).toEqual([duplicated.entity.id, duplicated.entity.children[0].id]);
    expect(changedEvents).toHaveLength(4);

    // Unknown ID errors cleanly
    await expect(
      transport.request('scene.duplicateEntity', { entityId: 99999 }),
    ).rejects.toThrow(/unknown entity/i);
    await expect(
      transport.request('scene.deleteEntity', { entityId: 99999 }),
    ).rejects.toThrow(/unknown entity/i);
  });

  it('updates renderer mode, visibility flag, feature toggle, and feature parameters including curves', async () => {
    const initial = await transport.request<RendererState>('renderer.getState');
    expect(initial.activeRenderer).toBe('deferred');
    const initialBloom = initial.features.find((f) => f.id === 'bloom');
    expect(initialBloom?.properties.find((p) => p.key === 'response_curve')?.kind).toBe('curve');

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

  it('streams profiler frames, respects profiler.subscribe toggle, and stops on disconnect', async () => {
    const frames: ProfilerFrame[] = [];
    transport.onNotification('profiler.frame', (raw) => {
      frames.push(raw as ProfilerFrame);
    });

    await transport.connect();
    vi.advanceTimersByTime(100);
    expect(frames).toHaveLength(1);
    expect(frames[0].root.children.some((c) => c.name === 'Virtual Shadow Maps')).toBe(true);

    await transport.request('profiler.subscribe', { enabled: false });
    vi.advanceTimersByTime(200);
    expect(frames).toHaveLength(1);

    await transport.request('profiler.subscribe', { enabled: true });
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
