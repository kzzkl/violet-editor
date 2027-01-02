import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { X } from 'lucide-react';
import { Color3Input, DragNumberInput, Vec3Input } from '@/components/controls/PropertyControls';
import {
  CATEGORY_META,
  SOCKET_COLORS,
  getEffectiveCustomInputs,
  getNodeDefinition,
  getNodeInputs,
  getNodeOutputs,
} from '@/material/nodeRegistry';
import type {
  CustomHlslInputDef,
  MaterialNodeKind,
  MaterialNodeParams,
  NumericSocketType,
  SamplerPreset,
  SocketType,
} from '@/material/types';
import { InlineRenameLabel } from './InlineRenameLabel';
import { MaterialConstantNode } from './MaterialConstantNode';
import type { MaterialFlowNodeType } from './materialFlowState';
import { useMaterialNodeContext } from './MaterialNodeContext';

const SOCKET_SHORT_LABEL: Record<SocketType, string> = {
  float: 'f',
  float2: 'f2',
  float3: 'f3',
  float4: 'f4',
  uint: 'u32',
  texture2d: 'tex',
};

const PARAM_TYPE_BADGE: Partial<Record<MaterialNodeKind, string>> = {
  param_scalar: 'const float',
  param_vec2: 'const float2',
  param_vec3: 'const float3',
  param_color3: 'const color3',
  param_uint: 'const uint',
  param_texture2d: 'inline tex',
};

const FALLBACK_PRESETS: Array<{
  id: string;
  label: string;
  rgba: [number, number, number, number];
}> = [
  { id: 'white', label: 'Fallback: White (1,1,1,1)', rgba: [1.0, 1.0, 1.0, 1.0] },
  { id: 'normal', label: 'Fallback: Flat Normal', rgba: [0.5, 0.5, 1.0, 1.0] },
  { id: 'black', label: 'Fallback: Black (0,0,0,1)', rgba: [0.0, 0.0, 0.0, 1.0] },
];

function matchFallbackPreset(rgba: [number, number, number, number] | undefined): string {
  if (!rgba) return 'white';
  for (const preset of FALLBACK_PRESETS) {
    if (
      Math.abs(rgba[0] - preset.rgba[0]) < 0.02 &&
      Math.abs(rgba[1] - preset.rgba[1]) < 0.02 &&
      Math.abs(rgba[2] - preset.rgba[2]) < 0.02
    ) {
      return preset.id;
    }
  }
  return 'custom';
}

const SAMPLER_OPTIONS: Array<{ value: SamplerPreset; label: string }> = [
  { value: 'linear_repeat', label: 'Linear Repeat' },
  { value: 'linear_clamp', label: 'Linear Clamp' },
  { value: 'point_repeat', label: 'Point Repeat' },
  { value: 'point_clamp', label: 'Point Clamp' },
];

const NUMERIC_TYPE_OPTIONS: Array<{ value: NumericSocketType; label: string }> = [
  { value: 'float', label: 'float' },
  { value: 'float2', label: 'float2' },
  { value: 'float3', label: 'float3' },
  { value: 'float4', label: 'float4' },
];

