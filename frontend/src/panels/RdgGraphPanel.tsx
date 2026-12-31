import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import {
  AlertCircle,
  AlertTriangle,
  Download,
  FileJson,
  Flame,
  GanttChart,
  GitFork,
  LayoutGrid,
  Palette,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { RdgGraphSnapshot } from '@/protocol/types';
import {
  computeRdgHighlight,
  getHeatmapStyle,
  RDG_QUEUE_META,
  type RdgColorMode,
  type RdgSelection,
} from '@/rdg/analysis';
import { computeRdgLayout } from '@/rdg/layout';
import { computeResourceLifetimes } from '@/rdg/lifetime';
import {
  downloadRdgSnapshot,
  parseRdgSnapshotJson,
  type RdgValidationError,
} from '@/rdg/snapshotIo';
import { useEditorStore } from '@/stores/editorStore';
import { RdgGraphContext, type RdgGraphContextValue } from './rdg/RdgGraphContext';
import { RdgInspectorDrawer } from './rdg/RdgInspectorDrawer';
import { RdgLifetimeView } from './rdg/RdgLifetimeView';
import { RdgPassFlowNode } from './rdg/RdgPassFlowNode';
import {
  applyRdgAutoLayoutPositions,
  applyRdgEdgeChanges,
  applyRdgNodeChanges,
  buildRdgFlowEdges,
  syncRdgFlowNodes,
  type RdgFlowNodeType,
} from './rdg/rdgFlowState';

type RdgViewMode = 'graph' | 'lifetimes';

interface OfflineSnapshotState {
  filename: string;
  snapshot: RdgGraphSnapshot;
}

const NODE_TYPES: NodeTypes = {
  rdgPass: RdgPassFlowNode,
};

const EMPTY_SNAPSHOT: RdgGraphSnapshot = {
  passes: [],
  edges: [],
};

export const RdgGraphPanel: React.FC = () => {
  const liveGraph = useEditorStore((s) => s.rdgGraph);
  const transportMode = useEditorStore((s) => s.mode);
  const refreshRdgGraph = useEditorStore((s) => s.refreshRdgGraph);

  const [offline, setOffline] = useState<OfflineSnapshotState | null>(null);
  const [viewMode, setViewMode] = useState<RdgViewMode>('graph');
  const [colorMode, setColorMode] = useState<RdgColorMode>('queue');
  const [selection, setSelection] = useState<RdgSelection>({ kind: 'none' });
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [importError, setImportError] = useState<{
    filename: string;
    errors: RdgValidationError[];
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<RdgFlowNodeType, Edge> | null>(null);
  const prevPassSignatureRef = useRef<string>('');

  const activeSnapshot = offline?.snapshot ?? liveGraph ?? EMPTY_SNAPSHOT;

  const layout = useMemo(() => computeRdgLayout(activeSnapshot), [activeSnapshot]);
  const lifetimes = useMemo(
    () => computeResourceLifetimes(activeSnapshot, layout.topologicalOrder),
    [activeSnapshot, layout.topologicalOrder],
  );
  const highlight = useMemo(
    () => computeRdgHighlight(activeSnapshot, selection),
    [activeSnapshot, selection],
  );
  const criticalPathSet = useMemo(
    () => new Set(layout.criticalPathPassIds),
    [layout.criticalPathPassIds],
  );

  const [nodes, setNodes] = useState<RdgFlowNodeType[]>(() =>
    syncRdgFlowNodes(activeSnapshot, layout, [], true),
  );
  const [edges, setEdges] = useState<Edge[]>(() =>
    buildRdgFlowEdges(activeSnapshot, layout, highlight, colorMode),
  );

  // Sync ReactFlow nodes when the active snapshot updates, preserving `node.measured` (P-008).
  useEffect(() => {
    const topologySignature = `${activeSnapshot.passes.map((p) => p.id).join('|')}::${activeSnapshot.edges
      .map((e) => `${e.source}->${e.target}`)
      .join('|')}`;
    const topologyChanged = topologySignature !== prevPassSignatureRef.current;
    prevPassSignatureRef.current = topologySignature;

    setNodes((prev) => syncRdgFlowNodes(activeSnapshot, layout, prev, topologyChanged));

    if (topologyChanged) {
      setSelection({ kind: 'none' });
      window.requestAnimationFrame(() => {
        flowInstanceRef.current?.fitView({ padding: 0.16, duration: 180 });
      });
    }
  }, [activeSnapshot, layout]);

  // Update edge styling whenever highlight or color mode changes without touching `nodes`.
  useEffect(() => {
    setEdges(buildRdgFlowEdges(activeSnapshot, layout, highlight, colorMode));
  }, [activeSnapshot, layout, highlight, colorMode]);

  const contextValue = useMemo<RdgGraphContextValue>(
    () => ({
      colorMode,
      layout,
      highlight,
      criticalPathSet,
    }),
    [colorMode, layout, highlight, criticalPathSet],
  );

  const handleNodesChange = useCallback((changes: NodeChange<RdgFlowNodeType>[]) => {
    setNodes((prev) => applyRdgNodeChanges(changes, prev));
  }, []);

  const handleEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((prev) => applyRdgEdgeChanges(changes, prev));
  }, []);

  const handleAutoLayout = useCallback(() => {
    setNodes((prev) => applyRdgAutoLayoutPositions(prev, layout));
    window.requestAnimationFrame(() => {
      flowInstanceRef.current?.fitView({ padding: 0.16, duration: 220 });
    });
  }, [layout]);

  const handleNodeClick = useCallback((_event: React.MouseEvent, node: RdgFlowNodeType) => {
    setSelection((prev) =>
      prev.kind === 'pass' && prev.passId === node.id
        ? { kind: 'none' }
        : { kind: 'pass', passId: node.id },
    );
    setInspectorOpen(true);
  }, []);

  const handleEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    setSelection((prev) =>
      prev.kind === 'edge' && prev.edgeId === edge.id
        ? { kind: 'none' }
        : { kind: 'edge', edgeId: edge.id },
    );
    setInspectorOpen(true);
  }, []);

  const handlePaneClick = useCallback(() => {
    setSelection({ kind: 'none' });
  }, []);

  const handleSelectPass = useCallback((passId: string) => {
    setSelection({ kind: 'pass', passId });
    setInspectorOpen(true);
  }, []);

  const handleSelectResource = useCallback((resource: string) => {
    setSelection((prev) =>
      prev.kind === 'resource' && prev.resource === resource
        ? { kind: 'none' }
        : { kind: 'resource', resource },
    );
    setInspectorOpen(true);
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelection({ kind: 'none' });
  }, []);

  const importJsonText = useCallback((filename: string, rawText: string) => {
    const parsed = parseRdgSnapshotJson(rawText);
    if (!parsed.ok) {
      setImportError({ filename, errors: parsed.errors });
      return;
    }
    setImportError(null);
    setOffline({ filename, snapshot: parsed.snapshot });
    setSelection({ kind: 'none' });
  }, []);

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        importJsonText(file.name, text);
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Unable to read file.';
        setImportError({
          filename: file.name,
          errors: [{ path: '$', message: detail }],
        });
      }
    },
    [importJsonText],
  );

  const handleFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) {
        void handleImportFile(file);
      }
    },
    [handleImportFile],
  );

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setIsDragOver(true);
    }
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) {
      return;
    }
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragOver(false);
      const file = event.dataTransfer.files[0];
      if (file) {
        void handleImportFile(file);
      }
    },
    [handleImportFile],
  );

  const handleExport = useCallback(() => {
    const stem = offline?.filename ?? 'violet-rdg-snapshot';
    downloadRdgSnapshot(activeSnapshot, stem);
  }, [activeSnapshot, offline?.filename]);

  const handleBackToLive = useCallback(() => {
    setOffline(null);
    setImportError(null);
    setSelection({ kind: 'none' });
  }, []);

  const handleCapture = useCallback(() => {
    setOffline(null);
    setImportError(null);
    void refreshRdgGraph();
  }, [refreshRdgGraph]);

  const liveLabel = transportMode === 'live' ? 'Live' : 'Mock';

  return (
    <div
      className="relative flex flex-col w-full h-full bg-[#15151a] text-zinc-100 select-none"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Input for Offline RDG JSON Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Import RDG JSON snapshot"
      />

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d] shrink-0">
        {/* Left: View Switcher & Offline Status */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center rounded bg-[#111116] p-0.5 border border-zinc-800">
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                viewMode === 'graph'
                  ? 'bg-violet-600/30 text-violet-200 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <GitFork className="w-3 h-3" />
              DAG Graph
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lifetimes')}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                viewMode === 'lifetimes'
                  ? 'bg-violet-600/30 text-violet-200 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <GanttChart className="w-3 h-3" />
              Resource Lifetimes
            </button>
          </div>

          {viewMode === 'graph' && (
            <div className="flex items-center rounded bg-[#111116] p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => setColorMode('queue')}
                title="Color passes by hardware queue (Graphics / Compute / Transfer)"
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                  colorMode === 'queue'
                    ? 'bg-zinc-700/80 text-zinc-100 font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Palette className="w-3 h-3" />
                Queue
              </button>
              <button
                type="button"
                onClick={() => setColorMode('heatmap')}
                title="Color passes by GPU timing heatmap (% of frame time)"
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                  colorMode === 'heatmap'
                    ? 'bg-amber-500/25 text-amber-200 font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Flame className="w-3 h-3" />
                Heatmap
              </button>
            </div>
          )}

          {offline && (
            <div className="flex items-center gap-1.5">
              <span
                title={`Viewing offline snapshot: ${offline.filename}`}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono text-amber-200 max-w-[180px]"
              >
                <FileJson className="w-3 h-3 shrink-0" />
                <span className="truncate">Offline: {offline.filename}</span>
              </span>
              <button
                type="button"
                onClick={handleBackToLive}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10.5px] text-zinc-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Back to {liveLabel}
              </button>
            </div>
          )}

          {layout.hasCycles && (
            <span
              title={`Detected and broke ${layout.brokenEdgeIds.length} cyclic edge(s) for DAG layering.`}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-mono text-rose-300"
            >
              <AlertTriangle className="w-3 h-3" />
              {layout.brokenEdgeIds.length} cycle{layout.brokenEdgeIds.length === 1 ? '' : 's'} broken
            </span>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={handleAutoLayout}
              title="Reset pass positions to layered topological DAG layout"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
            >
              <LayoutGrid className="w-3 h-3" />
              Auto Layout
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import offline .rdg.json snapshot (or drag & drop onto panel)"
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={activeSnapshot.passes.length === 0}
            title="Export active RDG snapshot as .rdg.json"
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] text-zinc-200 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            Export
          </button>

          <button
            type="button"
            onClick={handleCapture}
            title={`Capture fresh RDG snapshot from ${liveLabel} transport`}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-violet-600 hover:bg-violet-500 text-[11px] text-white font-medium cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Capture
          </button>
        </div>
      </div>

      {/* Inline Validation Error Banner */}
      {importError && (
        <div
          role="alert"
          className="px-3 py-2 border-b border-rose-500/35 bg-rose-950/50 text-rose-200 text-[11px] shrink-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold">
                  Failed to import &ldquo;{importError.filename}&rdquo; ({importError.errors.length}{' '}
                  schema {importError.errors.length === 1 ? 'error' : 'errors'})
                </div>
                <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-rose-300/90 max-h-24 overflow-y-auto">
                  {importError.errors.slice(0, 6).map((err, idx) => (
                    <li key={`${err.path}_${idx}`}>
                      <span className="text-rose-200">{err.path}</span>: {err.message}
                    </li>
                  ))}
                  {importError.errors.length > 6 && (
                    <li className="text-rose-400">
                      …and {importError.errors.length - 6} more validation errors.
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setImportError(null)}
              aria-label="Dismiss import error"
              className="p-0.5 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative flex-1 min-h-0 w-full">
        {viewMode === 'graph' ? (
          <RdgGraphContext.Provider value={contextValue}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onNodeClick={handleNodeClick}
              onEdgeClick={handleEdgeClick}
              onPaneClick={handlePaneClick}
              onInit={(instance) => {
                flowInstanceRef.current = instance;
              }}
              nodesConnectable={false}
              elementsSelectable
              fitView
              fitViewOptions={{ padding: 0.16 }}
              colorMode="dark"
            >
              <Background color="#262632" gap={20} />
              <Controls />
              <MiniMap
                nodeColor={(node) => {
                  const pass = (node.data as RdgFlowNodeType['data'] | undefined)?.pass;
                  if (!pass) return '#3f3f52';
                  if (colorMode === 'heatmap') {
                    return getHeatmapStyle(pass.timeMs, layout.totalTimeMs, layout.maxPassTimeMs)
                      .color;
                  }
                  return RDG_QUEUE_META[pass.queue].color;
                }}
                maskColor="rgba(12, 12, 16, 0.72)"
                style={{ backgroundColor: '#17171d', border: '1px solid #272730' }}
              />
            </ReactFlow>

            {/* Compact Color Legend Overlay */}
            <div className="pointer-events-none absolute top-2.5 right-2.5 flex items-center gap-2.5 px-2.5 py-1 rounded bg-[#17171d]/90 border border-zinc-800/90 text-[10px] font-mono text-zinc-300">
              {colorMode === 'queue' ? (
                <>
                  {(['graphics', 'compute', 'transfer'] as const).map((q) => (
                    <span key={q} className="flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: RDG_QUEUE_META[q].color }}
                      />
                      {RDG_QUEUE_META[q].shortLabel}
                    </span>
                  ))}
                </>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-400">Low</span>
                  <span
                    className="w-20 h-2 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #3b82f6 0%, #8b5cf6 30%, #f59e0b 60%, #f97316 82%, #ef4444 100%)',
                    }}
                  />
                  <span className="text-zinc-400">Hotspot</span>
                </div>
              )}
            </div>
          </RdgGraphContext.Provider>
        ) : (
          <RdgLifetimeView
            lifetimes={lifetimes}
            highlight={highlight}
            onSelectResource={handleSelectResource}
            onSelectPass={handleSelectPass}
          />
        )}

        {/* Drag-and-Drop Overlay */}
        {isDragOver && (
          <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-violet-400 bg-[#14141c]/90 backdrop-blur-[1px]">
            <FileJson className="w-8 h-8 text-violet-300 mb-2" />
            <div className="text-sm font-semibold text-violet-100">
              Drop RDG JSON Snapshot to Inspect
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Validates passes, queues, timings, and edge references
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Pass / Resource Inspector Drawer */}
      <RdgInspectorDrawer
        snapshot={activeSnapshot}
        layout={layout}
        lifetimes={lifetimes}
        highlight={highlight}
        open={inspectorOpen}
        onToggleOpen={() => setInspectorOpen((v) => !v)}
        onClearSelection={handleClearSelection}
        onSelectPass={handleSelectPass}
        onSelectResource={handleSelectResource}
      />
    </div>
  );
};
