import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
  type SerializedDockview,
} from 'dockview';
import {
  AppWindow,
  Check,
  ChevronDown,
  Command,
  LayoutGrid,
  LayoutTemplate,
  Redo2,
  RotateCcw,
  Undo2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  createBuiltinCommands,
  getViewportDebugModeLabel,
} from '@/commands/builtinCommands';
import { CommandRegistry } from '@/commands/commandRegistry';
import { useHistoryStore } from '@/commands/historyStore';
import {
  WORKSPACE_LAYOUT_PRESETS,
  WORKSPACE_PANELS,
  applyWorkspaceLayoutPreset,
  clearDockviewLayout,
  getOpenWorkspacePanelIds,
  getWorkspaceLayoutPreset,
  loadActiveLayoutPreset,
  loadDockviewLayout,
  openOrFocusWorkspacePanel,
  saveActiveLayoutPreset,
  saveDockviewLayout,
  type LayoutPresetId,
  type WorkspacePanelId,
} from '@/commands/layoutPresets';
import { isEscapeShortcut, isPaletteToggleShortcut } from '@/commands/shortcuts';
import { CommandPalette } from '@/layout/CommandPalette';
import { ConsolePanel } from '@/panels/ConsolePanel';
import { HierarchyPanel } from '@/panels/HierarchyPanel';
import { HistoryPanel } from '@/panels/HistoryPanel';
import { InspectorPanel } from '@/panels/InspectorPanel';
import { MaterialEditorPanel } from '@/panels/MaterialEditorPanel';
import { ProfilerPanel } from '@/panels/ProfilerPanel';
import { ProfilerFooterBadge } from '@/panels/profiler/ProfilerHudBadge';
import { RdgGraphPanel } from '@/panels/RdgGraphPanel';
import { RendererPanel } from '@/panels/RendererPanel';
import { StructLayoutPanel } from '@/panels/StructLayoutPanel';
import { ViewportPanel } from '@/panels/ViewportPanel';
import type { RendererKind, ViewportDebugMode } from '@/protocol/types';
import { useEditorStore } from '@/stores/editorStore';

const PANEL_COMPONENTS: Record<string, React.FC<IDockviewPanelProps>> = {
  viewport: (props) => (
    <ViewportPanel viewportId={(props.params?.viewportId as string | undefined) ?? 'main'} />
  ),
  material: () => <MaterialEditorPanel />,
  hierarchy: () => <HierarchyPanel />,
  inspector: () => <InspectorPanel />,
  renderer: () => <RendererPanel />,
  profiler: () => <ProfilerPanel />,
  rdg: () => <RdgGraphPanel />,
  structLayout: () => <StructLayoutPanel />,
  console: () => <ConsolePanel />,
  history: () => <HistoryPanel />,
};

type ToolbarDropdown = 'layout' | 'window' | null;

function safeCaptureLayout(api: DockviewApi | null): SerializedDockview | null {
  if (!api) {
    return null;
  }
  try {
    // WHY: Deep-clone serialized Dockview state so subsequent fromJSON calls cannot
    // mutate layout snapshots retained inside UndoHistoryStack entries.
    return JSON.parse(JSON.stringify(api.toJSON())) as SerializedDockview;
  } catch {
    return null;
  }
}

