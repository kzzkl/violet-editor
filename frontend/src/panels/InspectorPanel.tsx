import React, { useMemo, useState } from 'react';
import { GitCompareArrows, Layers, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { CollapsibleSection, SchemaPropertyRow } from '@/components/controls/PropertyControls';
import { isPropertyModified } from '@/components/controls/controlHelpers';
import {
  computeMultiEntityDiff,
  findNodeById,
  formatPropertyValueSummary,
} from '@/hierarchy';
import type { InspectedEntityBundle } from '@/hierarchy';
import { useEditorStore } from '@/stores/editorStore';

export const InspectorPanel: React.FC = () => {
  const [showDiffBreakdown, setShowDiffBreakdown] = useState(true);

  const scene = useEditorStore((s) => s.scene);
  const selectedEntityId = useEditorStore((s) => s.selectedEntityId);
  const selectedEntityIds = useEditorStore((s) => s.selectedEntityIds);
  const components = useEditorStore((s) => s.inspectedComponents);
  const inspectedComponentsById = useEditorStore((s) => s.inspectedComponentsById);
  const selectEntity = useEditorStore((s) => s.selectEntity);
  const setEntityProperty = useEditorStore((s) => s.setEntityProperty);
  const setMultiEntityProperty = useEditorStore((s) => s.setMultiEntityProperty);

  const isMultiSelect = selectedEntityIds.length > 1;

  const selectedNode = useMemo(
    () => (selectedEntityId !== null ? findNodeById(scene, selectedEntityId) : null),
    [scene, selectedEntityId],
  );

  const multiBundles = useMemo<InspectedEntityBundle[]>(() => {
    if (!isMultiSelect) return [];
    return selectedEntityIds.map((id) => ({
      id,
      name: findNodeById(scene, id)?.name ?? `Entity #${id}`,
      components: inspectedComponentsById[id] ?? [],
    }));
  }, [isMultiSelect, selectedEntityIds, scene, inspectedComponentsById]);

  const sharedDiffs = useMemo(
    () => (isMultiSelect ? computeMultiEntityDiff(multiBundles) : []),
    [isMultiSelect, multiBundles],
  );

  const totalMixedProps = useMemo(
    () => sharedDiffs.reduce((acc, comp) => acc + comp.mixedCount, 0),
    [sharedDiffs],
  );

  const modifiedPropsCount = useMemo(() => {
    if (isMultiSelect) return 0;
    let count = 0;
    for (const comp of components) {
      for (const prop of comp.properties) {
        if (isPropertyModified(prop)) {
          count += 1;
        }
      }
    }
    return count;
  }, [isMultiSelect, components]);

  const handleResetAllModified = () => {
    for (const comp of components) {
      for (const prop of comp.properties) {
        if (!prop.readOnly && prop.defaultValue !== undefined && isPropertyModified(prop)) {
          void setEntityProperty(comp.component, prop.key, structuredClone(prop.defaultValue));
        }
      }
    }
  };

  if (selectedEntityId === null || selectedEntityIds.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center w-full h-full bg-[#1b1b21] text-zinc-500 gap-2">
        <SlidersHorizontal className="w-6 h-6 opacity-50" />
        <span className="text-xs">Select an entity in Hierarchy</span>
      </div>
    );
  }

  if (isMultiSelect) {
    return (
      <div className="flex flex-col w-full h-full bg-[#1b1b21]">
        <div className="px-3 py-2 border-b border-zinc-800 bg-[#17171d] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <GitCompareArrows className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span className="text-xs font-semibold text-zinc-100 truncate">
                Comparing {selectedEntityIds.length} Entities
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {totalMixedProps > 0 && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {totalMixedProps} mixed
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowDiffBreakdown((v) => !v)}
                className={`px-1.5 py-0.5 rounded text-[9px] border cursor-pointer ${
                  showDiffBreakdown
                    ? 'bg-violet-600/25 border-violet-500/50 text-violet-200'
                    : 'bg-[#141418] border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {showDiffBreakdown ? 'Hide Diffs' : 'Show Diffs'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {multiBundles.map((bundle) => (
              <button
                key={bundle.id}
                type="button"
                title={`Focus only ${bundle.name}`}
                onClick={() => void selectEntity(bundle.id)}
                className="px-1.5 py-0.5 rounded bg-[#141418] hover:bg-violet-600/25 border border-zinc-700/80 text-[10px] text-zinc-300 hover:text-white cursor-pointer max-w-[140px] truncate"
              >
                <span className="font-mono text-zinc-500 mr-1">#{bundle.id}</span>
                {bundle.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {sharedDiffs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full px-4 text-center text-zinc-500 gap-2">
              <Layers className="w-5 h-5 opacity-50" />
              <span className="text-[11px]">
                Selected entities have no shared components to batch-edit.
              </span>
            </div>
          ) : (
            sharedDiffs.map((comp) => (
              <CollapsibleSection
                key={comp.component}
                title={comp.label}
                trailing={
                  comp.mixedCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-300">
                      {comp.mixedCount} mixed
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-300">
                      Synced
                    </span>
                  )
                }
              >
                {comp.properties.map((diff) => (
                  <div key={diff.prop.key} className="space-y-1">
                    <SchemaPropertyRow
                      prop={diff.prop}
                      mixed={diff.isMixed}
                      onChange={(val) =>
                        void setMultiEntityProperty(comp.component, diff.prop.key, val)
                      }
                    />

                    {diff.isMixed && showDiffBreakdown && (
                      <div className="ml-[128px] rounded bg-[#141419] border border-amber-500/25 px-2 py-1 space-y-1">
                        {diff.samples.map((sample) => (
                          <div
                            key={sample.entityId}
                            className="flex items-center justify-between gap-2 text-[10px]"
                          >
                            <span className="text-zinc-400 truncate max-w-[110px]" title={sample.entityName}>
                              <span className="font-mono text-zinc-500">#{sample.entityId}</span>{' '}
                              {sample.entityName}
                            </span>
                            <span className="font-mono text-amber-200/90 truncate flex-1 text-right">
                              {formatPropertyValueSummary(
                                diff.prop.kind,
                                sample.value,
                                diff.prop.flags,
                              )}
                            </span>
                            {!diff.prop.readOnly && (
                              <button
                                type="button"
                                title={`Apply ${sample.entityName}'s value to all selected entities`}
                                onClick={() =>
                                  void setMultiEntityProperty(
                                    comp.component,
                                    diff.prop.key,
                                    structuredClone(sample.value),
                                  )
                                }
                                className="px-1 py-px rounded bg-zinc-800 hover:bg-violet-600/40 text-zinc-300 hover:text-white text-[9px] cursor-pointer shrink-0"
                              >
                                Sync
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </CollapsibleSection>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-[#17171d]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-zinc-100 truncate">
            {selectedNode?.name ?? `Entity #${selectedEntityId}`}
          </span>
          <span className="text-[10px] font-mono text-zinc-500 shrink-0">
            #{selectedEntityId}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {modifiedPropsCount > 0 && (
            <button
              type="button"
              title="Reset all modified properties on this entity to default"
              onClick={handleResetAllModified}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-[10px] text-violet-200 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Reset ({modifiedPropsCount})</span>
            </button>
          )}
          <span className="text-[10px] font-mono text-zinc-500">
            {components.length} comp
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {components.map((comp) => {
          const compModified = comp.properties.filter((p) => isPropertyModified(p)).length;
          return (
            <CollapsibleSection
              key={comp.component}
              title={comp.label}
              trailing={
                compModified > 0 ? (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-violet-500/20 text-violet-300">
                    {compModified} mod
                  </span>
                ) : undefined
              }
            >
              {comp.properties.map((prop) => (
                <SchemaPropertyRow
                  key={prop.key}
                  prop={prop}
                  onChange={(val) => void setEntityProperty(comp.component, prop.key, val)}
                />
              ))}
            </CollapsibleSection>
          );
        })}
      </div>
    </div>
  );
};
