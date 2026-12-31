import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Flame } from 'lucide-react';
import {
  RDG_QUEUE_META,
  getHeatmapStyle,
  getPassRole,
  type RdgPassRole,
} from '@/rdg/analysis';
import { useRdgGraphContext } from './RdgGraphContext';
import type { RdgFlowNodeType } from './rdgFlowState';

const ROLE_BADGE: Partial<Record<RdgPassRole, { label: string; className: string }>> = {
  selected: {
    label: 'SEL',
    className: 'bg-violet-500/30 text-violet-200 border border-violet-400/50',
  },
  upstream: {
    label: 'UP',
    className: 'bg-sky-500/25 text-sky-200 border border-sky-400/50',
  },
  downstream: {
    label: 'DOWN',
    className: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50',
  },
  producer: {
    label: 'WRITE',
    className: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50',
  },
  consumer: {
    label: 'READ',
    className: 'bg-sky-500/25 text-sky-200 border border-sky-400/50',
  },
};

const ROLE_RING_CLASS: Record<RdgPassRole, string> = {
  selected: 'ring-2 ring-violet-400/80 shadow-[0_0_16px_rgba(139,92,246,0.35)]',
  upstream: 'ring-1 ring-sky-400/75',
  downstream: 'ring-1 ring-emerald-400/75',
  producer: 'ring-1 ring-emerald-400/80',
  consumer: 'ring-1 ring-sky-400/80',
  dimmed: 'opacity-25',
  normal: '',
};

const RdgPassFlowNodeComponent: React.FC<NodeProps<RdgFlowNodeType>> = ({ data }) => {
  const { colorMode, layout, highlight, criticalPathSet } = useRdgGraphContext();
  const { pass, layer } = data;

  const queueMeta = RDG_QUEUE_META[pass.queue];
  const heatmap = getHeatmapStyle(pass.timeMs, layout.totalTimeMs, layout.maxPassTimeMs);
  const role = getPassRole(pass.id, highlight);
  const isCritical = criticalPathSet.has(pass.id);

  const accentColor = colorMode === 'heatmap' ? heatmap.color : queueMeta.color;
  const barWidthPct = Math.max(3, Math.min(100, heatmap.sharePct));
  const roleBadge = ROLE_BADGE[role];

  return (
    <div
      className={`w-[232px] rounded-md bg-[#1c1c24] text-zinc-100 shadow-md transition-opacity select-none ${ROLE_RING_CLASS[role]}`}
      style={{
        border: `1.5px solid ${role === 'dimmed' ? '#2c2c38' : accentColor}`,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        style={{
          width: 8,
          height: 8,
          background: accentColor,
          border: '1.5px solid #141418',
          left: -4,
        }}
      />

      {/* Header Row */}
      <div
        className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-t-[5px] border-b border-zinc-800/90"
        style={{
          background: `linear-gradient(90deg, ${accentColor}26 0%, #20202a 100%)`,
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: accentColor }}
          />
          <span className="text-[11px] font-semibold text-zinc-100 truncate" title={pass.name}>
            {pass.name}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {roleBadge && (
            <span
              className={`px-1 py-[1px] rounded text-[8.5px] font-mono font-semibold leading-tight ${roleBadge.className}`}
            >
              {roleBadge.label}
            </span>
          )}
          {isCritical && (
            <span
              title="On critical GPU path"
              className="flex items-center text-amber-400"
            >
              <Flame className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>

      {/* Metrics & Proportional GPU Bar */}
      <div className="px-2.5 pt-1.5 pb-2 space-y-1.5">
        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
          <span
            className="px-1.5 py-[1px] rounded text-[9px] font-semibold tracking-wide"
            style={{
              backgroundColor: queueMeta.badgeBg,
              color: queueMeta.color,
            }}
          >
            {queueMeta.shortLabel}
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-200 font-semibold">{pass.timeMs.toFixed(2)} ms</span>
            <span
              className="text-[9.5px]"
              style={{ color: colorMode === 'heatmap' ? heatmap.color : '#a1a1aa' }}
            >
              {heatmap.sharePct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Proportional GPU Time Bar */}
        <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${barWidthPct}%`,
              backgroundColor: accentColor,
            }}
          />
        </div>

        {/* Footer Counts */}
        <div className="flex items-center justify-between text-[9.5px] font-mono text-zinc-400">
          <div className="flex items-center gap-2">
            <span>
              R:<strong className="text-zinc-300 ml-0.5">{pass.reads.length}</strong>
            </span>
            <span>
              W:<strong className="text-zinc-300 ml-0.5">{pass.writes.length}</strong>
            </span>
          </div>
          <span className="text-zinc-500">L{layer}</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        isConnectable={false}
        style={{
          width: 8,
          height: 8,
          background: accentColor,
          border: '1.5px solid #141418',
          right: -4,
        }}
      />
    </div>
  );
};

export const RdgPassFlowNode = memo(RdgPassFlowNodeComponent);
