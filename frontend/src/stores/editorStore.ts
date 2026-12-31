import { create } from 'zustand';
import { useHistoryStore } from '@/commands/historyStore';
import { flattenSceneIds } from '@/hierarchy/treeUtils';
import { profilerStream } from '@/profiler/profilerStream';
import { WebSocketTransport } from '@/protocol/client';
import { MockTransport } from '@/protocol/mock_client';
import type {
  ComponentSchema,
  EditorTransport,
  EntityTemplateKind,
  LogEntry,
  ProfilerFrame,
  PropertyValue,
  RdgGraphSnapshot,
  RendererKind,
  RendererState,
  SceneDeleteResult,
  SceneMutationResult,
  SceneNode,
  ViewportDebugMode,
  ViewportRect,
} from '@/protocol/types';

declare const __VIOLET_MOCK_MODE__: boolean;

const params = new URLSearchParams(window.location.search);
const useMock = __VIOLET_MOCK_MODE__ || params.get('mock') === '1';
const wsUrl = params.get('ws') ?? 'ws://127.0.0.1:9420';

export const editorTransport: EditorTransport = useMock
  ? new MockTransport()
  : new WebSocketTransport(wsUrl);

function patchComponentProperty(
  components: ComponentSchema[],
  component: string,
  key: string,
  value: PropertyValue,
): ComponentSchema[] {
  return components.map((comp) =>
    comp.component !== component
      ? comp
      : {
          ...comp,
          properties: comp.properties.map((p) =>
            p.key === key ? { ...p, value: structuredClone(value) } : p,
          ),
        },
  );
}

export interface CreateEntityOptions {
  parentId?: number | null;
  name?: string;
  template?: EntityTemplateKind;
}

interface EditorStoreState {
  mode: 'live' | 'mock';
  connected: boolean;
  scene: SceneNode[];
  selectedEntityId: number | null;
  selectedEntityIds: number[];
  inspectedComponents: ComponentSchema[];
  inspectedComponentsById: Record<number, ComponentSchema[]>;
  hiddenEntityIds: number[];
  rendererState: RendererState | null;
  rdgGraph: RdgGraphSnapshot | null;
  profilerPaused: boolean;
  logs: LogEntry[];
  viewportDebugModes: Record<string, ViewportDebugMode>;
  viewportRects: Record<string, ViewportRect>;

  initialize: () => Promise<void>;
  selectEntity: (entityId: number, options?: { multi?: boolean }) => Promise<void>;
  setSelectedEntities: (entityIds: number[]) => Promise<void>;
  setEntityProperty: (component: string, key: string, value: PropertyValue) => Promise<void>;
  setEntityPropertyById: (
    entityId: number,
    component: string,
    key: string,
    value: PropertyValue,
  ) => Promise<void>;
  setMultiEntityProperty: (component: string, key: string, value: PropertyValue) => Promise<void>;
  createEntity: (options?: CreateEntityOptions) => Promise<SceneNode>;
  duplicateEntity: (entityId: number) => Promise<SceneNode>;
  deleteEntity: (entityId: number) => Promise<number[]>;
  toggleEntityVisibility: (entityId: number) => void;
  inspectAllSceneEntities: () => Promise<Record<number, ComponentSchema[]>>;
  setActiveRenderer: (renderer: RendererKind) => Promise<void>;
  setVisibilityRendering: (enabled: boolean) => Promise<void>;
  setFeatureEnabled: (featureId: string, enabled: boolean) => Promise<void>;
  setFeatureParam: (featureId: string, key: string, value: PropertyValue) => Promise<void>;
  refreshRdgGraph: () => Promise<void>;
  setProfilerPaused: (paused: boolean) => void;
  clearLogs: () => void;
  updateViewportRect: (rect: ViewportRect) => void;
  removeViewportRect: (id: string) => void;
  setViewportDebugMode: (id: string, mode: ViewportDebugMode) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

let initialized = false;

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  mode: editorTransport.mode,
  connected: false,
  scene: [],
  selectedEntityId: null,
  selectedEntityIds: [],
  inspectedComponents: [],
  inspectedComponentsById: {},
  hiddenEntityIds: [],
  rendererState: null,
  rdgGraph: null,
  profilerPaused: false,
  logs: [],
  viewportDebugModes: { main: 'final' },
  viewportRects: {},

