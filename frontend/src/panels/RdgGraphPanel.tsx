import React, { useMemo } from 'react';
import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react';
import { RefreshCw } from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';

const QUEUE_COLORS: Record<string, string> = {
  graphics: '#8b5cf6',
  compute: '#0ea5e9',
  transfer: '#f59e0b',
};

export const RdgGraphPanel: React.FC = () => {
  const rdgGraph = useEditorStore((s) => s.rdgGraph);
  const refreshRdgGraph = useEditorStore((s) => s.refreshRdgGraph);

  const { nodes, edges } = useMemo(() => {
    if (!rdgGraph) return { nodes: [] as Node[], edges: [] as Edge[] };

    const rfNodes: Node[] = rdgGraph.passes.map((pass, idx) => ({
      id: pass.id,
      position: {
        x: (idx % 3) * 250 + 24,
        y: Math.floor(idx / 3) * 110 + 24,
      },
      data: {
        label: (
          <div className="text-left">
            <div className="text-[11px] font-semibold text-zinc-100">{pass.name}</div>
            <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mt-1">
              <span>{pass.queue.toUpperCase()}</span>
              <span className="text-violet-300">{pass.timeMs.toFixed(2)} ms</span>
            </div>
          </div>
        ),
      },
      style: {
        background: '#1e1e26',
        border: `1px solid ${QUEUE_COLORS[pass.queue] ?? '#52525b'}`,
        borderRadius: 6,
        padding: '6px 10px',
        width: 210,
      },
    }));

    const rfEdges: Edge[] = rdgGraph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.resource,
      animated: true,
      style: { stroke: '#6d28d9' },
      labelStyle: { fill: '#a1a1aa', fontSize: 10 },
      labelBgStyle: { fill: '#141418' },
    }));

    return { nodes: rfNodes, edges: rfEdges };
  }, [rdgGraph]);

  return (
    <div className="flex flex-col w-full h-full bg-[#15151a]">
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d]">
        <span className="text-[11px] font-semibold text-zinc-300">
          Render Dependency Graph ({rdgGraph?.passes.length ?? 0} passes)
        </span>
        <button
          type="button"
          onClick={() => void refreshRdgGraph()}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          Capture
        </button>
      </div>
      <div className="flex-1 w-full h-full">
        <ReactFlow nodes={nodes} edges={edges} fitView colorMode="dark">
          <Background color="#2a2a36" gap={20} />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
};