export const EditorShell: React.FC = () => {
  const dockApiRef = useRef<DockviewApi | null>(null);
  const dockDisposablesRef = useRef<Array<{ dispose: () => void }>>([]);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const [activePreset, setActivePreset] = useState<LayoutPresetId>(() => loadActiveLayoutPreset());
  const activePresetRef = useRef<LayoutPresetId>(activePreset);
  activePresetRef.current = activePreset;

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<ToolbarDropdown>(null);
  const [openPanelIds, setOpenPanelIds] = useState<Set<string>>(() => new Set());

  const commandRegistry = useMemo(() => new CommandRegistry(), []);

  const initialize = useEditorStore((s) => s.initialize);
  const mode = useEditorStore((s) => s.mode);
  const connected = useEditorStore((s) => s.connected);
  const rendererState = useEditorStore((s) => s.rendererState);

  const canUndoLocal = useHistoryStore((s) => s.canUndo);
  const canRedoLocal = useHistoryStore((s) => s.canRedo);
  const undoLabel = useHistoryStore((s) => s.undoLabel);
  const redoLabel = useHistoryStore((s) => s.redoLabel);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    return () => {
      for (const disposable of dockDisposablesRef.current) {
        disposable.dispose();
      }
      dockDisposablesRef.current = [];
    };
  }, []);

  // Close toolbar dropdowns when clicking outside.
  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        event.target instanceof Node &&
        !menuContainerRef.current.contains(event.target)
      ) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [openMenu]);

  const syncOpenPanels = useCallback((api: DockviewApi | null) => {
    setOpenPanelIds(getOpenWorkspacePanelIds(api));
  }, []);

  const applyPresetImmediate = useCallback(
    (presetId: LayoutPresetId) => {
      const api = dockApiRef.current;
      setActivePreset(presetId);
      activePresetRef.current = presetId;
      saveActiveLayoutPreset(presetId);

      if (!api) {
        return;
      }
      applyWorkspaceLayoutPreset(api, presetId);
      const snapshot = safeCaptureLayout(api);
      if (snapshot) {
        saveDockviewLayout(snapshot);
      }
      syncOpenPanels(api);
    },
    [syncOpenPanels],
  );

  const restoreLayoutImmediate = useCallback(
    (layoutSnapshot: SerializedDockview | null, fallbackPresetId: LayoutPresetId) => {
      const api = dockApiRef.current;
      setActivePreset(fallbackPresetId);
      activePresetRef.current = fallbackPresetId;
      saveActiveLayoutPreset(fallbackPresetId);

      if (!api) {
        return;
      }

      let restored = false;
      if (layoutSnapshot) {
        try {
          api.fromJSON(layoutSnapshot);
          restored = true;
        } catch {
          restored = false;
        }
      }

      if (!restored) {
        applyWorkspaceLayoutPreset(api, fallbackPresetId);
      }

      const nextSnapshot = safeCaptureLayout(api);
      if (nextSnapshot) {
        saveDockviewLayout(nextSnapshot);
      }
      syncOpenPanels(api);
    },
    [syncOpenPanels],
  );

  const handleSelectPreset = useCallback(
    (targetPresetId: LayoutPresetId) => {
      setOpenMenu(null);
      const prevPresetId = activePresetRef.current;
      const prevLayout = safeCaptureLayout(dockApiRef.current);
      const prevName = getWorkspaceLayoutPreset(prevPresetId).name;
      const nextName = getWorkspaceLayoutPreset(targetPresetId).name;

      void useHistoryStore.getState().executeCommand({
        label: `Switch Layout: ${nextName}`,
        category: 'Workspace',
        detail: `${prevName} → ${nextName}`,
        execute: () => applyPresetImmediate(targetPresetId),
        undo: () => restoreLayoutImmediate(prevLayout, prevPresetId),
      });
    },
    [applyPresetImmediate, restoreLayoutImmediate],
  );

  const handleResetLayout = useCallback(() => {
    setOpenMenu(null);
    const currentPresetId = activePresetRef.current;
    const prevLayout = safeCaptureLayout(dockApiRef.current);
    const presetName = getWorkspaceLayoutPreset(currentPresetId).name;

    void useHistoryStore.getState().executeCommand({
      label: `Reset Layout: ${presetName}`,
      category: 'Workspace',
      detail: 'Restore preset default panel arrangement',
      execute: () => {
        clearDockviewLayout();
        applyPresetImmediate(currentPresetId);
      },
      undo: () => restoreLayoutImmediate(prevLayout, currentPresetId),
    });
  }, [applyPresetImmediate, restoreLayoutImmediate]);

  const handleOpenPanel = useCallback(
    (panelId: WorkspacePanelId) => {
      setOpenMenu(null);
      const api = dockApiRef.current;
      if (!api) {
        return;
      }
      openOrFocusWorkspacePanel(api, panelId);
      syncOpenPanels(api);
    },
    [syncOpenPanels],
  );

  const handleSetViewportDebugMode = useCallback((nextMode: ViewportDebugMode) => {
    const store = useEditorStore.getState();
    const prevMode: ViewportDebugMode = store.viewportDebugModes.main ?? 'final';
    if (prevMode === nextMode) {
      return;
    }

    const prevLabel = getViewportDebugModeLabel(prevMode);
    const nextLabel = getViewportDebugModeLabel(nextMode);

    void useHistoryStore.getState().executeCommand({
      label: `Viewport Debug: ${nextLabel}`,
      category: 'Viewport',
      detail: `${prevLabel} → ${nextLabel}`,
      execute: () => {
        useEditorStore.getState().setViewportDebugMode('main', nextMode);
      },
      undo: () => {
        useEditorStore.getState().setViewportDebugMode('main', prevMode);
      },
    });
  }, []);

  const handleSetActiveRenderer = useCallback(async (nextRenderer: RendererKind) => {
    const store = useEditorStore.getState();
    const prevRenderer: RendererKind = store.rendererState?.activeRenderer ?? 'deferred';
    if (prevRenderer === nextRenderer) {
      return;
    }
    if (nextRenderer === 'path_tracing' && store.rendererState?.pathTracingAvailable === false) {
      return;
    }

    const formatName = (kind: RendererKind) =>
      kind === 'path_tracing' ? 'Path Tracing' : 'Deferred';

    await useHistoryStore.getState().executeCommand({
      label: `Active Renderer: ${formatName(nextRenderer)}`,
      category: 'Renderer',
      detail: `${formatName(prevRenderer)} → ${formatName(nextRenderer)}`,
      execute: async () => {
        await useEditorStore.getState().setActiveRenderer(nextRenderer);
      },
      undo: async () => {
        await useEditorStore.getState().setActiveRenderer(prevRenderer);
      },
    });
  }, []);

  const handleToggleActiveRenderer = useCallback(async () => {
    const state = useEditorStore.getState().rendererState;
    const current: RendererKind = state?.activeRenderer ?? 'deferred';
    const next: RendererKind = current === 'deferred' ? 'path_tracing' : 'deferred';
    if (next === 'path_tracing' && state?.pathTracingAvailable === false) {
      return;
    }
    await handleSetActiveRenderer(next);
  }, [handleSetActiveRenderer]);

  const handleUndo = useCallback(async () => {
    const editorStore = useEditorStore.getState();
    const historyStore = useHistoryStore.getState();

    if (editorStore.mode === 'mock' && historyStore.canUndo) {
      await historyStore.undo();
    }
    await editorStore.undo();
  }, []);

  const handleRedo = useCallback(async () => {
    const editorStore = useEditorStore.getState();
    const historyStore = useHistoryStore.getState();

    if (editorStore.mode === 'mock' && historyStore.canRedo) {
      await historyStore.redo();
    }
    await editorStore.redo();
  }, []);

  // Register built-in commands on the stable CommandRegistry instance.
  useEffect(() => {
    const commands = createBuiltinCommands({
      openPanel: handleOpenPanel,
      applyLayoutPreset: handleSelectPreset,
      resetLayout: handleResetLayout,
      setViewportDebugMode: handleSetViewportDebugMode,
      toggleActiveRenderer: handleToggleActiveRenderer,
      setActiveRenderer: handleSetActiveRenderer,
      isPathTracingAvailable: () =>
        useEditorStore.getState().rendererState?.pathTracingAvailable ?? true,
      undo: handleUndo,
      redo: handleRedo,
      clearConsoleLogs: () => useEditorStore.getState().clearLogs(),
      refreshRdgGraph: () => useEditorStore.getState().refreshRdgGraph(),
      toggleProfilerPaused: () => {
        const current = useEditorStore.getState().profilerPaused;
        useEditorStore.getState().setProfilerPaused(!current);
      },
    });

    return commandRegistry.registerMany(commands);
  }, [
    commandRegistry,
    handleOpenPanel,
    handleRedo,
    handleResetLayout,
    handleSelectPreset,
    handleSetActiveRenderer,
    handleSetViewportDebugMode,
    handleToggleActiveRenderer,
    handleUndo,
  ]);

  // Global keyboard shortcut dispatcher.
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      // Allow Ctrl+K / Ctrl+Shift+P to open or toggle Command Palette even from text inputs.
      if (isPaletteToggleShortcut(event)) {
        event.preventDefault();
        setOpenMenu(null);
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (paletteOpen) {
        if (isEscapeShortcut(event)) {
          event.preventDefault();
          setPaletteOpen(false);
        }
        return;
      }

      if (openMenu !== null && isEscapeShortcut(event)) {
        event.preventDefault();
        setOpenMenu(null);
        return;
      }

      // WHY: Listening on window in the bubble phase after React's synthetic handlers
      // lets panel-local key handlers (e.g. MaterialEditorPanel graph Undo/Redo on Ctrl+Z)
      // claim shortcuts via event.preventDefault() without double-firing global Undo/Redo.
      const matched = commandRegistry.findByShortcut(event, { acceptMetaAsCtrl: true });
      if (matched) {
        event.preventDefault();
        void commandRegistry.execute(matched.id);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, false);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown, false);
  }, [commandRegistry, openMenu, paletteOpen]);

  const handleReady = useCallback(
    (event: DockviewReadyEvent) => {
      dockApiRef.current = event.api;

      const saved = loadDockviewLayout();
      let restored = false;
      if (saved) {
        try {
          event.api.fromJSON(saved as SerializedDockview);
          restored = true;
        } catch {
          clearDockviewLayout();
        }
      }

      if (!restored) {
        applyWorkspaceLayoutPreset(event.api, activePresetRef.current);
      }

      syncOpenPanels(event.api);

      for (const disposable of dockDisposablesRef.current) {
        disposable.dispose();
      }
      dockDisposablesRef.current = [
        event.api.onDidLayoutChange(() => {
          const snapshot = safeCaptureLayout(event.api);
          if (snapshot) {
            saveDockviewLayout(snapshot);
          }
          syncOpenPanels(event.api);
        }),
        event.api.onDidAddPanel(() => syncOpenPanels(event.api)),
        event.api.onDidRemovePanel(() => syncOpenPanels(event.api)),
      ];
    },
    [syncOpenPanels],
  );

  const activePresetMeta = getWorkspaceLayoutPreset(activePreset);
  const undoDisabled = mode === 'mock' && !canUndoLocal;
  const redoDisabled = mode === 'mock' && !canRedoLocal;

  return (
    <div className="flex flex-col w-screen h-screen bg-transparent overflow-hidden">
      {/* Top Toolbar */}
      <header className="flex items-center justify-between h-9 px-3 bg-[#141418] border-b border-zinc-800 shrink-0 select-none">
        <div ref={menuContainerRef} className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-xs text-zinc-100 shrink-0">
            <span className="w-2.5 h-2.5 rounded-sm bg-violet-500 inline-block" />
            Violet Editor
          </div>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleUndo()}
              disabled={undoDisabled}
              title={
                undoLabel
                  ? `Undo: ${undoLabel} (Ctrl+Z)`
                  : mode === 'mock'
                    ? 'Undo (Ctrl+Z)'
                    : 'Undo Engine Action (Ctrl+Z)'
              }
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleRedo()}
              disabled={redoDisabled}
              title={
                redoLabel
                  ? `Redo: ${redoLabel} (Ctrl+Shift+Z)`
                  : mode === 'mock'
                    ? 'Redo (Ctrl+Shift+Z)'
                    : 'Redo Engine Action (Ctrl+Shift+Z)'
              }
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          {/* Layout Preset Dropdown */}
          <div className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'layout'}
              onClick={() => setOpenMenu((prev) => (prev === 'layout' ? null : 'layout'))}
              title="Switch Workspace Layout Preset"
              className={`flex items-center gap-1.5 h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors ${
                openMenu === 'layout'
                  ? 'bg-zinc-800 border-violet-500/60 text-zinc-100'
                  : 'bg-[#1a1a21] border-zinc-700/70 text-zinc-300 hover:text-zinc-100 hover:border-zinc-600'
              }`}
            >
              <LayoutTemplate className="w-3 h-3 text-violet-400" />
              <span>{activePresetMeta.shortLabel}</span>
              <ChevronDown className="w-3 h-3 text-zinc-500" />
            </button>

            {openMenu === 'layout' && (
              <div
                role="menu"
                aria-label="Workspace Layout Presets"
                className="absolute left-0 top-full mt-1 w-72 rounded-md bg-[#18181f] border border-zinc-700/90 shadow-xl py-1 z-40"
              >
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Workspace Presets
                </div>
                {WORKSPACE_LAYOUT_PRESETS.map((preset) => {
                  const selected = preset.id === activePreset;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`w-full text-left flex items-start gap-2 px-2.5 py-1.5 hover:bg-zinc-800/80 cursor-pointer ${
                        selected ? 'text-violet-200 bg-violet-600/15' : 'text-zinc-300'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 mt-0.5 flex items-center justify-center shrink-0">
                        {selected && <Check className="w-3.5 h-3.5 text-violet-400" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium">{preset.name}</div>
                        <div className="text-[10px] text-zinc-500 leading-snug mt-0.5">
                          {preset.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
                <div className="my-1 border-t border-zinc-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleResetLayout}
                  className="w-full text-left flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                  Reset Active Layout ({activePresetMeta.shortLabel})
                </button>
              </div>
            )}
          </div>

          {/* Window (Panels) Dropdown */}
          <div className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'window'}
              onClick={() => setOpenMenu((prev) => (prev === 'window' ? null : 'window'))}
              title="Open or Focus Workspace Panels"
              className={`flex items-center gap-1.5 h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors ${
                openMenu === 'window'
                  ? 'bg-zinc-800 border-violet-500/60 text-zinc-100'
                  : 'bg-[#1a1a21] border-zinc-700/70 text-zinc-300 hover:text-zinc-100 hover:border-zinc-600'
              }`}
            >
              <AppWindow className="w-3 h-3 text-sky-400" />
              <span>Window</span>
              <span className="font-mono text-[10px] text-zinc-500">
                {openPanelIds.size}/{WORKSPACE_PANELS.length}
              </span>
              <ChevronDown className="w-3 h-3 text-zinc-500" />
            </button>

            {openMenu === 'window' && (
              <div
                role="menu"
                aria-label="Workspace Panels"
                className="absolute left-0 top-full mt-1 w-64 rounded-md bg-[#18181f] border border-zinc-700/90 shadow-xl py-1 z-40"
              >
                <div className="px-2.5 py-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  <span>Panels</span>
                  <span>Click to open / focus</span>
                </div>
                {WORKSPACE_PANELS.map((panel) => {
                  const isOpen = openPanelIds.has(panel.id);
                  return (
                    <button
                      key={panel.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={isOpen}
                      onClick={() => handleOpenPanel(panel.id)}
                      className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isOpen ? 'bg-emerald-400' : 'bg-zinc-700'
                          }`}
                        />
                        <span className="truncate">{panel.title}</span>
                      </div>
                      <span className="font-mono text-[9px] text-zinc-500 uppercase shrink-0">
                        {isOpen ? 'Open' : 'Reopen'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Command Palette Trigger */}
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              setPaletteOpen(true);
            }}
            title="Open Command Palette (Ctrl+K or Ctrl+Shift+P)"
            className="flex items-center gap-2 h-6 px-2.5 rounded bg-[#1a1a21] hover:bg-zinc-800 border border-zinc-700/70 hover:border-violet-500/50 text-[11px] text-zinc-400 hover:text-zinc-100 cursor-pointer transition-colors shrink-0"
          >
            <Command className="w-3 h-3 text-violet-400" />
            <span>Commands...</span>
            <kbd className="px-1 py-0.2 rounded bg-[#121216] border border-zinc-700/80 font-mono text-[9px] text-zinc-400">
              Ctrl+K
            </kbd>
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] shrink-0">
          <span
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase ${
              mode === 'mock'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                : 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
            }`}
          >
            {mode === 'mock' ? 'Mock Mode' : 'Live Engine'}
          </span>

          <span
            className={`flex items-center gap-1 font-mono ${
              connected ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {connected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
      </header>

      {/* Main Dockview Workspace */}
      <main className="flex-1 min-h-0 w-full">
        <DockviewReact
          className="dockview-theme-violet w-full h-full"
          components={PANEL_COMPONENTS}
          onReady={handleReady}
        />
      </main>

      {/* Bottom Status Bar */}
      <footer className="flex items-center justify-between h-6 px-3 bg-[#141418] border-t border-zinc-800 text-[11px] font-mono text-zinc-400 shrink-0">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-zinc-300">
            <LayoutGrid className="w-3 h-3 text-violet-400" />
            {activePresetMeta.name}
          </span>
          <span>
            Renderer:{' '}
            <strong className="text-zinc-200">
              {rendererState?.activeRenderer === 'path_tracing' ? 'Path Tracing' : 'Deferred'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <ProfilerFooterBadge />
        </div>
      </footer>

      <CommandPalette
        open={paletteOpen}
        registry={commandRegistry}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
};