  initialize: async () => {
    if (initialized) {
      return;
    }
    initialized = true;

    editorTransport.onStatusChange((connected) => {
      set({ connected });
    });

    // WHY: P-005 & Hard Invariant #4 — never feed high-frequency (15-60Hz) `profiler.frame`
    // samples into Zustand/React state. Route directly into the non-reactive ring buffer so
    // Canvas 2D views render via rAF with zero per-frame React re-renders.
    editorTransport.onNotification('profiler.frame', (raw) => {
      profilerStream.pushFrame(raw as ProfilerFrame);
    });

    editorTransport.onNotification('scene.changed', (raw) => {
      set({ scene: raw as SceneNode[] });
    });

    editorTransport.onNotification('log.batch', (raw) => {
      const batch = raw as LogEntry[];
      set((state) => {
        const nextLogs = [...state.logs, ...batch];
        if (nextLogs.length > 2000) {
          nextLogs.splice(0, nextLogs.length - 2000);
        }
        return { logs: nextLogs };
      });
    });

    await editorTransport.connect();

    const [scene, rendererState, rdgGraph, initialLogs] = await Promise.all([
      editorTransport.request<SceneNode[]>('scene.getHierarchy'),
      editorTransport.request<RendererState>('renderer.getState'),
      editorTransport.request<RdgGraphSnapshot>('renderer.getRdgGraph'),
      editorTransport.request<LogEntry[]>('log.subscribe'),
    ]);

    set({
      scene,
      rendererState,
      rdgGraph,
      logs: initialLogs,
    });

    if (scene.length > 0) {
      await get().selectEntity(scene[0].id);
    }
  },

  selectEntity: async (entityId, options) => {
    const multi = Boolean(options?.multi);
    if (!multi) {
      await get().setSelectedEntities([entityId]);
      return;
    }

    const current = get().selectedEntityIds;
    const exists = current.includes(entityId);
    const nextIds = exists
      ? current.filter((id) => id !== entityId)
      : [...current, entityId];
    await get().setSelectedEntities(nextIds);
  },

  setSelectedEntities: async (entityIds) => {
    const uniqueIds = Array.from(new Set(entityIds));
    const primaryId = uniqueIds.length > 0 ? uniqueIds[uniqueIds.length - 1] : null;

    set((state) => ({
      selectedEntityIds: uniqueIds,
      selectedEntityId: primaryId,
      inspectedComponents:
        primaryId !== null ? (state.inspectedComponentsById[primaryId] ?? []) : [],
    }));

    if (primaryId === null) {
      return;
    }

    await editorTransport.request('entity.select', { entityId: primaryId });

    const inspectedPairs = await Promise.all(
      uniqueIds.map(async (id) => {
        const components = await editorTransport.request<ComponentSchema[]>('entity.inspect', {
          entityId: id,
        });
        return [id, components] as const;
      }),
    );

    set((state) => {
      const nextById = { ...state.inspectedComponentsById };
      for (const [id, components] of inspectedPairs) {
        nextById[id] = components;
      }
      const nextPrimaryComponents =
        state.selectedEntityId !== null
          ? (nextById[state.selectedEntityId] ?? state.inspectedComponents)
          : [];
      return {
        inspectedComponentsById: nextById,
        inspectedComponents: nextPrimaryComponents,
      };
    });
  },

  setEntityProperty: async (component, key, value) => {
    const entityId = get().selectedEntityId;
    if (entityId === null) {
      return;
    }
    await get().setEntityPropertyById(entityId, component, key, value);
  },

  setEntityPropertyById: async (entityId, component, key, value) => {
    const prevComponents =
      get().inspectedComponentsById[entityId] ??
      (get().selectedEntityId === entityId ? get().inspectedComponents : undefined);
    const prevProp = prevComponents
      ?.find((c) => c.component === component)
      ?.properties.find((p) => p.key === key);
    const prevValue = prevProp ? structuredClone(prevProp.value) : undefined;
    const nextValue = structuredClone(value);

    set((state) => {
      const existing = state.inspectedComponentsById[entityId];
      const patched = existing
        ? patchComponentProperty(existing, component, key, nextValue)
        : undefined;
      const nextById = patched
        ? { ...state.inspectedComponentsById, [entityId]: patched }
        : state.inspectedComponentsById;

      const nextPrimary =
        state.selectedEntityId === entityId
          ? patchComponentProperty(state.inspectedComponents, component, key, nextValue)
          : state.inspectedComponents;

      return {
        inspectedComponentsById: nextById,
        inspectedComponents: nextPrimary,
      };
    });
    await editorTransport.request('entity.setProperty', {
      entityId,
      component,
      key,
      value: nextValue,
    });

    if (get().mode === 'mock' && prevValue !== undefined) {
      useHistoryStore.getState().recordCommand({
        label: `Set #${entityId} ${component}.${key}`,
        category: 'Entity',
        detail: `${JSON.stringify(prevValue)} → ${JSON.stringify(nextValue)}`,
        execute: async () => {
          await get().setEntityPropertyById(entityId, component, key, structuredClone(nextValue));
        },
        undo: async () => {
          await get().setEntityPropertyById(entityId, component, key, structuredClone(prevValue));
        },
      });
    }
  },

