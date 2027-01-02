import type { DockviewApi } from 'dockview';

export const LAYOUT_STORAGE_KEY = 'violet-editor.dockview.layout.v2';
export const ACTIVE_PRESET_STORAGE_KEY = 'violet-editor.dockview.preset.v1';

export type WorkspacePanelId =
  | 'viewport-main'
  | 'material-editor'
  | 'rdg-graph'
  | 'struct-layout'
  | 'hierarchy'
  | 'inspector'
  | 'renderer'
  | 'console'
  | 'profiler'
  | 'history';

export type WorkspacePanelCategory = 'Scene' | 'Shader & Render' | 'Diagnostics' | 'Workflow';

export interface WorkspacePanelDescriptor {
  id: WorkspacePanelId;
  component: string;
  title: string;
  description: string;
  category: WorkspacePanelCategory;
  defaultParams?: Record<string, unknown>;
  /** Preferred open anchor panel IDs tried in order when reopening a closed panel. */
  preferredAnchorPanelIds: WorkspacePanelId[];
  preferredDirection: 'within' | 'left' | 'right' | 'below' | 'above';
  initialWidth?: number;
  initialHeight?: number;
}

export const WORKSPACE_PANELS: readonly WorkspacePanelDescriptor[] = [
  {
    id: 'viewport-main',
    component: 'viewport',
    title: 'Viewport',
    description: 'Interactive 3D scene viewport with Vulkan cutout and debug views',
    category: 'Scene',
    defaultParams: { viewportId: 'main' },
    preferredAnchorPanelIds: ['material-editor', 'rdg-graph'],
    preferredDirection: 'within',
  },
  {
    id: 'hierarchy',
    component: 'hierarchy',
    title: 'Hierarchy',
    description: 'Scene entity tree and selection browser',
    category: 'Scene',
    preferredAnchorPanelIds: ['viewport-main', 'material-editor', 'rdg-graph'],
    preferredDirection: 'left',
    initialWidth: 250,
  },
  {
    id: 'inspector',
    component: 'inspector',
    title: 'Inspector',
    description: 'Schema-driven component property inspector',
    category: 'Scene',
    preferredAnchorPanelIds: ['renderer', 'history', 'viewport-main'],
    preferredDirection: 'right',
    initialWidth: 320,
  },
  {
    id: 'material-editor',
    component: 'material',
    title: 'Material Editor',
    description: 'Node-based Violet HLSL material graph editor and WebGL2 preview',
    category: 'Shader & Render',
    preferredAnchorPanelIds: ['viewport-main', 'rdg-graph'],
    preferredDirection: 'within',
  },
  {
    id: 'rdg-graph',
    component: 'rdg',
    title: 'RDG Graph',
    description: 'Render Dependency Graph DAG visualizer and resource lifetime timeline',
    category: 'Shader & Render',
    preferredAnchorPanelIds: ['viewport-main', 'material-editor'],
    preferredDirection: 'within',
  },
  {
    id: 'struct-layout',
    component: 'structLayout',
    title: 'Struct Layout',
    description: 'HLSL / C++ constant buffer byte-offset, padding & ABI mismatch inspector',
    category: 'Shader & Render',
    preferredAnchorPanelIds: ['inspector', 'material-editor', 'viewport-main'],
    preferredDirection: 'within',
    initialWidth: 380,
  },
  {
    id: 'renderer',
    component: 'renderer',
    title: 'Renderer',
    description: 'Active renderer pipeline and render feature toggles',
    category: 'Shader & Render',
    preferredAnchorPanelIds: ['inspector', 'history', 'viewport-main'],
    preferredDirection: 'within',
    initialWidth: 320,
  },
  {
    id: 'profiler',
    component: 'profiler',
    title: 'GPU Profiler',
    description: 'Real-time Canvas 2D frame timeline, flamegraph, and spike comparison',
    category: 'Diagnostics',
    preferredAnchorPanelIds: ['console', 'viewport-main', 'rdg-graph'],
    preferredDirection: 'right',
    initialHeight: 240,
  },
  {
    id: 'console',
    component: 'console',
    title: 'Console',
    description: 'Filterable engine and editor log stream',
    category: 'Diagnostics',
    preferredAnchorPanelIds: ['viewport-main', 'material-editor', 'rdg-graph'],
    preferredDirection: 'below',
    initialHeight: 220,
  },
  {
    id: 'history',
    component: 'history',
    title: 'History',
    description: 'Local Undo/Redo action stack with jump-to-state timeline',
    category: 'Workflow',
    preferredAnchorPanelIds: ['inspector', 'renderer', 'viewport-main'],
    preferredDirection: 'within',
    initialWidth: 300,
  },
] as const;

