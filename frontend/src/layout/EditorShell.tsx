import React, { useCallback, useEffect, useRef } from 'react';
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from 'dockview';
import { LayoutGrid, Layers, Redo2, RotateCcw, Undo2, Wifi, WifiOff } from 'lucide-react';
import { ConsolePanel } from '@/panels/ConsolePanel';
import { HierarchyPanel } from '@/panels/HierarchyPanel';
import { InspectorPanel } from '@/panels/InspectorPanel';
import { MaterialEditorPanel } from '@/panels/MaterialEditorPanel';
import { ProfilerPanel } from '@/panels/ProfilerPanel';
import { RdgGraphPanel } from '@/panels/RdgGraphPanel';
import { RendererPanel } from '@/panels/RendererPanel';
import { ViewportPanel } from '@/panels/ViewportPanel';
import { useEditorStore } from '@/stores/editorStore';

const LAYOUT_STORAGE_KEY = 'violet-editor.dockview.layout.v2';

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
  console: () => <ConsolePanel />,
};

function buildDefaultLayout(api: DockviewApi): void {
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

  viewport.api.setActive();
}

export const EditorShell: React.FC = () => {
  const dockApiRef = useRef<DockviewApi | null>(null);

  const initialize = useEditorStore((s) => s.initialize);
  const mode = useEditorStore((s) => s.mode);
  const connected = useEditorStore((s) => s.connected);
  const latestFrame = useEditorStore((s) => s.latestProfilerFrame);
  const rendererState = useEditorStore((s) => s.rendererState);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const handleReady = useCallback((event: DockviewReadyEvent) => {
    dockApiRef.current = event.api;

    const saved = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    let restored = false;
    if (saved) {
      try {
        event.api.fromJSON(JSON.parse(saved));
        restored = true;
      } catch {
        window.localStorage.removeItem(LAYOUT_STORAGE_KEY);
      }
    }

    if (!restored) {
      buildDefaultLayout(event.api);
    }

    event.api.onDidLayoutChange(() => {
      try {
        window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(event.api.toJSON()));
      } catch {
        // Ignore storage quota errors.
      }
    });
  }, []);

  const handleResetLayout = () => {
    window.localStorage.removeItem(LAYOUT_STORAGE_KEY);
    if (dockApiRef.current) {
      buildDefaultLayout(dockApiRef.current);
    }
  };

  const handleOpenMaterialEditor = () => {
    const api = dockApiRef.current;
    if (!api) return;
    const existing = api.getPanel('material-editor');
    if (existing) {
      existing.api.setActive();
      return;
    }
    const viewport = api.getPanel('viewport-main');
    const panel = api.addPanel({
      id: 'material-editor',
      component: 'material',
      title: 'Material Editor',
      position: viewport ? { referencePanel: viewport, direction: 'within' } : undefined,
    });
    panel.api.setActive();
  };

  return (
    <div className="flex flex-col w-screen h-screen bg-transparent overflow-hidden">
      {/* Top Toolbar */}
      <header className="flex items-center justify-between h-9 px-3 bg-[#141418] border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 font-semibold text-xs text-zinc-100">
            <span className="w-2.5 h-2.5 rounded-sm bg-violet-500 inline-block" />
            Violet Editor
          </div>

          <div className="h-4 w-px bg-zinc-800" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void undo()}
              title="Undo"
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void redo()}
              title="Redo"
              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleOpenMaterialEditor}
              title="Open or Focus Material Graph Editor"
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-zinc-800 text-[11px] text-violet-300 hover:text-violet-200 cursor-pointer"
            >
              <Layers className="w-3 h-3" />
              Material Graph
            </button>
            <button
              type="button"
              onClick={handleResetLayout}
              title="Reset Dockview Layout"
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Layout
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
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
            Dockview Workspace
          </span>
          <span>
            Renderer:{' '}
            <strong className="text-zinc-200">
              {rendererState?.activeRenderer === 'path_tracing' ? 'Path Tracing' : 'Deferred'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          {latestFrame && (
            <>
              <span>Frame #{latestFrame.frameIndex}</span>
              <span className="text-emerald-400">{latestFrame.fps.toFixed(1)} FPS</span>
              <span className="text-violet-300">{latestFrame.frameTimeMs.toFixed(2)} ms</span>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};
