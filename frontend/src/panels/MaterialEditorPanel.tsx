import React, { useCallback, useMemo, useReducer, useRef, useState } from 'react';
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
} from '@xyflow/react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  PanelLeft,
  Plus,
  RotateCcw,
  Search,
  Unlink,
} from 'lucide-react';
import { CATEGORY_META, NODE_CATALOG } from '@/material/nodeRegistry';
import type {
  CodegenMode,
  MaterialNodeKind,
  MaterialNodeParams,
  NodeCategory,
} from '@/material/types';
import { MaterialFlowNode } from './material/MaterialFlowNode';
import {
  createInitialMaterialEditorState,
  isValidMaterialConnection,
  materialEditorReducer,
  type MaterialFlowNodeType,
} from './material/materialFlowState';
import { MaterialNodeContext, type MaterialNodeContextValue } from './material/MaterialNodeContext';

const NODE_TYPES: NodeTypes = {
  materialNode: MaterialFlowNode,
};

const PALETTE_CATEGORIES: NodeCategory[] = ['parameter', 'input', 'math', 'utility'];

const CODEGEN_TABS: Array<{ mode: CodegenMode; label: string }> = [
  { mode: 'full_hlsli', label: 'Full .hlsli' },
  { mode: 'surface_only', label: 'evaluate_surface' },
  { mode: 'cpp_header', label: 'C++ Header' },
];

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const MaterialEditorPanel: React.FC = () => {
  const [state, dispatch] = useReducer(
    materialEditorReducer,
    undefined,
    createInitialMaterialEditorState,
  );
  const [codegenMode, setCodegenMode] = useState<CodegenMode>('full_hlsli');
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [copied, setCopied] = useState(false);

  // Tracks whether an edge drag-reconnect landed on a valid handle; if dropped on empty canvas, disconnect it.
  const edgeReconnectSuccessfulRef = useRef(true);

  const { materialName, nodes, edges, compileResult } = state;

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

  const nodeContextValue = useMemo<MaterialNodeContextValue>(
    () => ({
      prunedNodeIds,
      errorNodeIds,
      onUpdateParams: handleUpdateParams,
      onDeleteNode: handleDeleteNode,
      onDisconnectInput: handleDisconnectInput,
    }),
    [prunedNodeIds, errorNodeIds, handleUpdateParams, handleDeleteNode, handleDisconnectInput],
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

  const handleEdgeDoubleClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    dispatch({ type: 'REMOVE_EDGE', edgeId: edge.id });
  }, []);

  const handleEdgeContextMenu = useCallback((event: React.MouseEvent, edge: Edge) => {
    event.preventDefault();
    dispatch({ type: 'REMOVE_EDGE', edgeId: edge.id });
  }, []);

  const handleAddNode = useCallback((kind: MaterialNodeKind) => {
    dispatch({ type: 'ADD_NODE', kind });
  }, []);

  const handleResetDefault = useCallback(() => {
    dispatch({ type: 'RESET_DEFAULT' });
  }, []);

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

  const filteredCatalogByCategory = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    return PALETTE_CATEGORIES.map((category) => ({
      category,
      items: NODE_CATALOG.filter(
        (def) =>
          def.category === category &&
          (q.length === 0 ||
            def.title.toLowerCase().includes(q) ||
            def.description.toLowerCase().includes(q)),
      ),
    })).filter((group) => group.items.length > 0);
  }, [paletteQuery]);

  const errorCount = compileResult.diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = compileResult.diagnostics.filter((d) => d.severity === 'warning').length;
  const codeLines = useMemo(() => activeCode.replace(/\n$/, '').split('\n'), [activeCode]);

  return (
    <div className="flex flex-col w-full h-full bg-[#141418] text-zinc-100 select-none">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setPaletteOpen((v) => !v)}
            title="Toggle Node Library"
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] cursor-pointer ${
              paletteOpen
                ? 'bg-violet-600/25 text-violet-200 border border-violet-500/40'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
            Nodes
          </button>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-zinc-400">Material:</span>
            <input
              type="text"
              value={materialName}
              onChange={(e) => dispatch({ type: 'SET_MATERIAL_NAME', name: e.target.value })}
              className="w-44 h-6 px-2 rounded bg-[#111116] border border-zinc-700/80 text-[11px] font-mono text-zinc-100 outline-none focus:border-violet-500"
              aria-label="Material struct name"
            />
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

        <div className="flex items-center gap-2 shrink-0">
          {compileResult.ok ? (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono">
              <CheckCircle2 className="w-3 h-3" />
              OK · {compileResult.stats.constantCount} const ({compileResult.stats.constantBytes} B)
            </span>
          ) : (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-mono">
              <AlertCircle className="w-3 h-3" />
              {errorCount} Error{errorCount === 1 ? '' : 's'}
            </span>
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

      {/* Main Workspace: Node Palette + ReactFlow Canvas + Live HLSL Preview */}
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        {/* Left Node Palette */}
        {paletteOpen && (
          <aside className="w-48 shrink-0 flex flex-col border-r border-zinc-800 bg-[#17171d]">
            <div className="p-2 border-b border-zinc-800">
              <div className="flex items-center gap-1.5 px-2 h-6 rounded bg-[#111116] border border-zinc-700/80">
                <Search className="w-3 h-3 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder="Filter nodes..."
                  className="w-full bg-transparent text-[11px] text-zinc-200 outline-none placeholder:text-zinc-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-3">
              {filteredCatalogByCategory.map(({ category, items }) => {
                const meta = CATEGORY_META[category];
                return (
                  <div key={category} className="space-y-1">
                    <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: meta.accent }}
                      />
                      {meta.label}
                    </div>
                    <div className="space-y-0.5">
                      {items.map((def) => (
                        <button
                          key={def.kind}
                          type="button"
                          title={def.description}
                          onClick={() => handleAddNode(def.kind)}
                          className="w-full flex items-center justify-between px-2 py-1 rounded text-left text-[11px] text-zinc-200 hover:bg-zinc-800/90 cursor-pointer group"
                        >
                          <span className="truncate">{def.title}</span>
                          <Plus className="w-3 h-3 text-zinc-500 group-hover:text-violet-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Center Node Graph Canvas */}
        <div className="relative flex-1 min-w-0 h-full bg-[#121217]">
          <MaterialNodeContext.Provider value={nodeContextValue}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={handleConnect}
              onReconnectStart={handleReconnectStart}
              onReconnect={handleReconnect}
              onReconnectEnd={handleReconnectEnd}
              onEdgeDoubleClick={handleEdgeDoubleClick}
              onEdgeContextMenu={handleEdgeContextMenu}
              isValidConnection={isValidConnection}
              edgesReconnectable
              edgesFocusable
              elevateEdgesOnSelect
              reconnectRadius={24}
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

          <div className="pointer-events-none absolute bottom-2 left-12 px-2 py-0.5 rounded bg-[#17171d]/85 border border-zinc-800/90 text-[10px] text-zinc-400">
            Disconnect wire: drag endpoint off · double-click · right-click · select + Del
          </div>
        </div>

        {/* Right Live HLSL / C++ Code Preview Pane */}
        <section className="w-[42%] min-w-[340px] max-w-[640px] shrink-0 flex flex-col border-l border-zinc-800 bg-[#141419]">
          {/* Preview Header & Mode Tabs */}
          <div className="flex items-center justify-between px-2 py-1 border-b border-zinc-800 bg-[#18181f]">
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

          {/* Code Output */}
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

          {/* Diagnostics & Constant Layout Footer */}
          <div className="border-t border-zinc-800 bg-[#17171d] max-h-44 overflow-y-auto">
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
              <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-1">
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
        </section>
      </div>
    </div>
  );
};
