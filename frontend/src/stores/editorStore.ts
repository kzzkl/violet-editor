import { create } from 'zustand';
import { WebSocketTransport } from '@/protocol/client';
import { MockTransport } from '@/protocol/mock_client';
import type {
  ComponentSchema,
  EditorTransport,
  LogEntry,
  ProfilerFrame,
  PropertyValue,
  RdgGraphSnapshot,
  RendererKind,
  RendererState,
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

interface EditorStoreState {
  mode: 'live' | 'mock';
  connected: boolean;
  scene: SceneNode[];
  selectedEntityId: number | null;
  inspectedComponents: ComponentSchema[];
  rendererState: RendererState | null;
  rdgGraph: RdgGraphSnapshot | null;
  latestProfilerFrame: ProfilerFrame | null;
  profilerPaused: boolean;
  frameTimeHistory: number[];
  logs: LogEntry[];
  viewportDebugModes: Record<string, ViewportDebugMode>;
  viewportRects: Record<string, ViewportRect>;

  initialize: () => Promise<void>;
  selectEntity: (entityId: number) => Promise<void>;
  setEntityProperty: (component: string, key: string, value: PropertyValue) => Promise<void>;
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
  inspectedComponents: [],
  rendererState: null,
  rdgGraph: null,
  latestProfilerFrame: null,
  profilerPaused: false,
  frameTimeHistory: [],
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

    editorTransport.onNotification('profiler.frame', (raw) => {
      if (get().profilerPaused) {
        return;
      }
      const frame = raw as ProfilerFrame;
      set((state) => {
        const nextHistory = [...state.frameTimeHistory, frame.frameTimeMs];
        if (nextHistory.length > 120) {
          nextHistory.shift();
        }
        return {
          latestProfilerFrame: frame,
          frameTimeHistory: nextHistory,
        };
      });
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

  selectEntity: async (entityId) => {
    set({ selectedEntityId: entityId });
    await editorTransport.request('entity.select', { entityId });
    const components = await editorTransport.request<ComponentSchema[]>('entity.inspect', {
      entityId,
    });
    set({ inspectedComponents: components });
  },

  setEntityProperty: async (component, key, value) => {
    const entityId = get().selectedEntityId;
    if (entityId === null) {
      return;
    }
    set((state) => ({
      inspectedComponents: state.inspectedComponents.map((comp) =>
        comp.component !== component
          ? comp
          : {
              ...comp,
              properties: comp.properties.map((p) => (p.key === key ? { ...p, value } : p)),
            },
      ),
    }));
    await editorTransport.request('entity.setProperty', { entityId, component, key, value });
  },

  setActiveRenderer: async (renderer) => {
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setActiveRenderer',
      { renderer },
    );
    set({ rendererState });
  },

  setVisibilityRendering: async (enabled) => {
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setVisibilityRendering',
      { enabled },
    );
    set({ rendererState });
  },

  setFeatureEnabled: async (featureId, enabled) => {
    const rendererState = await editorTransport.request<RendererState>(
      'renderer.setFeatureEnabled',
      { featureId, enabled },
    );
    set({ rendererState });
  },

  setFeatureParam: async (featureId, key, value) => {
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
                  properties: feat.properties.map((p) => (p.key === key ? { ...p, value } : p)),
                },
          ),
        },
      };
    });
    await editorTransport.request('renderer.setFeatureParam', { featureId, key, value });
  },

  refreshRdgGraph: async () => {
    const rdgGraph = await editorTransport.request<RdgGraphSnapshot>('renderer.getRdgGraph');
    set({ rdgGraph });
  },

  setProfilerPaused: (paused) => set({ profilerPaused: paused }),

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
