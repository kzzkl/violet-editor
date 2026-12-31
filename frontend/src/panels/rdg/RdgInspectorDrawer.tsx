import React from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Flame,
  Layers,
  X,
} from 'lucide-react';
import type { RdgGraphSnapshot } from '@/protocol/types';
import {
  RDG_QUEUE_META,
  inspectRdgPass,
  inspectRdgResource,
  type RdgHighlightState,
} from '@/rdg/analysis';
import type { RdgLayoutResult } from '@/rdg/layout';
import type { RdgLifetimeSummary } from '@/rdg/lifetime';

interface RdgInspectorDrawerProps {
  snapshot: RdgGraphSnapshot;
  layout: RdgLayoutResult;
  lifetimes: RdgLifetimeSummary;
  highlight: RdgHighlightState;
  open: boolean;
  onToggleOpen: () => void;
  onClearSelection: () => void;
  onSelectPass: (passId: string) => void;
  onSelectResource: (resource: string) => void;
}

export const RdgInspectorDrawer: React.FC<RdgInspectorDrawerProps> = ({
  snapshot,
  layout,
  lifetimes,
  highlight,
  open,
  onToggleOpen,
  onClearSelection,
  onSelectPass,
  onSelectResource,
}) => {
  const passNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const pass of snapshot.passes) {
      map.set(pass.id, pass.name);
    }
    return map;
  }, [snapshot.passes]);

  const passInspection = highlight.selectedPassId
    ? inspectRdgPass(snapshot, layout, highlight.selectedPassId)
    : null;

  const resourceInspection = highlight.selectedResource
    ? inspectRdgResource(snapshot, lifetimes, highlight.selectedResource)
    : null;

  const headerTitle = passInspection
    ? `Pass: ${passInspection.pass.name}`
    : resourceInspection
      ? `Resource: ${resourceInspection.resource}`
      : 'Frame Summary & Critical Path';

  return (
    <div className="border-t border-zinc-800 bg-[#17171f] text-zinc-200 shrink-0 select-none">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800/70">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onToggleOpen}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200 hover:text-white cursor-pointer truncate"
          >
            {open ? (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            )}
            <span className="truncate">{headerTitle}</span>
          </button>

          {highlight.matchedResources.length > 1 && (
            <div className="flex items-center gap-1">
              {highlight.matchedResources.map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => onSelectResource(res)}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono cursor-pointer ${
                    highlight.selectedResource === res
                      ? 'bg-violet-600/35 text-violet-200 border border-violet-500/50'
                      : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {res}
                </button>
              ))}
            </div>
          )}

          {highlight.active && (
            <button
              type="button"
              onClick={onClearSelection}
              title="Clear selection"
              className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
              Clear
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-[10px] font-mono text-zinc-400 shrink-0">
          <span>{snapshot.passes.length} passes</span>
          <span>{snapshot.edges.length} edges</span>
          <span>{layout.layerCount} layers</span>
          <span className="text-violet-300">{layout.totalTimeMs.toFixed(2)} ms</span>
          <span className="flex items-center gap-0.5 text-amber-300" title="Critical path duration">
            <Flame className="w-3 h-3" />
            {layout.criticalPathTimeMs.toFixed(2)} ms
          </span>
        </div>
      </div>

      {/* Collapsible Detail Body */}
      {open && (
        <div className="px-3 py-2 max-h-40 overflow-y-auto text-[11px]">
          {passInspection ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono">
                <span
                  className="px-1.5 py-0.5 rounded font-semibold"
                  style={{
                    backgroundColor: RDG_QUEUE_META[passInspection.pass.queue].badgeBg,
                    color: RDG_QUEUE_META[passInspection.pass.queue].color,
                  }}
                >
                  {RDG_QUEUE_META[passInspection.pass.queue].label.toUpperCase()}
                </span>
                <span className="text-zinc-100 font-semibold">
                  {passInspection.pass.timeMs.toFixed(2)} ms
                </span>
                <span className="text-zinc-400">
                  ({passInspection.timeSharePct.toFixed(1)}% of {layout.totalTimeMs.toFixed(2)} ms)
                </span>
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                  Layer {passInspection.layer}
                </span>
                {passInspection.isCriticalPath && (
                  <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                    <Flame className="w-3 h-3" />
                    Critical Path
                  </span>
                )}
                <span className="text-sky-300">
                  Upstream: {passInspection.upstreamPassIds.length}
                </span>
                <span className="text-emerald-300">
                  Downstream: {passInspection.downstreamPassIds.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Reads ({passInspection.pass.reads.length})
                  </div>
                  {passInspection.pass.reads.length === 0 ? (
                    <span className="text-[10px] font-mono text-zinc-500">None</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {passInspection.pass.reads.map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => onSelectResource(res)}
                          className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-[10px] font-mono text-sky-200 cursor-pointer"
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Writes ({passInspection.pass.writes.length})
                  </div>
                  {passInspection.pass.writes.length === 0 ? (
                    <span className="text-[10px] font-mono text-zinc-500">None</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {passInspection.pass.writes.map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => onSelectResource(res)}
                          className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-mono text-emerald-200 cursor-pointer"
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : resourceInspection ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono">
                <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-violet-200 font-semibold">
                  {resourceInspection.resource}
                </span>

                {resourceInspection.aliasingLane !== null ? (
                  <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                    <Layers className="w-3 h-3" />
                    Transient · Lane #{resourceInspection.aliasingLane}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                    {resourceInspection.kind === 'external_input'
                      ? 'External Input'
                      : resourceInspection.kind === 'external_output'
                        ? 'External Output'
                        : 'Persistent'}
                  </span>
                )}

                {resourceInspection.firstPassIndex !== null &&
                  resourceInspection.lastPassIndex !== null && (
                    <span className="text-zinc-300">
                      Lifetime: P{resourceInspection.firstPassIndex} → P
                      {resourceInspection.lastPassIndex} ({resourceInspection.spanLength}{' '}
                      {resourceInspection.spanLength === 1 ? 'pass' : 'passes'})
                    </span>
                  )}

                <span className="text-zinc-400">
                  Carrying Edges: {resourceInspection.carryingEdgeIds.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Producers / Writers ({resourceInspection.producerPassIds.length})
                  </div>
                  {resourceInspection.producerPassIds.length === 0 ? (
                    <span className="text-[10px] font-mono text-zinc-500">
                      External (no writer pass in snapshot)
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {resourceInspection.producerPassIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onSelectPass(id)}
                          className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-mono text-emerald-200 cursor-pointer"
                        >
                          {passNameById.get(id) ?? id}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Consumers / Readers ({resourceInspection.consumerPassIds.length})
                  </div>
                  {resourceInspection.consumerPassIds.length === 0 ? (
                    <span className="text-[10px] font-mono text-zinc-500">
                      External output (no reader pass in snapshot)
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {resourceInspection.consumerPassIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onSelectPass(id)}
                          className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-[10px] font-mono text-sky-200 cursor-pointer"
                        >
                          {passNameById.get(id) ?? id}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-zinc-400">
                <span>
                  Click any <strong className="text-zinc-200">Pass</strong>,{' '}
                  <strong className="text-zinc-200">Edge</strong>, or{' '}
                  <strong className="text-zinc-200">Resource</strong> to inspect producer/consumer
                  chains.
                </span>
                <span className="font-mono">
                  Transient Aliasing:{' '}
                  <strong className="text-violet-300">
                    {lifetimes.transientCount} → {lifetimes.aliasingLanes.length} lanes
                  </strong>{' '}
                  (peak {lifetimes.peakConcurrentTransients})
                </span>
              </div>

              {layout.criticalPathPassIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
                  <span className="flex items-center gap-1 text-amber-300 mr-1">
                    <Flame className="w-3 h-3" />
                    Critical Path:
                  </span>
                  {layout.criticalPathPassIds.map((id, idx) => (
                    <React.Fragment key={id}>
                      <button
                        type="button"
                        onClick={() => onSelectPass(id)}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-violet-600/30 text-zinc-200 cursor-pointer"
                      >
                        {passNameById.get(id) ?? id}
                      </button>
                      {idx + 1 < layout.criticalPathPassIds.length && (
                        <ArrowRight className="w-2.5 h-2.5 text-zinc-500" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
