import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Folder,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  COMPONENT_TAG_FILTERS,
  buildSceneSnapshot,
  collectExpandableIds,
  computeTagCounts,
  countSceneNodes,
  filterSceneTree,
  findNodeById,
  serializeSceneSnapshot,
} from '@/hierarchy';
import type { ComponentTagCategory } from '@/hierarchy';
import type { EntityTemplateKind, SceneNode } from '@/protocol/types';
import { useEditorStore } from '@/stores/editorStore';

const CREATE_TEMPLATES: ReadonlyArray<{ id: EntityTemplateKind; label: string }> = [
  { id: 'empty', label: 'Empty Entity' },
  { id: 'mesh', label: 'Mesh Entity' },
  { id: 'light', label: 'Light Entity' },
  { id: 'camera', label: 'Camera Entity' },
];

function pickIcon(node: SceneNode) {
  if (node.components.includes('camera_component')) {
    return <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
  }
  if (node.components.includes('light_component')) {
    return <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
  if (node.components.includes('atmosphere_component')) {
    return <Cloud className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
  }
  if (node.components.includes('mesh_component')) {
    return <Box className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
  }
  return <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
}

function renderHighlightedName(name: string, indices?: number[]): React.ReactNode {
  if (!indices || indices.length === 0) {
    return name;
  }
  const matchSet = new Set(indices);
  return name.split('').map((ch, idx) =>
    matchSet.has(idx) ? (
      <span key={idx} className="text-violet-300 font-semibold">
        {ch}
      </span>
    ) : (
      <React.Fragment key={idx}>{ch}</React.Fragment>
    ),
  );
}

interface TreeRowProps {
  node: SceneNode;
  depth: number;
  selectedIdSet: Set<number>;
  primarySelectedId: number | null;
  hiddenIdSet: Set<number>;
  collapsedIds: Set<number>;
  forceExpand: boolean;
  directMatchIds: Set<number>;
  matchIndicesById: Map<number, number[]>;
  isFiltering: boolean;
  onToggleExpand: (id: number) => void;
  onSelect: (id: number, multi: boolean) => void;
  onToggleVisibility: (id: number) => void;
  onContextMenu: (event: React.MouseEvent, node: SceneNode) => void;
}

const TreeRow: React.FC<TreeRowProps> = ({
  node,
  depth,
  selectedIdSet,
  primarySelectedId,
  hiddenIdSet,
  collapsedIds,
  forceExpand,
  directMatchIds,
  matchIndicesById,
  isFiltering,
  onToggleExpand,
  onSelect,
  onToggleVisibility,
  onContextMenu,
}) => {
  const hasChildren = node.children.length > 0;
  const expanded = forceExpand || !collapsedIds.has(node.id);
  const selected = selectedIdSet.has(node.id);
  const isPrimary = node.id === primarySelectedId;
  const hidden = hiddenIdSet.has(node.id);
  const isContextAncestorOnly = isFiltering && !directMatchIds.has(node.id);
  const matchIndices = matchIndicesById.get(node.id);

  return (
    <>
      <div
        className={`group flex items-center gap-1 h-6 pr-2 cursor-pointer text-[11px] select-none ${
          selected
            ? isPrimary
              ? 'bg-violet-600/35 text-white border-l-2 border-violet-400'
              : 'bg-violet-600/20 text-zinc-100 border-l-2 border-violet-400/60'
            : 'text-zinc-300 hover:bg-zinc-800/60 border-l-2 border-transparent'
        } ${hidden ? 'opacity-50' : isContextAncestorOnly ? 'opacity-65' : ''}`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        onClick={(e) => onSelect(node.id, e.ctrlKey || e.metaKey)}
        onContextMenu={(e) => onContextMenu(e, node)}
      >
        <button
          type="button"
          className="w-4 h-4 flex items-center justify-center text-zinc-500 hover:text-zinc-200 shrink-0"
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggleExpand(node.id);
          }}
        >
          {hasChildren ? (
            expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />
          ) : null}
        </button>

        {pickIcon(node)}

        <span className={`truncate flex-1 ${hidden ? 'line-through italic' : ''}`}>
          {renderHighlightedName(node.name, matchIndices)}
        </span>

        <button
          type="button"
          title={hidden ? 'Show entity' : 'Hide entity'}
          aria-label={hidden ? `Show ${node.name}` : `Hide ${node.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleVisibility(node.id);
          }}
          className={`w-4 h-4 flex items-center justify-center rounded cursor-pointer shrink-0 ${
            hidden
              ? 'text-amber-400/90 hover:text-amber-300'
              : 'opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-zinc-200'
          }`}
        >
          {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        </button>

        <span className="text-[10px] font-mono text-zinc-500 shrink-0">#{node.id}</span>
      </div>
      {hasChildren &&
        expanded &&
        node.children.map((child) => (
          <TreeRow
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedIdSet={selectedIdSet}
            primarySelectedId={primarySelectedId}
            hiddenIdSet={hiddenIdSet}
            collapsedIds={collapsedIds}
            forceExpand={forceExpand}
            directMatchIds={directMatchIds}
            matchIndicesById={matchIndicesById}
            isFiltering={isFiltering}
            onToggleExpand={onToggleExpand}
            onSelect={onSelect}
            onToggleVisibility={onToggleVisibility}
            onContextMenu={onContextMenu}
          />
        ))}
    </>
  );
};

interface ContextMenuState {
  x: number;
  y: number;
  node: SceneNode;
}

export const HierarchyPanel: React.FC = () => {
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<ComponentTagCategory>('all');
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(() => new Set());
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  const scene = useEditorStore((s) => s.scene);
  const selectedEntityId = useEditorStore((s) => s.selectedEntityId);
  const selectedEntityIds = useEditorStore((s) => s.selectedEntityIds);
  const hiddenEntityIds = useEditorStore((s) => s.hiddenEntityIds);
  const selectEntity = useEditorStore((s) => s.selectEntity);
  const createEntity = useEditorStore((s) => s.createEntity);
  const duplicateEntity = useEditorStore((s) => s.duplicateEntity);
  const deleteEntity = useEditorStore((s) => s.deleteEntity);
  const toggleEntityVisibility = useEditorStore((s) => s.toggleEntityVisibility);
  const inspectAllSceneEntities = useEditorStore((s) => s.inspectAllSceneEntities);

  const isFiltering = query.trim().length > 0 || activeTag !== 'all';

  const filtered = useMemo(
    () => filterSceneTree(scene, query, activeTag),
    [scene, query, activeTag],
  );

  const tagCounts = useMemo(() => computeTagCounts(scene), [scene]);
  const totalEntities = useMemo(() => countSceneNodes(scene), [scene]);
  const selectedIdSet = useMemo(() => new Set(selectedEntityIds), [selectedEntityIds]);
  const hiddenIdSet = useMemo(() => new Set(hiddenEntityIds), [hiddenEntityIds]);
  const primaryNode = useMemo(
    () => (selectedEntityId !== null ? findNodeById(scene, selectedEntityId) : null),
    [scene, selectedEntityId],
  );

  useEffect(() => {
    if (!createMenuOpen && !contextMenu) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (createMenuOpen && createMenuRef.current && !createMenuRef.current.contains(target)) {
        setCreateMenuOpen(false);
      }
      if (contextMenu && contextMenuRef.current && !contextMenuRef.current.contains(target)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCreateMenuOpen(false);
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [createMenuOpen, contextMenu]);

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const handleToggleExpand = (id: number) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    setCollapsedIds(new Set());
  };

  const handleCollapseAll = () => {
    setCollapsedIds(new Set(collectExpandableIds(scene)));
  };

  const handleCreate = async (template: EntityTemplateKind, parentId: number | null) => {
    setCreateMenuOpen(false);
    setContextMenu(null);
    if (parentId !== null) {
      setCollapsedIds((prev) => {
        if (!prev.has(parentId)) return prev;
        const next = new Set(prev);
        next.delete(parentId);
        return next;
      });
    }
    await createEntity({ parentId, template });
  };

  const handleExportSnapshot = async () => {
    const componentsById = await inspectAllSceneEntities();
    const snapshot = buildSceneSnapshot(scene, componentsById, hiddenEntityIds);
    const json = serializeSceneSnapshot(snapshot);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'violet-scene.scene.json';
    link.click();
    URL.revokeObjectURL(url);
    setExportNotice(`Exported ${totalEntities} entities`);
  };

  const handleRowContextMenu = (event: React.MouseEvent, node: SceneNode) => {
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 190;
    const menuHeight = 220;
    const x = Math.min(event.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(event.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ x, y, node });
  };

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21] relative">
      {/* Search + Action Toolbar */}
      <div className="p-2 border-b border-zinc-800 space-y-1.5 bg-[#17171d]">
        <div className="flex items-center gap-1">
          <div className="flex items-center gap-1.5 flex-1 min-w-0 h-6 px-2 rounded bg-[#141418] border border-zinc-700/70 focus-within:border-violet-500">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Fuzzy search entities or #id..."
              className="w-full bg-transparent text-[11px] text-zinc-200 placeholder-zinc-500 outline-none min-w-0"
            />
            {query.length > 0 && (
              <button
                type="button"
                title="Clear search"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div ref={createMenuRef} className="relative shrink-0">
            <button
              type="button"
              title="Create entity"
              aria-label="Create entity"
              onClick={() => setCreateMenuOpen((open) => !open)}
              className="h-6 px-1.5 rounded bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/40 text-violet-200 flex items-center gap-0.5 text-[11px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {createMenuOpen && (
              <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded bg-[#18181f] border border-zinc-700 shadow-xl py-1 text-[11px]">
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
                  Create at Root
                </div>
                {CREATE_TEMPLATES.map((tpl) => (
                  <button
                    key={`root-${tpl.id}`}
                    type="button"
                    onClick={() => void handleCreate(tpl.id, null)}
                    className="w-full px-2.5 py-1 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
                {primaryNode && (
                  <>
                    <div className="px-2.5 py-1 mt-1 text-[10px] uppercase tracking-wider text-zinc-500 border-y border-zinc-800 truncate">
                      Child of {primaryNode.name}
                    </div>
                    {CREATE_TEMPLATES.map((tpl) => (
                      <button
                        key={`child-${tpl.id}`}
                        type="button"
                        onClick={() => void handleCreate(tpl.id, primaryNode.id)}
                        className="w-full px-2.5 py-1 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
                      >
                        Child {tpl.label}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            title="Expand all"
            aria-label="Expand all"
            onClick={handleExpandAll}
            className="h-6 w-6 rounded bg-[#141418] hover:bg-zinc-800 border border-zinc-700/70 text-zinc-400 hover:text-zinc-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <ChevronsUpDown className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Collapse all"
            aria-label="Collapse all"
            onClick={handleCollapseAll}
            className="h-6 w-6 rounded bg-[#141418] hover:bg-zinc-800 border border-zinc-700/70 text-zinc-400 hover:text-zinc-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <ChevronsDownUp className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Export scene JSON snapshot"
            aria-label="Export scene JSON snapshot"
            onClick={() => void handleExportSnapshot()}
            className="h-6 w-6 rounded bg-[#141418] hover:bg-zinc-800 border border-zinc-700/70 text-zinc-400 hover:text-violet-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Component Tag Filter Chips */}
        <div className="flex items-center flex-wrap gap-1">
          {COMPONENT_TAG_FILTERS.map((tag) => {
            const active = activeTag === tag.id;
            const count = tagCounts[tag.id];
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => setActiveTag(tag.id)}
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-600/30 border-violet-400/80 text-violet-100'
                    : 'bg-[#141418] border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                }`}
              >
                {tag.label}
                <span className="ml-1 text-[9px] font-mono opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tree Body */}
      <div className="flex-1 overflow-y-auto py-1">
        {filtered.nodes.length === 0 ? (
          <div className="px-3 py-6 text-center text-[11px] text-zinc-500">
            No entities match current filter.
          </div>
        ) : (
          filtered.nodes.map((node) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={0}
              selectedIdSet={selectedIdSet}
              primarySelectedId={selectedEntityId}
              hiddenIdSet={hiddenIdSet}
              collapsedIds={collapsedIds}
              forceExpand={isFiltering}
              directMatchIds={filtered.directMatchIds}
              matchIndicesById={filtered.matchIndicesById}
              isFiltering={isFiltering}
              onToggleExpand={handleToggleExpand}
              onSelect={(id, multi) => void selectEntity(id, { multi })}
              onToggleVisibility={toggleEntityVisibility}
              onContextMenu={handleRowContextMenu}
            />
          ))
        )}
      </div>

      {/* Status Footer */}
      <div className="flex items-center justify-between px-2.5 py-1 border-t border-zinc-800 bg-[#17171d] text-[10px] text-zinc-500">
        <span>
          {isFiltering
            ? `${filtered.totalMatches}/${totalEntities} matching`
            : `${totalEntities} entities`}
          {hiddenEntityIds.length > 0 ? ` · ${hiddenEntityIds.length} hidden` : ''}
        </span>
        <span className="truncate ml-2">
          {exportNotice ? (
            <span className="text-emerald-400">{exportNotice}</span>
          ) : selectedEntityIds.length > 1 ? (
            <span className="text-violet-300 font-medium">
              {selectedEntityIds.length} selected
            </span>
          ) : (
            'Ctrl+Click multi-select'
          )}
        </span>
      </div>

      {/* Row Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-48 rounded bg-[#18181f] border border-zinc-700 shadow-2xl py-1 text-[11px]"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold text-zinc-400 border-b border-zinc-800 truncate">
            {contextMenu.node.name} <span className="font-mono text-zinc-500">#{contextMenu.node.id}</span>
          </div>

          <button
            type="button"
            onClick={() => void handleCreate('mesh', contextMenu.node.id)}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-violet-400" />
            <span>Add Child Mesh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCreate('empty', contextMenu.node.id)}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-zinc-400" />
            <span>Add Empty Child</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const targetId = contextMenu.node.id;
              setContextMenu(null);
              void duplicateEntity(targetId);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-sky-400" />
            <span>Duplicate Entity</span>
          </button>
          <button
            type="button"
            onClick={() => {
              toggleEntityVisibility(contextMenu.node.id);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-zinc-200 hover:bg-violet-600/25 cursor-pointer"
          >
            {hiddenIdSet.has(contextMenu.node.id) ? (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                <span>Show Entity</span>
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                <span>Hide Entity</span>
              </>
            )}
          </button>

          <div className="my-1 border-t border-zinc-800" />

          <button
            type="button"
            onClick={() => {
              const targetId = contextMenu.node.id;
              setContextMenu(null);
              void deleteEntity(targetId);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-rose-400 hover:bg-rose-500/20 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Entity</span>
          </button>
        </div>
      )}
    </div>
  );
};
