import type { RendererKind, ViewportDebugMode } from '@/protocol/types';
import type { EditorCommand } from './commandRegistry';
import {
  WORKSPACE_LAYOUT_PRESETS,
  WORKSPACE_PANELS,
  type LayoutPresetId,
  type WorkspacePanelId,
} from './layoutPresets';

export interface ViewportDebugModeOption {
  value: ViewportDebugMode;
  label: string;
  keywords: string[];
}

export const VIEWPORT_DEBUG_MODE_OPTIONS: readonly ViewportDebugModeOption[] = [
  { value: 'final', label: 'Lit (Final)', keywords: ['lit', 'shaded', 'beauty', 'default'] },
  { value: 'albedo', label: 'GBuffer: Albedo', keywords: ['gbuffer', 'basecolor', 'diffuse'] },
  { value: 'normal', label: 'GBuffer: Normal', keywords: ['gbuffer', 'normals', 'world'] },
  { value: 'roughness', label: 'GBuffer: Roughness', keywords: ['gbuffer', 'pbr', 'metallic'] },
  { value: 'visibility', label: 'Visibility Buffer', keywords: ['visbuffer', 'triangle', 'meshlet'] },
  { value: 'vsm_pages', label: 'VSM Pages', keywords: ['shadow', 'virtual shadow map', 'pages'] },
  { value: 'gtao', label: 'GTAO', keywords: ['ao', 'ambient occlusion', 'screen space'] },
  { value: 'wireframe', label: 'Wireframe', keywords: ['wire', 'mesh', 'topology', 'edges'] },
] as const;

export function getViewportDebugModeLabel(mode: ViewportDebugMode): string {
  return VIEWPORT_DEBUG_MODE_OPTIONS.find((item) => item.value === mode)?.label ?? mode;
}

export interface BuiltinCommandContext {
  openPanel: (panelId: WorkspacePanelId) => void;
  applyLayoutPreset: (presetId: LayoutPresetId) => void;
  resetLayout: () => void;
  setViewportDebugMode: (mode: ViewportDebugMode) => void;
  toggleActiveRenderer: () => void | Promise<void>;
  setActiveRenderer: (renderer: RendererKind) => void | Promise<void>;
  isPathTracingAvailable: () => boolean;
  undo: () => void | Promise<void>;
  redo: () => void | Promise<void>;
  clearConsoleLogs: () => void;
  refreshRdgGraph: () => void | Promise<void>;
  toggleProfilerPaused: () => void;
}

/**
 * Creates the full catalog of built-in Violet Editor commands for the Command Palette
 * and global shortcut engine. Dynamically includes every panel in `WORKSPACE_PANELS`
 * and every preset in `WORKSPACE_LAYOUT_PRESETS`.
 */
export function createBuiltinCommands(ctx: BuiltinCommandContext): EditorCommand[] {
  const panelCommands: EditorCommand[] = WORKSPACE_PANELS.map((panel) => ({
    id: `panel.open.${panel.id}`,
    title: `Open / Focus ${panel.title}`,
    category: 'View',
    description: panel.description,
    keywords: ['panel', 'window', 'tab', panel.component, panel.category.toLowerCase()],
    run: () => ctx.openPanel(panel.id),
  }));

  const presetCommands: EditorCommand[] = WORKSPACE_LAYOUT_PRESETS.map((preset) => ({
    id: `layout.preset.${preset.id}`,
    title: `Switch Layout: ${preset.name}`,
    category: 'Workspace',
    description: preset.description,
    keywords: ['layout', 'preset', 'workspace', 'dockview', preset.id],
    run: () => ctx.applyLayoutPreset(preset.id),
  }));

  const debugModeCommands: EditorCommand[] = VIEWPORT_DEBUG_MODE_OPTIONS.map((option) => ({
    id: `viewport.debug.${option.value}`,
    title: `Viewport Debug Mode: ${option.label}`,
    category: 'Viewport',
    description: `Switch main viewport visualization to ${option.label}`,
    keywords: ['debug', 'viewmode', 'viewport', option.value, ...option.keywords],
    run: () => ctx.setViewportDebugMode(option.value),
  }));

  const coreCommands: EditorCommand[] = [
    {
      id: 'layout.reset',
      title: 'Reset Workspace Layout',
      category: 'Workspace',
      description: 'Restore the active workspace preset to its default panel arrangement',
      keywords: ['reset', 'dockview', 'restore', 'layout'],
      run: () => ctx.resetLayout(),
    },
    {
      id: 'renderer.toggle',
      title: 'Toggle Active Renderer (Deferred / Path Tracing)',
      category: 'Renderer',
      description: 'Switch between Deferred Rasterizer and Path Tracing pipelines',
      keywords: ['deferred', 'path tracing', 'raytracing', 'pipeline', 'switch'],
      run: () => ctx.toggleActiveRenderer(),
    },
    {
      id: 'renderer.set.deferred',
      title: 'Use Deferred Renderer',
      category: 'Renderer',
      description: 'Switch active renderer to Rasterizer (Deferred)',
      keywords: ['rasterizer', 'deferred', 'pipeline'],
      run: () => ctx.setActiveRenderer('deferred'),
    },
    {
      id: 'renderer.set.path_tracing',
      title: 'Use Path Tracing Renderer',
      category: 'Renderer',
      description: 'Switch active renderer to hardware Path Tracing',
      keywords: ['path tracing', 'raytracing', 'pt', 'pipeline'],
      when: () => ctx.isPathTracingAvailable(),
      run: () => ctx.setActiveRenderer('path_tracing'),
    },
    {
      id: 'rdg.refresh',
      title: 'Refresh RDG Graph Snapshot',
      category: 'Renderer',
      description: 'Request a fresh Render Dependency Graph snapshot from transport',
      keywords: ['rdg', 'render graph', 'passes', 'reload'],
      run: () => ctx.refreshRdgGraph(),
    },
    {
      id: 'edit.undo',
      title: 'Undo',
      category: 'Edit',
      description: 'Revert the most recent reversible editor action',
      shortcut: 'Ctrl+Z',
      keywords: ['history', 'revert', 'back'],
      run: () => ctx.undo(),
    },
    {
      id: 'edit.redo',
      title: 'Redo',
      category: 'Edit',
      description: 'Re-apply the most recently undone editor action',
      shortcut: 'Ctrl+Shift+Z',
      alternateShortcuts: ['Ctrl+Y'],
      keywords: ['history', 'forward', 'repeat'],
      run: () => ctx.redo(),
    },
    {
      id: 'console.clear',
      title: 'Clear Console Logs',
      category: 'Debug',
      description: 'Remove all buffered entries from the Console panel',
      keywords: ['logs', 'console', 'clear', 'flush'],
      run: () => ctx.clearConsoleLogs(),
    },
    {
      id: 'profiler.togglePause',
      title: 'Toggle GPU Profiler Stream Pause',
      category: 'Debug',
      description: 'Pause or resume live GPU Profiler frame ingestion',
      keywords: ['profiler', 'pause', 'resume', 'freeze', 'flamegraph'],
      run: () => ctx.toggleProfilerPaused(),
    },
  ];

  return [...panelCommands, ...presetCommands, ...debugModeCommands, ...coreCommands];
}