  setMultiEntityProperty: async (component, key, value) => {
    const targetIds = [...get().selectedEntityIds];
    if (targetIds.length === 0) {
      return;
    }

    const prevEntries: Array<{ entityId: number; prevValue: PropertyValue }> = [];
    for (const id of targetIds) {
      const comps =
        get().inspectedComponentsById[id] ??
        (get().selectedEntityId === id ? get().inspectedComponents : undefined);
      const prop = comps
        ?.find((c) => c.component === component)
        ?.properties.find((p) => p.key === key);
      if (prop) {
        prevEntries.push({ entityId: id, prevValue: structuredClone(prop.value) });
      }
    }
    const nextValue = structuredClone(value);

    set((state) => {
      const nextById = { ...state.inspectedComponentsById };
      for (const id of targetIds) {
        if (nextById[id]) {
          nextById[id] = patchComponentProperty(nextById[id], component, key, nextValue);
        }
      }
      const nextPrimary =
        state.selectedEntityId !== null && targetIds.includes(state.selectedEntityId)
          ? patchComponentProperty(state.inspectedComponents, component, key, nextValue)
          : state.inspectedComponents;
      return {
        inspectedComponentsById: nextById,
        inspectedComponents: nextPrimary,
      };
    });

    await Promise.all(
      targetIds.map((entityId) =>
        editorTransport.request('entity.setProperty', {
          entityId,
          component,
          key,
          value: nextValue,
        }),
      ),
    );

    if (get().mode === 'mock' && prevEntries.length > 0) {
      useHistoryStore.getState().recordCommand({
        label: `Batch set ${component}.${key} (${prevEntries.length} entities)`,
        category: 'Entity',
        detail: `→ ${JSON.stringify(nextValue)}`,
        execute: async () => {
          await Promise.all(
            prevEntries.map(({ entityId }) =>
              get().setEntityPropertyById(entityId, component, key, structuredClone(nextValue)),
            ),
          );
        },
        undo: async () => {
          await Promise.all(
            prevEntries.map(({ entityId, prevValue }) =>
              get().setEntityPropertyById(entityId, component, key, structuredClone(prevValue)),
            ),
          );
        },
      });
    }
  },

  createEntity: async (options = {}) => {
    const result = await editorTransport.request<SceneMutationResult>('scene.createEntity', {
      parentId: options.parentId ?? null,
      name: options.name,
      template: options.template ?? 'empty',
    });
    set({ scene: result.scene });
    await get().selectEntity(result.entity.id);
    return result.entity;
  },

  duplicateEntity: async (entityId) => {
    const result = await editorTransport.request<SceneMutationResult>('scene.duplicateEntity', {
      entityId,
    });
    set({ scene: result.scene });
    await get().selectEntity(result.entity.id);
    return result.entity;
  },

  deleteEntity: async (entityId) => {
    const result = await editorTransport.request<SceneDeleteResult>('scene.deleteEntity', {
      entityId,
    });
    const deletedSet = new Set(result.deletedIds);
    const prevState = get();

    const remainingSelected = prevState.selectedEntityIds.filter((id) => !deletedSet.has(id));
    const nextHidden = prevState.hiddenEntityIds.filter((id) => !deletedSet.has(id));
    const nextById = { ...prevState.inspectedComponentsById };
    for (const id of result.deletedIds) {
      delete nextById[id];
    }

    set({
      scene: result.scene,
      hiddenEntityIds: nextHidden,
      inspectedComponentsById: nextById,
    });

    if (remainingSelected.length > 0) {
      await get().setSelectedEntities(remainingSelected);
    } else if (result.scene.length > 0) {
      await get().selectEntity(result.scene[0].id);
    } else {
      set({
        selectedEntityId: null,
        selectedEntityIds: [],
        inspectedComponents: [],
      });
    }

    return result.deletedIds;
  },

  toggleEntityVisibility: (entityId) => {
    const wasHidden = get().hiddenEntityIds.includes(entityId);
    set((state) => {
      const exists = state.hiddenEntityIds.includes(entityId);
      const nextHidden = exists
        ? state.hiddenEntityIds.filter((id) => id !== entityId)
        : [...state.hiddenEntityIds, entityId];
      return { hiddenEntityIds: nextHidden };
    });

    if (get().mode === 'mock') {
      useHistoryStore.getState().recordCommand({
        label: `${wasHidden ? 'Show' : 'Hide'} Entity #${entityId}`,
        category: 'Scene',
        execute: () => get().toggleEntityVisibility(entityId),
        undo: () => get().toggleEntityVisibility(entityId),
      });
    }
  },

