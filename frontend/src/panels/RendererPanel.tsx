import React from 'react';
import { Sparkles } from 'lucide-react';
import { CollapsibleSection, SchemaPropertyRow } from '@/components/controls/PropertyControls';
import { useEditorStore } from '@/stores/editorStore';
import type { RendererKind } from '@/protocol/types';

export const RendererPanel: React.FC = () => {
  const rendererState = useEditorStore((s) => s.rendererState);
  const setActiveRenderer = useEditorStore((s) => s.setActiveRenderer);
  const setVisibilityRendering = useEditorStore((s) => s.setVisibilityRendering);
  const setFeatureEnabled = useEditorStore((s) => s.setFeatureEnabled);
  const setFeatureParam = useEditorStore((s) => s.setFeatureParam);

  if (!rendererState) {
    return (
      <div className="flex items-center justify-center w-full h-full bg-[#1b1b21] text-zinc-500">
        Waiting for renderer state...
      </div>
    );
  }

  const visibleFeatures = rendererState.features.filter(
    (f) =>
      f.category === 'shared' ||
      (rendererState.activeRenderer === 'deferred' && f.category === 'rasterizer') ||
      (rendererState.activeRenderer === 'path_tracing' && f.category === 'path_tracing'),
  );

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      <div className="p-2.5 border-b border-zinc-800 space-y-2 bg-[#17171d]">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
            <Sparkles className="w-3.5 h-3.5 text-violet-400" />
            Active Renderer
          </span>
          <select
            value={rendererState.activeRenderer}
            onChange={(e) => void setActiveRenderer(e.target.value as RendererKind)}
            className="h-6 px-2 rounded bg-[#141418] border border-zinc-700 text-[11px] text-zinc-100 outline-none focus:border-violet-500"
          >
            <option value="deferred">Rasterizer (Deferred)</option>
            <option value="path_tracing" disabled={!rendererState.pathTracingAvailable}>
              Path Tracing
            </option>
          </select>
        </div>

        {rendererState.activeRenderer === 'deferred' && (
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-400">Visibility Buffer Rendering</span>
            <button
              type="button"
              onClick={() => void setVisibilityRendering(!rendererState.visibilityRendering)}
              className={`w-8 h-4 rounded-full transition-colors flex items-center px-0.5 cursor-pointer ${
                rendererState.visibilityRendering
                  ? 'bg-violet-600 justify-end'
                  : 'bg-zinc-700 justify-start'
              }`}
            >
              <span className="w-3 h-3 rounded-full bg-white shadow" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {visibleFeatures.map((feat) => (
          <CollapsibleSection
            key={feat.id}
            title={feat.label}
            defaultOpen={feat.enabled && feat.properties.length > 0}
            trailing={
              <button
                type="button"
                disabled={!feat.available}
                onClick={() => void setFeatureEnabled(feat.id, !feat.enabled)}
                className={`w-7 h-3.5 rounded-full transition-colors flex items-center px-0.5 cursor-pointer ${
                  feat.enabled ? 'bg-violet-600 justify-end' : 'bg-zinc-700 justify-start'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-white" />
              </button>
            }
          >
            {feat.properties.length === 0 ? (
              <div className="text-[11px] text-zinc-500">No configurable parameters</div>
            ) : (
              feat.properties.map((prop) => (
                <SchemaPropertyRow
                  key={prop.key}
                  prop={prop}
                  onChange={(val) => void setFeatureParam(feat.id, prop.key, val)}
                />
              ))
            )}
          </CollapsibleSection>
        ))}
      </div>
    </div>
  );
};
