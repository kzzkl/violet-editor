import React, { useMemo, useState } from 'react';
import { Layers, Search } from 'lucide-react';
import { RDG_QUEUE_META, type RdgHighlightState } from '@/rdg/analysis';
import type { RdgLifetimeSummary, RdgResourceLifetime } from '@/rdg/lifetime';

interface RdgLifetimeViewProps {
  lifetimes: RdgLifetimeSummary;
  highlight: RdgHighlightState;
  onSelectResource: (resource: string) => void;
  onSelectPass: (passId: string) => void;
}

type GroupingMode = 'resources' | 'lanes';

const LANE_PALETTE = [
  '#8b5cf6',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#14b8a6',
  '#6366f1',
  '#f97316',
];

function laneColor(laneIndex: number | null): string {
  if (laneIndex === null) return '#71717a';
  return LANE_PALETTE[laneIndex % LANE_PALETTE.length];
}

export const RdgLifetimeView: React.FC<RdgLifetimeViewProps> = ({
  lifetimes,
  highlight,
  onSelectResource,
  onSelectPass,
}) => {
  const [grouping, setGrouping] = useState<GroupingMode>('resources');
  const [query, setQuery] = useState('');

  const { orderedPasses, resources, aliasingLanes } = lifetimes;
  const passCount = orderedPasses.length;

  const filteredResources = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return resources;
    return resources.filter((res) => res.name.toLowerCase().includes(q));
  }, [query, resources]);

  const externalResources = useMemo(
    () => filteredResources.filter((r) => r.aliasingLane === null),
    [filteredResources],
  );

  const filteredLanes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return aliasingLanes;
    return aliasingLanes
      .map((lane) => ({
        ...lane,
        resources: lane.resources.filter((res) => res.name.toLowerCase().includes(q)),
      }))
      .filter((lane) => lane.resources.length > 0);
  }, [aliasingLanes, query]);

  if (passCount === 0) {
    return (
      <div className="flex items-center justify-center w-full h-full text-xs text-zinc-500">
        No render passes in active RDG snapshot.
      </div>
    );
  }

  const gridTemplateColumns = `repeat(${passCount}, minmax(88px, 1fr))`;

  const renderResourceBadge = (res: RdgResourceLifetime) => {
    if (res.aliasingLane !== null) {
      const color = laneColor(res.aliasingLane);
      return (
        <span
          className="px-1.5 py-[1px] rounded text-[9px] font-mono font-semibold shrink-0"
          style={{ backgroundColor: `${color}26`, color }}
          title={`Transient Memory Aliasing Lane #${res.aliasingLane}`}
        >
          L{res.aliasingLane}
        </span>
      );
    }
    return (
      <span
        className="px-1.5 py-[1px] rounded text-[9px] font-mono shrink-0 bg-zinc-800 text-zinc-400"
        title={
          res.kind === 'external_input'
            ? 'External / Imported Input'
            : res.kind === 'external_output'
              ? 'External / Exported Output'
              : 'Read before Write (Persistent)'
        }
      >
        {res.kind === 'external_input' ? 'EXT IN' : res.kind === 'external_output' ? 'EXT OUT' : 'PERSIST'}
      </span>
    );
  };

  return (
    <div className="flex flex-col w-full h-full bg-[#121217] text-zinc-200 select-none">
      {/* Sub-toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800 bg-[#16161d] shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded bg-[#111116] p-0.5 border border-zinc-800">
            <button
              type="button"
              onClick={() => setGrouping('resources')}
              className={`px-2 py-0.5 rounded text-[10.5px] cursor-pointer ${
                grouping === 'resources'
                  ? 'bg-violet-600/30 text-violet-200 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              By Resource ({resources.length})
            </button>
            <button
              type="button"
              onClick={() => setGrouping('lanes')}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] cursor-pointer ${
                grouping === 'lanes'
                  ? 'bg-violet-600/30 text-violet-200 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3 h-3" />
              Aliasing Lanes ({aliasingLanes.length})
            </button>
          </div>

          <div className="flex items-center gap-1.5 px-2 h-6 rounded bg-[#111116] border border-zinc-700/80 w-44">
            <Search className="w-3 h-3 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter resources..."
              className="w-full bg-transparent text-[11px] text-zinc-200 outline-none placeholder:text-zinc-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-[10px] font-mono text-zinc-400">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Write
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" /> Read
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-500 inline-block" /> R+W
          </span>
          <span className="text-zinc-600">|</span>
          <span>
            Transient: <strong className="text-zinc-200">{lifetimes.transientCount}</strong> →{' '}
            <strong className="text-violet-300">{aliasingLanes.length} lanes</strong>
            {lifetimes.aliasedSlotSavings > 0 && (
              <span className="text-emerald-400 ml-1">
                (-{lifetimes.aliasedSlotSavings} slots)
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Scrollable Timeline Matrix */}
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="min-w-max">
          {/* Sticky Topological Pass Header */}
          <div className="sticky top-0 z-10 flex border-b border-zinc-800 bg-[#181820]">
            <div className="w-56 shrink-0 px-3 py-2 border-r border-zinc-800 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>{grouping === 'resources' ? 'Resource' : 'Aliasing Lane'}</span>
              <span className="font-mono text-zinc-500">Span</span>
            </div>
            <div className="flex-1 grid" style={{ gridTemplateColumns }}>
              {orderedPasses.map((pass, idx) => {
                const queueMeta = RDG_QUEUE_META[pass.queue];
                const isSelectedPass = highlight.selectedPassId === pass.id;
                return (
                  <button
                    key={pass.id}
                    type="button"
                    onClick={() => onSelectPass(pass.id)}
                    title={`${pass.name} (${pass.queue}, ${pass.timeMs.toFixed(2)} ms)`}
                    className={`px-1.5 py-1.5 text-left border-r border-zinc-800/70 hover:bg-zinc-800/70 cursor-pointer transition-colors ${
                      isSelectedPass ? 'bg-violet-500/20' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-[9.5px] font-mono text-zinc-500">
                      <span>P{idx}</span>
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: queueMeta.color }}
                      />
                    </div>
                    <div className="text-[10px] font-medium text-zinc-200 truncate mt-0.5">
                      {pass.name}
                    </div>
                    <div className="text-[9px] font-mono text-zinc-400">
                      {pass.timeMs.toFixed(2)} ms
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grouping Mode 1: One Row per Resource */}
          {grouping === 'resources' && (
            <div className="divide-y divide-zinc-800/60">
              {filteredResources.map((res) => {
                const isSelected = highlight.matchedResources.includes(res.name);
                const writeSet = new Set(res.writePassIndices);
                const readSet = new Set(res.readPassIndices);
                const accent = laneColor(res.aliasingLane);

                return (
                  <div
                    key={res.name}
                    onClick={() => onSelectResource(res.name)}
                    className={`flex items-center cursor-pointer transition-colors ${
                      isSelected ? 'bg-violet-500/15' : 'hover:bg-zinc-900/70'
                    }`}
                  >
                    <div className="w-56 shrink-0 px-3 py-1.5 border-r border-zinc-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {renderResourceBadge(res)}
                        <span
                          className={`text-[11px] font-mono truncate ${
                            isSelected ? 'text-violet-200 font-semibold' : 'text-zinc-200'
                          }`}
                          title={res.name}
                        >
                          {res.name}
                        </span>
                      </div>
                      <span className="text-[9.5px] font-mono text-zinc-500 shrink-0">
                        P{res.firstPassIndex}–P{res.lastPassIndex}
                      </span>
                    </div>

                    <div className="flex-1 grid relative py-1" style={{ gridTemplateColumns }}>
                      {/* Continuous live-span bar behind cells */}
                      <div
                        className="pointer-events-none absolute top-1.5 bottom-1.5 rounded-sm"
                        style={{
                          left: `calc(${(res.firstPassIndex / passCount) * 100}% + 4px)`,
                          width: `calc(${(res.spanLength / passCount) * 100}% - 8px)`,
                          backgroundColor: `${accent}22`,
                          border: `1px solid ${isSelected ? '#c4b5fd' : `${accent}66`}`,
                        }}
                      />

                      {orderedPasses.map((pass, passIdx) => {
                        const isWrite = writeSet.has(passIdx);
                        const isRead = readSet.has(passIdx);
                        const isPassSelected = highlight.selectedPassId === pass.id;

                        return (
                          <div
                            key={pass.id}
                            className={`h-6 flex items-center justify-center border-r border-zinc-800/40 relative ${
                              isPassSelected ? 'bg-violet-500/10' : ''
                            }`}
                          >
                            {isWrite && isRead ? (
                              <span
                                title={`${pass.name} reads & writes ${res.name}`}
                                className="px-1.5 py-[1px] rounded text-[9px] font-mono font-bold bg-fuchsia-500/85 text-white z-[1]"
                              >
                                RW
                              </span>
                            ) : isWrite ? (
                              <span
                                title={`${pass.name} writes ${res.name}`}
                                className="px-1.5 py-[1px] rounded text-[9px] font-mono font-bold bg-emerald-500/85 text-zinc-950 z-[1]"
                              >
                                W
                              </span>
                            ) : isRead ? (
                              <span
                                title={`${pass.name} reads ${res.name}`}
                                className="px-1.5 py-[1px] rounded text-[9px] font-mono font-bold bg-sky-500/85 text-zinc-950 z-[1]"
                              >
                                R
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {filteredResources.length === 0 && (
                <div className="p-4 text-center text-xs text-zinc-500">
                  No resources match &ldquo;{query}&rdquo;.
                </div>
              )}
            </div>
          )}

          {/* Grouping Mode 2: Packed Transient Aliasing Lanes */}
          {grouping === 'lanes' && (
            <div className="divide-y divide-zinc-800/60">
              {filteredLanes.map((lane) => {
                const color = laneColor(lane.laneIndex);
                return (
                  <div key={lane.laneIndex} className="flex items-center">
                    <div className="w-56 shrink-0 px-3 py-2 border-r border-zinc-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[11px] font-mono font-semibold text-zinc-200">
                          Transient Lane #{lane.laneIndex}
                        </span>
                      </div>
                      <span className="text-[9.5px] font-mono text-zinc-400">
                        {lane.resources.length} res
                      </span>
                    </div>

                    <div
                      className="flex-1 grid relative py-1.5 min-h-[34px]"
                      style={{ gridTemplateColumns }}
                    >
                      {/* Background column dividers */}
                      {orderedPasses.map((pass, passIdx) => (
                        <div
                          key={pass.id}
                          className={`border-r border-zinc-800/40 absolute top-0 bottom-0 pointer-events-none ${
                            highlight.selectedPassId === pass.id ? 'bg-violet-500/10' : ''
                          }`}
                          style={{
                            left: `${(passIdx / passCount) * 100}%`,
                            width: `${(1 / passCount) * 100}%`,
                          }}
                        />
                      ))}

                      {/* Non-overlapping resource blocks packed onto this lane */}
                      {lane.resources.map((res) => {
                        const isSelected = highlight.matchedResources.includes(res.name);
                        return (
                          <button
                            key={res.name}
                            type="button"
                            onClick={() => onSelectResource(res.name)}
                            title={`${res.name} · P${res.firstPassIndex}–P${res.lastPassIndex} (${res.spanLength} passes)`}
                            style={{
                              gridColumn: `${res.firstPassIndex + 1} / ${res.lastPassIndex + 2}`,
                              backgroundColor: isSelected ? `${color}55` : `${color}2e`,
                              borderColor: isSelected ? '#f4f4f5' : `${color}aa`,
                            }}
                            className="mx-1 px-2 py-1 rounded border text-left text-[10.5px] font-mono text-zinc-100 truncate cursor-pointer hover:brightness-125 transition-all z-[1]"
                          >
                            {res.name}{' '}
                            <span className="text-[9px] text-zinc-300/80">
                              [P{res.firstPassIndex}..P{res.lastPassIndex}]
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {externalResources.length > 0 && (
                <div className="bg-[#15151c]">
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80">
                    External / Persistent Resources ({externalResources.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-2.5">
                    {externalResources.map((res) => {
                      const isSelected = highlight.matchedResources.includes(res.name);
                      return (
                        <button
                          key={res.name}
                          type="button"
                          onClick={() => onSelectResource(res.name)}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[10.5px] font-mono cursor-pointer ${
                            isSelected
                              ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                              : 'bg-[#1a1a23] border-zinc-700/80 text-zinc-300 hover:border-zinc-500'
                          }`}
                        >
                          {renderResourceBadge(res)}
                          <span>{res.name}</span>
                          <span className="text-[9.5px] text-zinc-500">
                            P{res.firstPassIndex}–P{res.lastPassIndex}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