export const WORKSPACE_PANEL_MAP: Readonly<Record<WorkspacePanelId, WorkspacePanelDescriptor>> =
  Object.fromEntries(WORKSPACE_PANELS.map((panel) => [panel.id, panel])) as Record<
    WorkspacePanelId,
    WorkspacePanelDescriptor
  >;

export type LayoutPresetId = 'default' | 'material' | 'debug';

export interface WorkspaceLayoutPreset {
  id: LayoutPresetId;
  name: string;
  shortLabel: string;
  description: string;
  panelIds: readonly WorkspacePanelId[];
  activePanelId: WorkspacePanelId;
  apply: (api: DockviewApi) => void;
}

function buildDefaultSceneLayout(api: DockviewApi): void {
  api.clear();

  const viewport = api.addPanel({
    id: 'viewport-main',
    component: 'viewport',
    title: 'Viewport',
    params: { viewportId: 'main' },
  });

  api.addPanel({
    id: 'material-editor',
    component: 'material',
    title: 'Material Editor',
    position: { referencePanel: viewport, direction: 'within' },
  });

  api.addPanel({
    id: 'rdg-graph',
    component: 'rdg',
    title: 'RDG Graph',
    position: { referencePanel: viewport, direction: 'within' },
  });

  api.addPanel({
    id: 'hierarchy',
    component: 'hierarchy',
    title: 'Hierarchy',
    position: { referencePanel: viewport, direction: 'left' },
    initialWidth: 250,
  });

  const inspector = api.addPanel({
    id: 'inspector',
    component: 'inspector',
    title: 'Inspector',
    position: { referencePanel: viewport, direction: 'right' },
    initialWidth: 320,
  });

  api.addPanel({
    id: 'renderer',
    component: 'renderer',
    title: 'Renderer',
    position: { referencePanel: inspector, direction: 'within' },
  });

  api.addPanel({
    id: 'history',
    component: 'history',
    title: 'History',
    position: { referencePanel: inspector, direction: 'within' },
  });

  const consolePanel = api.addPanel({
    id: 'console',
    component: 'console',
    title: 'Console',
    position: { referencePanel: viewport, direction: 'below' },
    initialHeight: 220,
  });

  api.addPanel({
    id: 'profiler',
    component: 'profiler',
    title: 'GPU Profiler',
    position: { referencePanel: consolePanel, direction: 'right' },
  });

  inspector.api.setActive();
  viewport.api.setActive();
}

function buildMaterialAuthoringLayout(api: DockviewApi): void {
  api.clear();

  const material = api.addPanel({
    id: 'material-editor',
    component: 'material',
    title: 'Material Editor',
  });

  const viewport = api.addPanel({
    id: 'viewport-main',
    component: 'viewport',
    title: 'Viewport',
    params: { viewportId: 'main' },
    position: { referencePanel: material, direction: 'right' },
    initialWidth: 420,
  });

  const inspector = api.addPanel({
    id: 'inspector',
    component: 'inspector',
    title: 'Inspector',
    position: { referencePanel: viewport, direction: 'below' },
    initialHeight: 280,
  });

  api.addPanel({
    id: 'struct-layout',
    component: 'structLayout',
    title: 'Struct Layout',
    position: { referencePanel: inspector, direction: 'within' },
  });

  api.addPanel({
    id: 'history',
    component: 'history',
    title: 'History',
    position: { referencePanel: inspector, direction: 'within' },
  });

  api.addPanel({
    id: 'console',
    component: 'console',
    title: 'Console',
    position: { referencePanel: material, direction: 'below' },
    initialHeight: 170,
  });

  inspector.api.setActive();
  material.api.setActive();
}

function buildRenderDebugLayout(api: DockviewApi): void {
  api.clear();

  const rdg = api.addPanel({
    id: 'rdg-graph',
    component: 'rdg',
    title: 'RDG Graph',
  });

  api.addPanel({
    id: 'viewport-main',
    component: 'viewport',
    title: 'Viewport',
    params: { viewportId: 'main' },
    position: { referencePanel: rdg, direction: 'within' },
  });

  const renderer = api.addPanel({
    id: 'renderer',
    component: 'renderer',
    title: 'Renderer',
    position: { referencePanel: rdg, direction: 'right' },
    initialWidth: 320,
  });

  api.addPanel({
    id: 'history',
    component: 'history',
    title: 'History',
    position: { referencePanel: renderer, direction: 'within' },
  });

  const profiler = api.addPanel({
    id: 'profiler',
    component: 'profiler',
    title: 'GPU Profiler',
    position: { referencePanel: rdg, direction: 'below' },
    initialHeight: 280,
  });

  api.addPanel({
    id: 'console',
    component: 'console',
    title: 'Console',
    position: { referencePanel: profiler, direction: 'right' },
    initialWidth: 360,
  });

  renderer.api.setActive();
  rdg.api.setActive();
}

