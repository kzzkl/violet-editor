import React, { useMemo, useState } from 'react';
import { Box, Camera, ChevronDown, ChevronRight, Folder, Search, Sun } from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';
import type { SceneNode } from '@/protocol/types';

function pickIcon(node: SceneNode) {
  if (node.components.includes('camera_component')) {
    return <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
  }
  if (node.components.includes('light_component')) {
    return <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
  if (node.components.includes('mesh_component')) {
    return <Box className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
  }
  return <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
}

interface TreeRowProps {
  node: SceneNode;
  depth: number;
  selectedId: number | null;
  onSelect: (id: number) => void;
}

const TreeRow: React.FC<TreeRowProps> = ({ node, depth, selectedId, onSelect }) => {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = node.children.length > 0;
  const selected = node.id === selectedId;

  return (
    <>
      <div
        className={`flex items-center gap-1 h-6 pr-2 cursor-pointer text-[11px] ${
          selected
            ? 'bg-violet-600/30 text-white border-l-2 border-violet-400'
            : 'text-zinc-300 hover:bg-zinc-800/60 border-l-2 border-transparent'
        }`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        onClick={() => onSelect(node.id)}
      >
        <button
          type="button"
          className="w-4 h-4 flex items-center justify-center text-zinc-500 hover:text-zinc-200"
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) setExpanded((v) => !v);
          }}
        >
          {hasChildren ? (
            expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />
          ) : null}
        </button>
        {pickIcon(node)}
        <span className="truncate flex-1">{node.name}</span>
        <span className="text-[10px] font-mono text-zinc-500">#{node.id}</span>
      </div>
      {hasChildren &&
        expanded &&
        node.children.map((child) => (
          <TreeRow
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        ))}
    </>
  );
};

function filterTree(nodes: SceneNode[], query: string): SceneNode[] {
  if (!query.trim()) return nodes;
  const q = query.toLowerCase();
  const out: SceneNode[] = [];
  for (const node of nodes) {
    const filteredChildren = filterTree(node.children, q);
    if (node.name.toLowerCase().includes(q) || filteredChildren.length > 0) {
      out.push({ ...node, children: filteredChildren });
    }
  }
  return out;
}

export const HierarchyPanel: React.FC = () => {
  const [query, setQuery] = useState('');
  const scene = useEditorStore((s) => s.scene);
  const selectedEntityId = useEditorStore((s) => s.selectedEntityId);
  const selectEntity = useEditorStore((s) => s.selectEntity);

  const visibleNodes = useMemo(() => filterTree(scene, query), [scene, query]);

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      <div className="p-2 border-b border-zinc-800">
        <div className="flex items-center gap-1.5 h-6 px-2 rounded bg-[#141418] border border-zinc-700/70">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter entities..."
            className="w-full bg-transparent text-[11px] text-zinc-200 placeholder-zinc-500 outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {visibleNodes.map((node) => (
          <TreeRow
            key={node.id}
            node={node}
            depth={0}
            selectedId={selectedEntityId}
            onSelect={(id) => void selectEntity(id)}
          />
        ))}
      </div>
    </div>
  );
};