const MaterialFlowNodeComponent: React.FC<NodeProps<MaterialFlowNodeType>> = ({
  id,
  data,
  selected,
}) => {
  const { prunedNodeIds, errorNodeIds, onUpdateParams, onDeleteNode, onDisconnectInput } =
    useMaterialNodeContext();

  const hasError = errorNodeIds.has(id);

  // Unified ComfyUI-style Material Constant input bar
  if (data.kind === 'material_constant') {
    return (
      <MaterialConstantNode
        id={id}
        fields={data.params.constantFields ?? []}
        selected={Boolean(selected)}
        hasError={hasError}
      />
    );
  }

  const def = getNodeDefinition(data.kind);
  const inputs = getNodeInputs(data);
  const outputs = getNodeOutputs(data);
  const category = CATEGORY_META[def.category];
  const isOutput = data.kind === 'pbr_output';
  const isCustomHlsl = data.kind === 'custom_hlsl';
  const paramTypeBadge = PARAM_TYPE_BADGE[data.kind];
  const isPruned = prunedNodeIds.has(id);

  const update = (patch: Partial<MaterialNodeParams>) => {
    onUpdateParams(id, patch);
  };

  const renderParamEditor = () => {
    const p = data.params;
    switch (data.kind) {
      case 'param_scalar':
        return (
          <DragNumberInput
            value={p.scalar ?? 0.5}
            step={0.02}
            onChange={(v) => update({ scalar: v })}
          />
        );

      case 'param_vec2': {
        const v2 = p.vec2 ?? [1.0, 1.0];
        return (
          <div className="grid grid-cols-2 gap-1">
            <DragNumberInput
              prefix="X"
              prefixColor="text-rose-400"
              value={v2[0]}
              step={0.05}
              onChange={(v) => update({ vec2: [v, v2[1]] })}
            />
            <DragNumberInput
              prefix="Y"
              prefixColor="text-emerald-400"
              value={v2[1]}
              step={0.05}
              onChange={(v) => update({ vec2: [v2[0], v] })}
            />
          </div>
        );
      }

      case 'param_vec3':
        return (
          <Vec3Input
            value={p.vec3 ?? [0, 0, 0]}
            step={0.05}
            onChange={(v) => update({ vec3: v })}
          />
        );

      case 'param_color3':
        return (
          <Color3Input
            value={p.color3 ?? [1, 1, 1]}
            onChange={(v) => update({ color3: v })}
          />
        );

      case 'param_uint':
        return (
          <DragNumberInput
            prefix="u32"
            prefixColor="text-orange-400"
            value={p.uintValue ?? 0}
            min={0}
            step={1}
            integer
            onChange={(v) => update({ uintValue: Math.max(0, Math.floor(v)) })}
          />
        );

      case 'bindless_texture2d': {
        const currentPreset = matchFallbackPreset(p.fallbackColor);
        return (
          <div className="space-y-1">
            <div className="text-[9px] font-mono text-amber-300/80 px-1.5 py-0.5 rounded bg-[#111116] border border-zinc-800 truncate">
              ResourceDescriptorHeap[handle]
            </div>
            <select
              value={currentPreset}
              aria-label="Fallback texture color when handle is 0"
              onChange={(e) => {
                const chosen = FALLBACK_PRESETS.find((item) => item.id === e.target.value);
                if (chosen) {
                  update({ fallbackColor: [...chosen.rgba] });
                }
              }}
              className="w-full h-5 px-1 rounded bg-[#111116] border border-zinc-700/80 text-[10px] text-zinc-300 outline-none focus:border-violet-500"
            >
              {FALLBACK_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
              {currentPreset === 'custom' && <option value="custom">Fallback: Custom</option>}
            </select>
          </div>
        );
      }

      case 'param_texture2d':
        return (
          <select
            value={p.sampler ?? 'linear_repeat'}
            onChange={(e) => update({ sampler: e.target.value as SamplerPreset })}
            className="w-full h-5 px-1 rounded bg-[#111116] border border-zinc-700/80 text-[10px] text-zinc-300 outline-none focus:border-violet-500"
          >
            {SAMPLER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        );

      case 'sample_texture2d':
        return (
          <select
            value={p.sampler ?? 'linear_repeat'}
            onChange={(e) => update({ sampler: e.target.value as SamplerPreset })}
            className="w-full h-5 px-1 rounded bg-[#111116] border border-zinc-700/80 text-[10px] text-zinc-300 outline-none focus:border-violet-500"
          >
            {SAMPLER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        );

      case 'util_fresnel':
      case 'math_power':
        return (
          <DragNumberInput
            prefix="Exp"
            value={p.power ?? (data.kind === 'util_fresnel' ? 5.0 : 2.0)}
            min={0.01}
            step={0.1}
            onChange={(v) => update({ power: v })}
          />
        );

      case 'util_normal_unpack':
        return (
          <DragNumberInput
            prefix="Str"
            value={p.strength ?? 1.0}
            min={0}
            max={4}
            step={0.05}
            onChange={(v) => update({ strength: v })}
          />
        );

      case 'util_split':
        return (
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-zinc-400">Mask</span>
            <input
              type="text"
              maxLength={4}
              value={p.swizzle ?? 'xyz'}
              onChange={(e) => update({ swizzle: e.target.value })}
              className="w-full h-5 px-1.5 rounded bg-[#111116] border border-zinc-700/80 text-[10px] font-mono text-zinc-200 outline-none focus:border-violet-500"
            />
          </div>
        );

      case 'math_clamp':
        return (
          <div className="grid grid-cols-2 gap-1">
            <DragNumberInput
              prefix="Min"
              value={p.min ?? 0.0}
              step={0.05}
              onChange={(v) => update({ min: v })}
            />
            <DragNumberInput
              prefix="Max"
              value={p.max ?? 1.0}
              step={0.05}
              onChange={(v) => update({ max: v })}
            />
          </div>
        );

      case 'math_lerp':
        return (
          <DragNumberInput
            prefix="T"
            value={p.t ?? 0.5}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => update({ t: v })}
          />
        );

      case 'custom_hlsl': {
        const customInputs = getEffectiveCustomInputs(p);
        const updatePin = (index: number, patch: Partial<CustomHlslInputDef>) => {
          const next = customInputs.map((pin, i) => (i === index ? { ...pin, ...patch } : pin));
          update({ customInputs: next });
        };

        return (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Return Type
              </span>
              <select
                value={p.customOutputType ?? 'float3'}
                onChange={(e) =>
                  update({ customOutputType: e.target.value as NumericSocketType })
                }
                aria-label="Custom HLSL output type"
                className="h-5 px-1 rounded bg-[#111116] border border-zinc-700/80 text-[10px] font-mono text-zinc-200 outline-none focus:border-violet-500"
              >
                {NUMERIC_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1">
              {customInputs.map((pin, idx) => (
                <div key={pin.id} className="flex items-center gap-0.5">
                  <input
                    type="text"
                    value={pin.name}
                    onChange={(e) => updatePin(idx, { name: e.target.value })}
                    aria-label={`Input ${pin.id} name`}
                    className="w-full min-w-0 h-4 px-1 rounded bg-[#111116] border border-zinc-800 text-[9px] font-mono text-zinc-200 outline-none focus:border-violet-500"
                  />
                  <select
                    value={pin.type}
                    onChange={(e) =>
                      updatePin(idx, { type: e.target.value as NumericSocketType })
                    }
                    aria-label={`Input ${pin.id} type`}
                    className="h-4 px-0.5 rounded bg-[#111116] border border-zinc-800 text-[9px] font-mono text-zinc-400 outline-none focus:border-violet-500"
                  >
                    {NUMERIC_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {SOCKET_SHORT_LABEL[opt.value]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <textarea
              rows={3}
              spellCheck={false}
              value={p.customCode ?? ''}
              onChange={(e) => update({ customCode: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="a * b  (or body with return ...;)"
              aria-label="Custom HLSL code"
              className="nodrag nopan nowheel w-full p-1.5 rounded bg-[#0e0e13] border border-zinc-700/80 text-[10px] leading-snug font-mono text-zinc-100 outline-none focus:border-violet-500 resize-y"
            />
          </div>
        );
      }

      default:
        return null;
    }
  };

  const paramEditor = renderParamEditor();
  const rowCount = Math.max(inputs.length, outputs.length);

  return (
    <div
      className={`${
        isCustomHlsl ? 'min-w-[250px] max-w-[300px]' : 'min-w-[205px] max-w-[250px]'
      } rounded-md bg-[#1b1b22] border text-zinc-100 shadow-lg transition-opacity ${
        hasError
          ? 'border-rose-500 ring-1 ring-rose-500/40'
          : selected
            ? 'border-violet-400 ring-1 ring-violet-500/40'
            : 'border-zinc-700/80'
      } ${isPruned && !isOutput ? 'opacity-60' : 'opacity-100'}`}
    >
      {/* Node Header: variable name in title slot + small type badge for parameter/custom nodes */}
      <div
        className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-t-md border-b border-zinc-800/90"
        style={{
          background: `linear-gradient(90deg, ${category.accent}33 0%, #20202a 100%)`,
        }}
      >
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0 self-center"
            style={{ backgroundColor: category.accent }}
          />
          {paramTypeBadge ? (
            <>
              <InlineRenameLabel
                value={data.params.paramName ?? ''}
                placeholder={def.title.toLowerCase()}
                ariaLabel={`Rename ${def.title} variable`}
                onCommit={(nextName) => update({ paramName: nextName })}
              />
              <span className="text-[9px] font-mono text-zinc-400 shrink-0">
                {paramTypeBadge}
              </span>
            </>
          ) : isCustomHlsl ? (
            <>
              <InlineRenameLabel
                value={data.params.customFnName ?? 'custom_expr'}
                placeholder="custom_expr"
                ariaLabel="Rename Custom HLSL function"
                onCommit={(nextName) => update({ customFnName: nextName })}
              />
              <span className="text-[9px] font-mono text-zinc-400 shrink-0">
                hlsl · {data.params.customOutputType ?? 'float3'}
              </span>
            </>
          ) : (
            <span className="text-[11px] font-semibold truncate">{def.title}</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isPruned && !isOutput && (
            <span
              title="Unreachable from PBR Surface Output (pruned from HLSL)"
              className="px-1 py-0.5 rounded bg-zinc-800 text-[9px] font-mono text-zinc-400"
            >
              PRUNED
            </span>
          )}
          {!isOutput && (
            <button
              type="button"
              title="Delete Node"
              onClick={() => onDeleteNode(id)}
              className="nodrag p-0.5 rounded text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/80 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Sockets */}
      {rowCount > 0 && (
        <div className="py-1.5 space-y-1">
          {Array.from({ length: rowCount }).map((_, idx) => {
            const inp = inputs[idx];
            const out = outputs[idx];
            return (
              <div
                key={`${inp?.id ?? ''}_${out?.id ?? ''}_${idx}`}
                className="relative flex items-center justify-between px-2.5 h-5 text-[10px]"
              >
                {/* Left Input Socket */}
                <div className="flex items-center gap-1 min-w-0">
                  {inp && (
                    <>
                      <Handle
                        type="target"
                        position={Position.Left}
                        id={inp.id}
                        title="Right-click to disconnect"
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onDisconnectInput(id, inp.id);
                        }}
                        style={{
                          width: 10,
                          height: 10,
                          background: SOCKET_COLORS[inp.type],
                          border: '1.5px solid #141418',
                          left: -5,
                        }}
                      />
                      <span className="text-zinc-300 truncate">{inp.label}</span>
                      <span className="text-[9px] font-mono text-zinc-500">
                        {inp.type === 'texture2d' ? 'tex/u32' : SOCKET_SHORT_LABEL[inp.type]}
                      </span>
                    </>
                  )}
                </div>

                {/* Right Output Socket */}
                <div className="flex items-center gap-1 min-w-0 ml-3">
                  {out && (
                    <>
                      <span className="text-[9px] font-mono text-zinc-500">
                        {SOCKET_SHORT_LABEL[out.type]}
                      </span>
                      <span className="text-zinc-200 truncate">{out.label}</span>
                      <Handle
                        type="source"
                        position={Position.Right}
                        id={out.id}
                        style={{
                          width: 10,
                          height: 10,
                          background: SOCKET_COLORS[out.type],
                          border: '1.5px solid #141418',
                          right: -5,
                        }}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Inline Parameter Controls */}
      {paramEditor && (
        <div
          className="nodrag nopan px-2 pb-2 pt-1 border-t border-zinc-800/80"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {paramEditor}
        </div>
      )}
    </div>
  );
};

export const MaterialFlowNode = memo(MaterialFlowNodeComponent);
