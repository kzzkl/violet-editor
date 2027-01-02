import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileDown,
  FileUp,
  Layers,
  PanelRightClose,
  PanelTop,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Unlink,
  X,
} from 'lucide-react';
import { SplitHandle } from '@/components/controls/SplitHandle';
import { compileMaterialGraphToGlsl } from '@/material/glslCompiler';
import {
  MATERIAL_PRESETS,
  getMaterialPreset,
  type MaterialPresetId,
} from '@/material/presets';
import {
  loadMaterialGraphFromStorage,
  parseMaterialGraphJson,
  saveMaterialGraphToStorage,
  serializeMaterialGraph,
} from '@/material/serialization';
import type {
  CodegenMode,
  MaterialConstantField,
  MaterialConstantFieldType,
  MaterialNodeKind,
  MaterialNodeParams,
} from '@/material/types';
import { MaterialFlowNode } from './material/MaterialFlowNode';
import { findClosestEdgeInContainer } from './material/edgeHitTest';
import {
  createInitialMaterialEditorState,
  flowToMaterialGraph,
  isValidMaterialConnection,
  materialEditorReducer,
  type MaterialFlowNodeType,
} from './material/materialFlowState';
import { MaterialNodeContext, type MaterialNodeContextValue } from './material/MaterialNodeContext';
import { MaterialPreviewCanvas } from './material/MaterialPreviewCanvas';
import { NodeSearchPopup } from './material/NodeSearchPopup';
import { isEditableEventTarget } from './material/nodeSearch';
import {
  DEFAULT_MATERIAL_SPLIT,
  clampMaterialSplit,
  loadMaterialSplit,
  saveMaterialSplit,
  toggleRightTab,
  type MaterialRightTab,
  type MaterialSplitLayout,
} from './material/splitLayout';

const NODE_TYPES: NodeTypes = {
  materialNode: MaterialFlowNode,
};

const CODEGEN_TABS: Array<{ mode: CodegenMode; label: string }> = [
  { mode: 'full_hlsli', label: 'Full .hlsli' },
  { mode: 'surface_only', label: 'evaluate_surface' },
  { mode: 'cpp_header', label: 'C++ Header' },
];

const RIGHT_RAIL_TABS: Array<{
  id: MaterialRightTab;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'preview', label: 'Preview', title: 'Material 3D Preview (click again to hide)', icon: Eye },
  { id: 'code', label: 'Code', title: 'Generated HLSL / C++ Code (click again to hide)', icon: Code2 },
  {
    id: 'layout',
    label: 'Layout',
    title: 'Diagnostics & Constant Buffer Layout (click again to hide)',
    icon: Layers,
  },
  {
    id: 'split',
    label: 'Split',
    title: 'Combined Preview + Code + Layout (click again to hide)',
    icon: PanelTop,
  },
];

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function initMaterialEditorState() {
  const saved = loadMaterialGraphFromStorage();
  return createInitialMaterialEditorState(saved ?? undefined);
}

interface QuickAddState {
  anchor: { x: number; y: number };
  flowPosition: { x: number; y: number };
}