  inspectAllSceneEntities: async () => {
    const ids = flattenSceneIds(get().scene);
    const pairs = await Promise.all(
      ids.map(async (id) => {
        const components = await editorTransport.request<ComponentSchema[]>('entity.inspect', {
          entityId: id,
        });
        return [id, components] as const;
      }),
    );

    const fullMap: Record<number, ComponentSchema[]> = {};
    for (const [id, components] of pairs) {
      fullMap[id] = components;
    }

    set((state) => ({
      inspectedComponentsById: { ...state.inspectedComponentsById, ...fullMap },
    }));

    return fullMap;
  },

  setActiveRenderer: async (renderer) => {
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setActiveRenderer',
      { renderer },
    );
    set({ rendererState });
  },

  setVisibilityRendering: async (enabled) => {
    const prevEnabled = get().rendererState?.visibilityRendering;
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setVisibilityRendering',
      { enabled },
    );
    set({ rendererState });

    if (get().mode === 'mock' && prevEnabled !== undefined && prevEnabled !== enabled) {
      useHistoryStore.getState().recordCommand({
        label: `Visibility Rendering: ${enabled ? 'On' : 'Off'}`,
        category: 'Renderer',
        execute: async () => get().setVisibilityRendering(enabled),
        undo: async () => get().setVisibilityRendering(prevEnabled),
      });
    }
  },

  setFeatureEnabled: async (featureId, enabled) => {
    const prevFeature = get().rendererState?.features.find((f) => f.id === featureId);
    const prevEnabled = prevFeature?.enabled;
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setFeatureEnabled',
      { featureId, enabled },
    );
    set({ rendererState });

    if (get().mode === 'mock' && prevEnabled !== undefined && prevEnabled !== enabled) {
      useHistoryStore.getState().recordCommand({
        label: `${enabled ? 'Enable' : 'Disable'} ${prevFeature?.label ?? featureId}`,
        category: 'Renderer',
        execute: async () => get().setFeatureEnabled(featureId, enabled),
        undo: async () => get().setFeatureEnabled(featureId, prevEnabled),
      });
    }
  },

  setFeatureParam: async (featureId, key, value) => {
    const prevFeature = get().rendererState?.features.find((f) => f.id === featureId);
    const prevProp = prevFeature?.properties.find((p) => p.key === key);
    const prevValue = prevProp ? structuredClone(prevProp.value) : undefined;
    const nextValue = structuredClone(value);

    set((state) => {
      if (!state.rendererState) {
        return state;
      }
      return {
        rendererState: {
          ...state.rendererState,
          features: state.rendererState.features.map((feat) =>
            feat.id !== featureId
              ? feat
              : {
                  ...feat,
                  properties: feat.properties.map((p) =>
                    p.key === key ? { ...p, value: structuredClone(nextValue) } : p,
                  ),
                },
          ),
        },
      };
    });
    await editorTransport.request('renderer.setFeatureParam', {
      featureId,
      key,
      value: nextValue,
    });

    if (get().mode === 'mock' && prevValue !== undefined) {
      useHistoryStore.getState().recordCommand({
        label: `Set ${featureId}.${key}`,
        category: 'Renderer',
        detail: `${JSON.stringify(prevValue)} → ${JSON.stringify(nextValue)}`,
        execute: async () => get().setFeatureParam(featureId, key, structuredClone(nextValue)),
        undo: async () => get().setFeatureParam(featureId, key, structuredClone(prevValue)),
      });
    }
  },

  refreshRdgGraph: async () => {
    const rdgGraph = await editorTransport.request<RdgGraphSnapshot>('renderer.getRdgGraph');
    set({ rdgGraph });
  },

  setProfilerPaused: (paused) => {
    profilerStream.setPaused(paused);
    set({ profilerPaused: paused });
  },

  clearLogs: () => set({ logs: [] }),

  updateViewportRect: (rect) => {
    const nextRects = { ...get().viewportRects, [rect.id]: rect };
    set({ viewportRects: nextRects });
    if (get().connected) {
      void editorTransport.request('viewport.syncRects', {
        viewports: Object.values(nextRects),
      });
    }
  },

  removeViewportRect: (id) => {
    const nextRects = { ...get().viewportRects };
    delete nextRects[id];
    set({ viewportRects: nextRects });
    if (get().connected) {
      void editorTransport.request('viewport.syncRects', {
        viewports: Object.values(nextRects),
      });
    }
  },

  setViewportDebugMode: (id, mode) => {
    set((state) => ({
      viewportDebugModes: { ...state.viewportDebugModes, [id]: mode },
    }));
    if (get().connected) {
      void editorTransport.request('viewport.setDebugMode', { id, mode });
    }
  },

  undo: async () => {
    await editorTransport.request('editor.undo');
  },

  redo: async () => {
    await editorTransport.request('editor.redo');
  },
}));