export const WORKSPACE_LAYOUT_PRESETS: readonly WorkspaceLayoutPreset[] = [
  {
    id: 'default',
    name: 'Default Scene',
    shortLabel: 'Default Scene',
    description: 'Balanced scene workspace with Viewport, Hierarchy, Inspector, Console & Profiler',
    panelIds: [
      'viewport-main',
      'material-editor',
      'rdg-graph',
      'hierarchy',
      'inspector',
      'renderer',
      'history',
      'console',
      'profiler',
    ],
    activePanelId: 'viewport-main',
    apply: buildDefaultSceneLayout,
  },
  {
    id: 'material',
    name: 'Material Authoring',
    shortLabel: 'Material Authoring',
    description: 'Expanded Material Graph Editor paired with Viewport, Inspector, Struct Layout & History',
    panelIds: ['material-editor', 'viewport-main', 'inspector', 'struct-layout', 'history', 'console'],
    activePanelId: 'material-editor',
    apply: buildMaterialAuthoringLayout,
  },
  {
    id: 'debug',
    name: 'Render Graph & Profiling',
    shortLabel: 'Render & Profiling',
    description: 'RDG Graph DAG, GPU Profiler flamegraph, Renderer controls & Console',
    panelIds: ['rdg-graph', 'viewport-main', 'renderer', 'history', 'profiler', 'console'],
    activePanelId: 'rdg-graph',
    apply: buildRenderDebugLayout,
  },
] as const;

export function isLayoutPresetId(value: string | null | undefined): value is LayoutPresetId {
  return value === 'default' || value === 'material' || value === 'debug';
}

export function getWorkspaceLayoutPreset(presetId: LayoutPresetId): WorkspaceLayoutPreset {
  const found = WORKSPACE_LAYOUT_PRESETS.find((preset) => preset.id === presetId);
  return found ?? WORKSPACE_LAYOUT_PRESETS[0];
}

export function applyWorkspaceLayoutPreset(api: DockviewApi, presetId: LayoutPresetId): void {
  const preset = getWorkspaceLayoutPreset(presetId);
  preset.apply(api);
}

/**
 * Opens a workspace panel if closed, or focuses its existing Dockview tab.
 * Uses the panel descriptor's preferred anchor panels to pick a natural dock slot.
 */
export function openOrFocusWorkspacePanel(api: DockviewApi, panelId: WorkspacePanelId): boolean {
  const existing = api.getPanel(panelId);
  if (existing) {
    existing.api.setActive();
    return true;
  }

  const descriptor = WORKSPACE_PANEL_MAP[panelId];
  if (!descriptor) {
    return false;
  }

  let anchorPanel = undefined;
  for (const anchorId of descriptor.preferredAnchorPanelIds) {
    const candidate = api.getPanel(anchorId);
    if (candidate) {
      anchorPanel = candidate;
      break;
    }
  }

  const panel = api.addPanel({
    id: descriptor.id,
    component: descriptor.component,
    title: descriptor.title,
    params: descriptor.defaultParams,
    position: anchorPanel
      ? { referencePanel: anchorPanel, direction: descriptor.preferredDirection }
      : undefined,
    initialWidth: descriptor.initialWidth,
    initialHeight: descriptor.initialHeight,
  });

  panel.api.setActive();
  return true;
}

export function getOpenWorkspacePanelIds(api: DockviewApi | null): Set<string> {
  if (!api) {
    return new Set();
  }
  return new Set(api.panels.map((panel) => panel.id));
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadActiveLayoutPreset(storage?: Storage): LayoutPresetId {
  const target = resolveStorage(storage);
  if (!target) {
    return 'default';
  }
  try {
    const raw = target.getItem(ACTIVE_PRESET_STORAGE_KEY);
    return isLayoutPresetId(raw) ? raw : 'default';
  } catch {
    return 'default';
  }
}

export function saveActiveLayoutPreset(presetId: LayoutPresetId, storage?: Storage): boolean {
  const target = resolveStorage(storage);
  if (!target) {
    return false;
  }
  try {
    target.setItem(ACTIVE_PRESET_STORAGE_KEY, presetId);
    return true;
  } catch {
    return false;
  }
}

export function loadDockviewLayout(storage?: Storage): unknown | null {
  const target = resolveStorage(storage);
  if (!target) {
    return null;
  }
  try {
    const raw = target.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as unknown;
  } catch {
    try {
      target.removeItem(LAYOUT_STORAGE_KEY);
    } catch {
      // Ignore cleanup errors.
    }
    return null;
  }
}

export function saveDockviewLayout(layoutJson: unknown, storage?: Storage): boolean {
  const target = resolveStorage(storage);
  if (!target) {
    return false;
  }
  try {
    target.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutJson));
    return true;
  } catch {
    return false;
  }
}

export function clearDockviewLayout(storage?: Storage): void {
  const target = resolveStorage(storage);
  if (!target) {
    return;
  }
  try {
    target.removeItem(LAYOUT_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
