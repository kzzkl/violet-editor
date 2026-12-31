import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, FileCode2, X } from 'lucide-react';
import { parseStructFields, type StructField } from '@/structLayout';

const SAMPLE_HLSL = `struct foliage_material_constant
{
    float3 tint_color;
    float3 wind_direction;
    float wind_strength;
    uint albedo_texture;
    float roughness;
    uint normal_texture;
};`;

const SAMPLE_CPP = `struct shadow_cascade_constant
{
    violet::mat4f light_vp[4];
    violet::vec4f split_depths;
    violet::vec3f sun_direction;
    float shadow_bias{0.001f};
    std::uint32_t cascade_count{4u};
};`;

export interface PasteStructModalProps {
  onApply: (structName: string | null, fields: StructField[]) => void;
  onClose: () => void;
}

export const PasteStructModal: React.FC<PasteStructModalProps> = ({ onApply, onClose }) => {
  const [source, setSource] = useState(SAMPLE_HLSL);

  const parsed = useMemo(() => parseStructFields(source), [source]);

  return (
    <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-md border border-zinc-700 bg-[#1a1a22] shadow-2xl flex flex-col max-h-[88%] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-[#141418]">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-violet-400" />
            <span className="text-xs font-semibold text-zinc-100">
              Parse HLSL or C++ Struct Definition
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close paste modal"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 space-y-2.5 flex-1 min-h-0 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>
              Paste an HLSL <code className="text-zinc-200">struct</code> /{' '}
              <code className="text-zinc-200">cbuffer</code> or C++20{' '}
              <code className="text-zinc-200">struct</code> (supports{' '}
              <code className="text-zinc-200">violet::vec3f</code>,{' '}
              <code className="text-zinc-200">std::uint32_t</code>,{' '}
              <code className="text-zinc-200">alignas(16)</code>, arrays).
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSource(SAMPLE_HLSL)}
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
              >
                Sample HLSL
              </button>
              <button
                type="button"
                onClick={() => setSource(SAMPLE_CPP)}
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
              >
                Sample C++
              </button>
            </div>
          </div>

          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            rows={10}
            spellCheck={false}
            placeholder="struct my_constant { float3 albedo; uint albedo_texture; };"
            className="w-full p-2.5 rounded bg-[#101015] border border-zinc-700 focus:border-violet-500 font-mono text-[11px] text-zinc-100 outline-none resize-y"
          />

          {/* Live Parse Status */}
          <div className="rounded border border-zinc-800 bg-[#141418] p-2.5 space-y-1.5 text-[11px]">
            {parsed.ok ? (
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Detected <strong className="uppercase">{parsed.detectedLanguage}</strong>
                  {parsed.structName ? (
                    <>
                      {' '}
                      struct <code className="text-violet-300">{parsed.structName}</code>
                    </>
                  ) : null}{' '}
                  — parsed <strong>{parsed.fields.length}</strong> field
                  {parsed.fields.length === 1 ? '' : 's'}.
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{parsed.errors[0] ?? 'Unable to parse struct fields.'}</span>
              </div>
            )}

            {parsed.warnings.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-zinc-800/70">
                {parsed.warnings.map((warn, idx) => (
                  <div key={idx} className="flex items-start gap-1.5 text-amber-300 text-[10px]">
                    <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                    <span>{warn}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-3 py-2 border-t border-zinc-800 bg-[#141418]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!parsed.ok}
            onClick={() => onApply(parsed.structName, parsed.fields)}
            className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-[11px] font-medium text-white cursor-pointer disabled:cursor-default"
          >
            Apply {parsed.ok ? `(${parsed.fields.length} fields)` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};