export const MaterialEditorPanel: React.FC = () => {
  const [state, dispatch] = useReducer(materialEditorReducer, undefined, initMaterialEditorState);
  const [codegenMode, setCodegenMode] = useState<CodegenMode>('full_hlsli');
  const [splitLayout, setSplitLayout] = useState<MaterialSplitLayout>(() => loadMaterialSplit());
  const [workspaceWidth, setWorkspaceWidth] = useState<number | undefined>(undefined);
  const [rightPaneHeight, setRightPaneHeight] = useState<number | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<MaterialPresetId | ''>('');
  const [ioNotice, setIoNotice] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);
  const [quickAdd, setQuickAdd] = useState<QuickAddState | null>(null);

  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rfInstanceRef = useRef<ReactFlowInstance<MaterialFlowNodeType, Edge> | null>(null);
  const hoveredEdgeElRef = useRef<Element | null>(null);
  const splitDragOriginRef = useRef<MaterialSplitLayout>(DEFAULT_MATERIAL_SPLIT);

  // Tracks whether an edge drag-reconnect landed on a valid handle; if dropped on empty canvas, disconnect it.
  const edgeReconnectSuccessfulRef = useRef(true);

  const { materialName, nodes, edges, compileResult, past, future, dragSnapshot } = state;

  const currentGraph = useMemo(
    () => flowToMaterialGraph(materialName, nodes, edges),
    [materialName, nodes, edges],
  );

  // Debounced LocalStorage autosave (skip mid-drag ticks to keep canvas interactions stutter-free).
  useEffect(() => {
    if (dragSnapshot !== null) return;
    const timer = window.setTimeout(() => {
      saveMaterialGraphToStorage(currentGraph);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [currentGraph, dragSnapshot]);

  // Persist user-resized split sizes & active/collapsed tab state in LocalStorage.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveMaterialSplit(splitLayout);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [splitLayout]);

  const activeRightTab = splitLayout.activeTab;

  // Track container dimensions so pane sizes stay safely clamped when Dockview panels resize.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === ws) {
          setWorkspaceWidth(entry.contentRect.width);
        } else if (entry.target === rightPaneRef.current) {
          setRightPaneHeight(entry.contentRect.height);
        }
      }
    });
    observer.observe(ws);
    if (rightPaneRef.current) {
      observer.observe(rightPaneRef.current);
    }
    return () => observer.disconnect();
  }, [activeRightTab]);

  const effectiveSplit = useMemo(
    () =>
      clampMaterialSplit(splitLayout, {
        workspaceWidth,
        rightPaneHeight,
      }),
    [splitLayout, workspaceWidth, rightPaneHeight],
  );

  const beginSplitDrag = useCallback(() => {
    splitDragOriginRef.current = effectiveSplit;
  }, [effectiveSplit]);

  const updateSplitFromDrag = useCallback(
    (patch: Partial<MaterialSplitLayout>) => {
      setSplitLayout(
        clampMaterialSplit(
          { ...splitDragOriginRef.current, ...patch },
          {
            workspaceWidth: workspaceRef.current?.getBoundingClientRect().width ?? workspaceWidth,
            rightPaneHeight:
              rightPaneRef.current?.getBoundingClientRect().height ?? rightPaneHeight,
          },
        ),
      );
    },
    [rightPaneHeight, workspaceWidth],
  );

  const handleToggleRightTab = useCallback((tab: MaterialRightTab) => {
    setSplitLayout((prev) => ({
      ...prev,
      activeTab: toggleRightTab(prev.activeTab, tab),
    }));
  }, []);

  const handleCollapseRightPane = useCallback(() => {
    setSplitLayout((prev) => ({ ...prev, activeTab: null }));
  }, []);

  const previewVisible = activeRightTab === 'preview' || activeRightTab === 'split';

  const glslResult = useMemo(
    () => (previewVisible ? compileMaterialGraphToGlsl(currentGraph) : null),
    [previewVisible, currentGraph],
  );

  const errorNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const diag of compileResult.diagnostics) {
      if (diag.severity === 'error' && diag.nodeIds) {
        for (const id of diag.nodeIds) ids.add(id);
      }
    }
    return ids;
  }, [compileResult.diagnostics]);

  const prunedNodeIds = useMemo(
    () => new Set(compileResult.prunedNodeIds),
    [compileResult.prunedNodeIds],
  );

  const handleUpdateParams = useCallback(
    (nodeId: string, patch: Partial<MaterialNodeParams>) => {
      dispatch({ type: 'UPDATE_PARAMS', nodeId, patch });
    },
    [],
  );

  const handleDeleteNode = useCallback((nodeId: string) => {
    dispatch({ type: 'DELETE_NODE', nodeId });
  }, []);

  const handleDisconnectInput = useCallback((nodeId: string, handleId: string) => {
    dispatch({ type: 'DISCONNECT_INPUT', nodeId, handleId });
  }, []);

  const handleAddConstantField = useCallback(
    (nodeId: string, fieldType?: MaterialConstantFieldType) => {
      dispatch({ type: 'ADD_CONSTANT_FIELD', nodeId, fieldType });
    },
    [],
  );

  const handleUpdateConstantField = useCallback(
    (nodeId: string, fieldId: string, patch: Partial<MaterialConstantField>) => {
      dispatch({ type: 'UPDATE_CONSTANT_FIELD', nodeId, fieldId, patch });
    },
    [],
  );

  const handleRemoveConstantField = useCallback((nodeId: string, fieldId: string) => {
    dispatch({ type: 'REMOVE_CONSTANT_FIELD', nodeId, fieldId });
  }, []);

  const handleReorderConstantField = useCallback(
    (nodeId: string, fromIndex: number, toIndex: number) => {
      dispatch({ type: 'REORDER_CONSTANT_FIELD', nodeId, fromIndex, toIndex });
    },
    [],
  );

  const connectedOutputKeys = useMemo(() => {
    const set = new Set<string>();
    for (const edge of edges) {
      if (edge.sourceHandle) {
        set.add(`${edge.source}:${edge.sourceHandle}`);
      }
    }
    return set;
  }, [edges]);

  const nodeContextValue = useMemo<MaterialNodeContextValue>(
    () => ({
      prunedNodeIds,
      errorNodeIds,
      connectedOutputKeys,
      onUpdateParams: handleUpdateParams,
      onDeleteNode: handleDeleteNode,
      onDisconnectInput: handleDisconnectInput,
      onAddConstantField: handleAddConstantField,
      onUpdateConstantField: handleUpdateConstantField,
      onRemoveConstantField: handleRemoveConstantField,
      onReorderConstantField: handleReorderConstantField,
    }),
    [
      prunedNodeIds,
      errorNodeIds,
      connectedOutputKeys,
      handleUpdateParams,
      handleDeleteNode,
      handleDisconnectInput,
      handleAddConstantField,
      handleUpdateConstantField,
      handleRemoveConstantField,
      handleReorderConstantField,
    ],
  );

  const handleNodesChange = useCallback((changes: NodeChange<MaterialFlowNodeType>[]) => {
    dispatch({ type: 'NODES_CHANGE', changes });
  }, []);

  const handleEdgesChange = useCallback((changes: EdgeChange[]) => {
    dispatch({ type: 'EDGES_CHANGE', changes });
  }, []);

  const isValidConnection = useCallback(
    (conn: Edge | Connection): boolean => isValidMaterialConnection(conn, nodes),
    [nodes],
  );

  const handleConnect = useCallback((connection: Connection) => {
    dispatch({ type: 'CONNECT', connection });
  }, []);

  const handleReconnectStart = useCallback(() => {
    edgeReconnectSuccessfulRef.current = false;
  }, []);

  const handleReconnect = useCallback((oldEdge: Edge, newConnection: Connection) => {
    edgeReconnectSuccessfulRef.current = true;
    dispatch({ type: 'RECONNECT', oldEdge, newConnection });
  }, []);

  const handleReconnectEnd = useCallback((_event: MouseEvent | TouchEvent, edge: Edge) => {
    if (!edgeReconnectSuccessfulRef.current) {
      dispatch({ type: 'REMOVE_EDGE', edgeId: edge.id });
    }
    edgeReconnectSuccessfulRef.current = true;
  }, []);

  const clearHoveredEdge = useCallback(() => {
    if (hoveredEdgeElRef.current) {
      hoveredEdgeElRef.current.classList.remove('ve-edge-hovered');
      hoveredEdgeElRef.current = null;
    }
  }, []);

  useEffect(() => clearHoveredEdge, [clearHoveredEdge]);

  const findClosestEdgeAtClient = useCallback(
    (clientX: number, clientY: number, maxScreenPx = 14) => {
      const rf = rfInstanceRef.current;
      const container = canvasWrapperRef.current;
      if (!rf || !container) return null;
      const flowPt = rf.screenToFlowPosition({ x: clientX, y: clientY });
      const zoom = Math.max(rf.getZoom(), 0.25);
      return findClosestEdgeInContainer(container, flowPt, maxScreenPx / zoom);
    },
    [],
  );

  const handleCanvasMouseMove = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      // Skip edge hover highlight while dragging/panning or hovering directly over a node body.
      if (
        event.buttons !== 0 ||
        (event.target instanceof Element && event.target.closest('.react-flow__node'))
      ) {
        clearHoveredEdge();
        return;
      }
      const match = findClosestEdgeAtClient(event.clientX, event.clientY, 12);
      const nextEl = match?.element ?? null;
      if (nextEl === hoveredEdgeElRef.current) return;
      clearHoveredEdge();
      if (nextEl) {
        nextEl.classList.add('ve-edge-hovered');
        hoveredEdgeElRef.current = nextEl;
      }
    },
    [clearHoveredEdge, findClosestEdgeAtClient],
  );

  const handleEdgeClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      // Override SVG painter's-order hit-testing with exact nearest-curve selection.
      const closest = findClosestEdgeAtClient(event.clientX, event.clientY, 16);
      const targetId = closest?.id ?? edge.id;
      dispatch({ type: 'SELECT_ONLY_EDGE', edgeId: targetId });
    },
    [findClosestEdgeAtClient],
  );

  const handleEdgeDoubleClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      const closest = findClosestEdgeAtClient(event.clientX, event.clientY, 16);
      dispatch({ type: 'REMOVE_EDGE', edgeId: closest?.id ?? edge.id });
      clearHoveredEdge();
    },
    [clearHoveredEdge, findClosestEdgeAtClient],
  );

  const handleEdgeContextMenu = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      event.preventDefault();
      const closest = findClosestEdgeAtClient(event.clientX, event.clientY, 16);
      dispatch({ type: 'REMOVE_EDGE', edgeId: closest?.id ?? edge.id });
      clearHoveredEdge();
    },
    [clearHoveredEdge, findClosestEdgeAtClient],
  );

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      setQuickAdd(null);
      // When zoomed out, the 10px flow-space SVG stroke shrinks in screen pixels;
      // allow selecting a wire within 10 screen pixels of the click.
      const closest = findClosestEdgeAtClient(event.clientX, event.clientY, 10);
      if (closest) {
        dispatch({ type: 'SELECT_ONLY_EDGE', edgeId: closest.id });
      }
    },
    [findClosestEdgeAtClient],
  );

  const handleAddNode = useCallback(
    (kind: MaterialNodeKind, position?: { x: number; y: number }, avoidOverlap = false) => {
      dispatch({ type: 'ADD_NODE', kind, position, avoidOverlap });
    },
    [],
  );

  const scheduleFitView = useCallback(() => {
    window.requestAnimationFrame(() => {
      rfInstanceRef.current?.fitView({ padding: 0.16, duration: 180 });
    });
  }, []);

  const handleResetDefault = useCallback(() => {
    dispatch({ type: 'RESET_DEFAULT' });
    setSelectedPreset('');
    setIoNotice(null);
    scheduleFitView();
  }, [scheduleFitView]);

  const handleSelectPreset = useCallback(
    (presetId: MaterialPresetId | '') => {
      if (!presetId) return;
      const preset = getMaterialPreset(presetId);
      dispatch({ type: 'LOAD_GRAPH', graph: preset.createGraph(), recordHistory: true });
      setSelectedPreset(preset.id);
      setIoNotice({ kind: 'info', message: `Loaded preset "${preset.label}".` });
      scheduleFitView();
    },
    [scheduleFitView],
  );

  const handleExportVmat = useCallback(() => {
    const json = serializeMaterialGraph(currentGraph);
    downloadTextFile(`${compileResult.materialName}.vmat.json`, json, 'application/json;charset=utf-8');
    setIoNotice({ kind: 'info', message: `Exported ${compileResult.materialName}.vmat.json.` });
  }, [compileResult.materialName, currentGraph]);

  const handleImportVmatFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseMaterialGraphJson(text);
        if (!parsed.ok) {
          setIoNotice({ kind: 'error', message: `Import failed: ${parsed.error}` });
          return;
        }
        dispatch({ type: 'LOAD_GRAPH', graph: parsed.graph, recordHistory: true });
        setSelectedPreset('');
        setIoNotice({ kind: 'info', message: `Imported "${file.name}".` });
        scheduleFitView();
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Unable to read file.';
        setIoNotice({ kind: 'error', message: `Import failed: ${detail}` });
      }
    },
    [scheduleFitView],
  );

  const openQuickAddAtClientPoint = useCallback((clientX: number, clientY: number) => {
    const wrapper = canvasWrapperRef.current;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const popupWidth = 296;
    const popupHeight = 340;
    const relX = Math.max(8, Math.min(clientX - rect.left, Math.max(8, rect.width - popupWidth)));
    const relY = Math.max(8, Math.min(clientY - rect.top, Math.max(8, rect.height - popupHeight)));

    const flowPosition = rfInstanceRef.current
      ? rfInstanceRef.current.screenToFlowPosition({ x: clientX, y: clientY })
      : { x: relX, y: relY };

    setQuickAdd({ anchor: { x: relX, y: relY }, flowPosition });
  }, []);

  const handlePaneContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent) => {
      event.preventDefault();
      openQuickAddAtClientPoint(event.clientX, event.clientY);
    },
    [openQuickAddAtClientPoint],
  );

  const handlePanelKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (isEditableEventTarget(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (mod && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: 'UNDO' });
        return;
      }
      if ((mod && keyLower === 'z' && e.shiftKey) || (mod && keyLower === 'y')) {
        e.preventDefault();
        dispatch({ type: 'REDO' });
        return;
      }

      if (e.code === 'Space' && !mod && !e.altKey) {
        e.preventDefault();
        const wrapper = canvasWrapperRef.current;
        if (!wrapper) return;
        const rect = wrapper.getBoundingClientRect();
        openQuickAddAtClientPoint(rect.left + rect.width * 0.45, rect.top + rect.height * 0.35);
      }
    },
    [openQuickAddAtClientPoint],
  );

  const handleQuickAddSelect = useCallback(
    (kind: MaterialNodeKind) => {
      const targetPos = quickAdd?.flowPosition
        ? { x: quickAdd.flowPosition.x - 105, y: quickAdd.flowPosition.y - 20 }
        : undefined;
      handleAddNode(kind, targetPos, true);
      setQuickAdd(null);
    },
    [handleAddNode, quickAdd],
  );

  const selectedEdgeCount = useMemo(
    () => edges.reduce((acc, edge) => acc + (edge.selected ? 1 : 0), 0),
    [edges],
  );

  const activeCode =
    codegenMode === 'full_hlsli'
      ? compileResult.fullHlsli
      : codegenMode === 'surface_only'
        ? compileResult.surfaceOnly
        : compileResult.cppHeader;

  const handleCopyCode = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted headless contexts.
    }
  }, [activeCode]);

  const handleExportHlsli = useCallback(() => {
    downloadTextFile(`${compileResult.materialName}.hlsli`, compileResult.fullHlsli);
  }, [compileResult.fullHlsli, compileResult.materialName]);

  const handleExportCpp = useCallback(() => {
    downloadTextFile(`${compileResult.materialName}.hpp`, compileResult.cppHeader);
  }, [compileResult.cppHeader, compileResult.materialName]);

  const errorCount = compileResult.diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = compileResult.diagnostics.filter((d) => d.severity === 'warning').length;
  const codeLines = useMemo(() => activeCode.replace(/\n$/, '').split('\n'), [activeCode]);

  const renderCodeSection = (fillAll: boolean) => (
    <div className={`flex flex-col min-h-0 ${fillAll ? 'flex-1' : 'flex-1'}`}>
      <div className="flex items-center justify-between px-2 py-1 border-b border-zinc-800 bg-[#18181f] shrink-0">
        <div className="flex items-center gap-1">
          <Code2 className="w-3.5 h-3.5 text-violet-400 mr-1" />
          {CODEGEN_TABS.map((tab) => (
            <button
              key={tab.mode}
              type="button"
              onClick={() => setCodegenMode(tab.mode)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                codegenMode === tab.mode
                  ? 'bg-violet-600/30 text-violet-200 border border-violet-500/40'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {codegenMode === 'cpp_header' && (
          <button
            type="button"
            onClick={handleExportCpp}
            disabled={!compileResult.ok}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-zinc-200 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            .hpp
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-2 font-mono text-[11px] leading-[1.45] select-text bg-[#101015]">
        <table className="w-full border-collapse">
          <tbody>
            {codeLines.map((line, idx) => (
              <tr key={idx} className="hover:bg-zinc-900/60">
                <td className="w-8 pr-2.5 text-right text-zinc-600 select-none align-top">
                  {idx + 1}
                </td>
                <td className="whitespace-pre text-zinc-200">{line || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderDiagnosticsAndLayout = (fillAll: boolean) => (
    <div
      style={fillAll ? undefined : { height: effectiveSplit.footerHeight }}
      className={`${fillAll ? 'flex-1 min-h-0' : 'shrink-0'} bg-[#17171d] overflow-y-auto`}
    >
      {compileResult.diagnostics.length > 0 && (
        <div className="p-2 border-b border-zinc-800/80 space-y-1">
          {compileResult.diagnostics.map((d, idx) => (
            <div
              key={`${d.code}_${idx}`}
              className={`flex items-start gap-1.5 text-[10px] font-mono px-1.5 py-1 rounded ${
                d.severity === 'error'
                  ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                  : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
              }`}
            >
              {d.severity === 'error' ? (
                <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
              )}
              <span>
                <strong>[{d.code}]</strong> {d.message}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="p-2">
        <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-1.5">
          <span className="font-semibold uppercase tracking-wider">
            Constant Layout ({compileResult.stats.constantBytes} bytes)
          </span>
          <span className="font-mono">
            Active: {compileResult.stats.activeNodes}/{compileResult.stats.totalNodes}
            {compileResult.stats.prunedNodes > 0
              ? ` · Pruned: ${compileResult.stats.prunedNodes}`
              : ''}
            {warningCount > 0 ? ` · ${warningCount} warn` : ''}
          </span>
        </div>

        {compileResult.constantLayout.length === 0 ? (
          <div className="text-[10px] text-zinc-500 font-mono">
            No exposed material constants.
          </div>
        ) : (
          <div className="space-y-0.5 font-mono text-[10px]">
            {compileResult.constantLayout.map((field) => (
              <div
                key={field.name}
                className="flex items-center justify-between px-1.5 py-0.5 rounded bg-[#121218] text-zinc-300"
              >
                <span className="truncate">
                  <span className="text-violet-300">{field.hlslType}</span> {field.name}
                </span>
                <span className="text-zinc-500 shrink-0 ml-2">
                  +{field.offset}B ({field.size}B)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const activeTabMeta = RIGHT_RAIL_TABS.find((t) => t.id === activeRightTab);

  return (
    <div
      ref={panelRootRef}
      tabIndex={-1}
      onKeyDown={handlePanelKeyDown}
      className="flex flex-col w-full h-full bg-[#141418] text-zinc-100 select-none outline-none"
    >
      {/* Hidden file input for .vmat.json import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".vmat.json,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportVmatFile(file);
          }
          e.target.value = '';
        }}
      />

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d] shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-zinc-400">Material:</span>
            <input
              type="text"
              value={materialName}
              onChange={(e) => dispatch({ type: 'SET_MATERIAL_NAME', name: e.target.value })}
              className="w-36 h-6 px-2 rounded bg-[#111116] border border-zinc-700/80 text-[11px] font-mono text-zinc-100 outline-none focus:border-violet-500"
              aria-label="Material struct name"
            />
          </div>

          <div className="flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-violet-400 shrink-0" />
            <select
              value={selectedPreset}
              onChange={(e) => handleSelectPreset(e.target.value as MaterialPresetId | '')}
              aria-label="Material preset"
              className="h-6 px-1.5 rounded bg-[#111116] border border-zinc-700/80 text-[11px] text-zinc-200 outline-none focus:border-violet-500 cursor-pointer"
            >
              <option value="">Presets...</option>
              {MATERIAL_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-0.5 pl-1 border-l border-zinc-800">
            <button
              type="button"
              onClick={() => dispatch({ type: 'UNDO' })}
              disabled={past.length === 0}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: 'REDO' })}
              disabled={future.length === 0}
              title="Redo (Ctrl+Shift+Z / Ctrl+Y)"
              aria-label="Redo"
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 pl-1 border-l border-zinc-800">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import .vmat.json graph"
              className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
            >
              <FileUp className="w-3 h-3" />
              Import
            </button>
            <button
              type="button"
              onClick={handleExportVmat}
              title="Export .vmat.json graph"
              className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
            >
              <FileDown className="w-3 h-3" />
              .vmat.json
            </button>
          </div>

          {selectedEdgeCount > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'REMOVE_SELECTED_EDGES' })}
              title="Disconnect selected wire(s) (or press Delete / double-click / drag off)"
              className="flex items-center gap-1 px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] text-rose-200 cursor-pointer"
            >
              <Unlink className="w-3 h-3" />
              Disconnect ({selectedEdgeCount})
            </button>
          )}

          <button
            type="button"
            onClick={handleResetDefault}
            title="Reset to default PBR graph"
            className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {compileResult.ok ? (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono">
              <CheckCircle2 className="w-3 h-3" />
              OK · {compileResult.stats.constantCount} const ({compileResult.stats.constantBytes} B)
            </span>
          ) : (
            <button
              type="button"
              onClick={() =>
                setSplitLayout((prev) => ({ ...prev, activeTab: 'layout' }))
              }
              title="Click to inspect compilation errors"
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[10px] font-mono cursor-pointer"
            >
              <AlertCircle className="w-3 h-3" />
              {errorCount} Error{errorCount === 1 ? '' : 's'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy HLSL'}
          </button>

          <button
            type="button"
            onClick={handleExportHlsli}
            disabled={!compileResult.ok}
            className="flex items-center gap-1 px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] text-white font-medium cursor-pointer"
          >
            <Download className="w-3 h-3" />
            Export .hlsli
          </button>
        </div>
      </div>

      {/* Transient I/O status or error banner */}
      {ioNotice && (
        <div
          className={`flex items-center justify-between px-3 py-1 text-[11px] border-b shrink-0 ${
            ioNotice.kind === 'error'
              ? 'bg-rose-950/60 border-rose-500/30 text-rose-200'
              : 'bg-violet-950/40 border-violet-500/30 text-violet-200'
          }`}
        >
          <span className="truncate font-mono">{ioNotice.message}</span>
          <button
            type="button"
            onClick={() => setIoNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0 ml-2"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Main Workspace: Full-Width Node Graph Canvas + Collapsible Tabbed Side Drawer + Right Edge Tab Rail */}
      <div ref={workspaceRef} className="flex flex-1 min-h-0 w-full overflow-hidden">
        {/* Node Graph Canvas */}
        <div
          ref={canvasWrapperRef}
          tabIndex={0}
          className="relative flex-1 min-w-0 h-full bg-[#121217] outline-none"
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={clearHoveredEdge}
          onMouseDown={(e) => {
            if (quickAdd) return;
            // Ensure keyboard shortcuts (Space / Ctrl+Z) route to this panel after interacting with canvas.
            if (!isEditableEventTarget(e.target)) {
              canvasWrapperRef.current?.focus({ preventScroll: true });
            }
          }}
        >
          <MaterialNodeContext.Provider value={nodeContextValue}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onInit={(instance) => {
                rfInstanceRef.current = instance;
              }}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={handleConnect}
              onReconnectStart={handleReconnectStart}
              onReconnect={handleReconnect}
              onReconnectEnd={handleReconnectEnd}
              onEdgeClick={handleEdgeClick}
              onEdgeDoubleClick={handleEdgeDoubleClick}
              onEdgeContextMenu={handleEdgeContextMenu}
              onPaneContextMenu={handlePaneContextMenu}
              onPaneClick={handlePaneClick}
              isValidConnection={isValidConnection}
              panActivationKeyCode={null}
              edgesReconnectable
              edgesFocusable
              elevateEdgesOnSelect
              reconnectRadius={12}
              connectionRadius={26}
              fitView
              colorMode="dark"
              deleteKeyCode={['Backspace', 'Delete']}
            >
              <Background color="#262632" gap={20} />
              <Controls />
              <MiniMap
                nodeColor="#3f3f52"
                maskColor="rgba(12, 12, 16, 0.72)"
                style={{ backgroundColor: '#17171d', border: '1px solid #272730' }}
              />
            </ReactFlow>
          </MaterialNodeContext.Provider>

          {quickAdd && (
            <NodeSearchPopup
              anchor={quickAdd.anchor}
              onSelect={handleQuickAddSelect}
              onClose={() => setQuickAdd(null)}
            />
          )}

          <div className="pointer-events-none absolute bottom-2 left-12 px-2 py-0.5 rounded bg-[#17171d]/85 border border-zinc-800/90 text-[10px] text-zinc-400">
            Expose constant: drag wire to "+" · Add node: Right-click / Space · Disconnect: drag off / double-click
          </div>
        </div>

        {/* Collapsible & Resizable Right Tabbed Side Drawer */}
        {activeRightTab !== null && (
          <>
            <SplitHandle
              orientation="vertical"
              label="Resize Side Panel"
              onDragStart={beginSplitDrag}
              onDrag={(dx) =>
                updateSplitFromDrag({
                  rightPaneWidth: splitDragOriginRef.current.rightPaneWidth - dx,
                })
              }
              onReset={() =>
                setSplitLayout((prev) => ({
                  ...prev,
                  rightPaneWidth: DEFAULT_MATERIAL_SPLIT.rightPaneWidth,
                }))
              }
            />

            <section
              ref={rightPaneRef}
              style={{ width: effectiveSplit.rightPaneWidth }}
              className="shrink-0 flex flex-col min-h-0 bg-[#141419]"
            >
              {/* Drawer Top Header with Collapse Button */}
              <div className="flex items-center justify-between px-2.5 h-7 border-b border-zinc-800 bg-[#191921] shrink-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                  {activeTabMeta && <activeTabMeta.icon className="w-3.5 h-3.5 text-violet-400" />}
                  <span>
                    {activeRightTab === 'preview'
                      ? 'Material Preview'
                      : activeRightTab === 'code'
                        ? 'Shader Code'
                        : activeRightTab === 'layout'
                          ? 'Diagnostics & Layout'
                          : 'Preview & Shader Code'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCollapseRightPane}
                  title="Hide side panel"
                  aria-label="Hide side panel"
                  className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                >
                  <PanelRightClose className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Active Tab Body */}
              {activeRightTab === 'preview' && glslResult && (
                <MaterialPreviewCanvas glslResult={glslResult} fillHeight />
              )}

              {activeRightTab === 'code' && renderCodeSection(true)}

              {activeRightTab === 'layout' && renderDiagnosticsAndLayout(true)}

              {activeRightTab === 'split' && (
                <div className="flex-1 min-h-0 flex flex-col">
                  {glslResult && (
                    <>
                      <MaterialPreviewCanvas
                        glslResult={glslResult}
                        canvasHeight={effectiveSplit.previewHeight}
                      />
                      <SplitHandle
                        orientation="horizontal"
                        label="Resize 3D Preview"
                        onDragStart={beginSplitDrag}
                        onDrag={(dy) =>
                          updateSplitFromDrag({
                            previewHeight: splitDragOriginRef.current.previewHeight + dy,
                          })
                        }
                        onReset={() =>
                          setSplitLayout((prev) => ({
                            ...prev,
                            previewHeight: DEFAULT_MATERIAL_SPLIT.previewHeight,
                          }))
                        }
                      />
                    </>
                  )}

                  {renderCodeSection(false)}

                  <SplitHandle
                    orientation="horizontal"
                    label="Resize Diagnostics & Constant Layout"
                    onDragStart={beginSplitDrag}
                    onDrag={(dy) =>
                      updateSplitFromDrag({
                        footerHeight: splitDragOriginRef.current.footerHeight - dy,
                      })
                    }
                    onReset={() =>
                      setSplitLayout((prev) => ({
                        ...prev,
                        footerHeight: DEFAULT_MATERIAL_SPLIT.footerHeight,
                      }))
                    }
                  />
                  {renderDiagnosticsAndLayout(false)}
                </div>
              )}
            </section>
          </>
        )}

        {/* Right Edge Collapsible Vertical Tab Rail (always accessible to expand/collapse tabs) */}
        <aside
          aria-label="Material side panel tabs"
          className="w-9 shrink-0 flex flex-col items-center py-1.5 gap-1 border-l border-zinc-800 bg-[#16161d]"
        >
          {RIGHT_RAIL_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeRightTab === tab.id;
            const showErrorDot = tab.id === 'layout' && errorCount > 0;
            const showWarnDot = tab.id === 'layout' && errorCount === 0 && warningCount > 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                title={tab.title}
                onClick={() => handleToggleRightTab(tab.id)}
                className={`relative w-7 py-2 rounded flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-violet-600/25 text-violet-200 border border-violet-500/50'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span
                  className="text-[10px] font-medium tracking-wide leading-none"
                  style={{ writingMode: 'vertical-rl' }}
                >
                  {tab.label}
                </span>
                {showErrorDot && (
                  <span
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-rose-500"
                    aria-label={`${errorCount} errors`}
                  />
                )}
                {showWarnDot && (
                  <span
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400"
                    aria-label={`${warningCount} warnings`}
                  />
                )}
              </button>
            );
          })}
        </aside>
      </div>
    </div>
  );
};
