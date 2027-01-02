import React, { memo, useEffect, useState } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { GripVertical, Plus, X } from 'lucide-react';
import { Color3Input, DragNumberInput, Vec3Input } from '@/components/controls/PropertyControls';
import {
  CONSTANT_FIELD_TYPE_LABELS,
  MATERIAL_CONSTANT_ADD_HANDLE,
  SOCKET_COLORS,
  constantFieldToSocketType,
} from '@/material/nodeRegistry';
import type { MaterialConstantField, MaterialConstantFieldType } from '@/material/types';
import { InlineRenameLabel } from './InlineRenameLabel';
import { useMaterialNodeContext } from './MaterialNodeContext';

const FIELD_TYPE_OPTIONS: MaterialConstantFieldType[] = [
  'float',
  'float2',
  'float3',
  'float4',
  'color3',
  'uint',
];

export interface MaterialConstantNodeProps {
  id: string;
  fields: MaterialConstantField[];
  selected: boolean;
  hasError: boolean;
}

const MaterialConstantNodeComponent: React.FC<MaterialConstantNodeProps> = ({
  id,
  fields,
  selected,
  hasError,
}) => {
  const {
    connectedOutputKeys,
    onAddConstantField,
    onUpdateConstantField,
    onRemoveConstantField,
    onReorderConstantField,
  } = useMaterialNodeContext();

  const updateNodeInternals = useUpdateNodeInternals();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  // WHY: `@xyflow/react` v12 caches dynamic handle positions; whenever fields are added,
  // removed, or reordered, notify ReactFlow so wires immediately snap to the updated dots.
  const handleSignature = fields.map((f) => `${f.id}:${f.type}`).join('|');
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, handleSignature, updateNodeInternals]);

  const renderFieldValueControl = (field: MaterialConstantField) => {
    const updateField = (patch: Partial<MaterialConstantField>) => {
      onUpdateConstantField(id, field.id, patch);
    };

    switch (field.type) {
      case 'float':
        return (
          <DragNumberInput
            value={field.scalar ?? 0.5}
            step={0.02}
            onChange={(v) => updateField({ scalar: v })}
          />
        );

      case 'float2': {
        const v2 = field.vec2 ?? [1.0, 1.0];
        return (
          <div className="grid grid-cols-2 gap-1">
            <DragNumberInput
              prefix="X"
              prefixColor="text-rose-400"
              value={v2[0]}
              step={0.05}
              onChange={(v) => updateField({ vec2: [v, v2[1]] })}
            />
            <DragNumberInput
              prefix="Y"
              prefixColor="text-emerald-400"
              value={v2[1]}
              step={0.05}
              onChange={(v) => updateField({ vec2: [v2[0], v] })}
            />
          </div>
        );
      }

      case 'float3':
        return (
          <Vec3Input
            value={field.vec3 ?? [0, 0, 0]}
            step={0.05}
            onChange={(v) => updateField({ vec3: v })}
          />
        );

      case 'float4': {
        const v4 = field.vec4 ?? [0, 0, 0, 1];
        return (
          <div className="grid grid-cols-2 gap-1">
            <DragNumberInput
              prefix="X"
              prefixColor="text-rose-400"
              value={v4[0]}
              step={0.05}
              onChange={(v) => updateField({ vec4: [v, v4[1], v4[2], v4[3]] })}
            />
            <DragNumberInput
              prefix="Y"
              prefixColor="text-emerald-400"
              value={v4[1]}
              step={0.05}
              onChange={(v) => updateField({ vec4: [v4[0], v, v4[2], v4[3]] })}
            />
            <DragNumberInput
              prefix="Z"
              prefixColor="text-sky-400"
              value={v4[2]}
              step={0.05}
              onChange={(v) => updateField({ vec4: [v4[0], v4[1], v, v4[3]] })}
            />
            <DragNumberInput
              prefix="W"
              prefixColor="text-violet-400"
              value={v4[3]}
              step={0.05}
              onChange={(v) => updateField({ vec4: [v4[0], v4[1], v4[2], v] })}
            />
          </div>
        );
      }

      case 'color3':
        return (
          <Color3Input
            value={field.color3 ?? [1, 1, 1]}
            onChange={(v) => updateField({ color3: v })}
          />
        );

      case 'uint':
        return (
          <div className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0">
              <DragNumberInput
                prefix="u32"
                prefixColor="text-orange-400"
                value={field.uintValue ?? 0}
                min={0}
                step={1}
                integer
                onChange={(v) => updateField({ uintValue: Math.max(0, Math.floor(v)) })}
              />
            </div>
            <span className="text-[9px] font-mono text-zinc-500 shrink-0">bindless</span>
          </div>
        );
    }
  };

  return (
    <div
      className={`relative min-w-[248px] max-w-[285px] rounded-lg bg-[#16161d]/95 border text-zinc-100 shadow-xl ${
        hasError
          ? 'border-rose-500 ring-1 ring-rose-500/40'
          : selected
            ? 'border-violet-400/90 ring-1 ring-violet-500/40'
            : 'border-zinc-700/75'
      }`}
    >
      {/* Drag Handle Header */}
      <div
        className="flex items-center justify-between px-2.5 py-1.5 rounded-t-lg border-b border-zinc-800/90"
        style={{
          background: 'linear-gradient(90deg, rgba(245, 158, 11, 0.22) 0%, #1d1d26 100%)',
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
          <span className="text-[11px] font-semibold text-zinc-100 truncate">
            Material Constant
          </span>
        </div>
        <span className="text-[9px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-800/90">
          struct · {fields.length}
        </span>
      </div>

      {/* ComfyUI-style Stacked Field Rows + Right Vertical Bracket Rail */}
      <div className="relative py-2 pl-1.5 pr-3.5">
        {/* Iconic ComfyUI Right-Edge Bracket Framing All Output Handles */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-2 bottom-2 right-0 w-2.5 border-r-2 border-t-2 border-b-2 border-zinc-400/50 rounded-r-lg"
        />

        <div className="space-y-1.5">
          {fields.map((field, idx) => {
            const socketType = constantFieldToSocketType(field.type);
            const socketColor = SOCKET_COLORS[socketType];
            const isConnected = connectedOutputKeys.has(`${id}:${field.id}`);
            const isDropTarget = dropIndex === idx && dragIndex !== null && dragIndex !== idx;

            return (
              <div
                key={field.id}
                onDragOver={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  setDropIndex(idx);
                }}
                onDrop={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  if (dragIndex !== idx) {
                    onReorderConstantField(id, dragIndex, idx);
                  }
                  setDragIndex(null);
                  setDropIndex(null);
                }}
                className={`relative flex items-stretch gap-1 rounded-md transition-opacity ${
                  isDropTarget ? 'ring-1 ring-violet-400' : ''
                } ${isConnected ? 'opacity-100' : 'opacity-70'}`}
              >
                {/* Left ComfyUI-style 6-dot drag reorder handle */}
                <div
                  draggable
                  title="Drag to reorder struct field"
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDragIndex(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', field.id);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDropIndex(null);
                  }}
                  className="nodrag nopan flex items-center justify-center w-3.5 text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVertical className="w-3 h-3" />
                </div>

                {/* Compact Field Card */}
                <div className="flex-1 min-w-0 rounded-md bg-[#20202a] border border-zinc-800/90 px-2 py-1 space-y-1">
                  {/* Variable Name (Primary) + Small Type Badge + Delete */}
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <InlineRenameLabel
                        value={field.name}
                        placeholder="param"
                        ariaLabel={`Rename constant field ${field.name}`}
                        onCommit={(nextName) =>
                          onUpdateConstantField(id, field.id, { name: nextName })
                        }
                      />
                      <select
                        value={field.type}
                        aria-label={`Type for ${field.name}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdateConstantField(id, field.id, {
                            type: e.target.value as MaterialConstantFieldType,
                          })
                        }
                        className="nodrag nopan shrink-0 bg-transparent hover:bg-zinc-800/90 rounded px-1 py-0 text-[9px] font-mono text-zinc-400 hover:text-zinc-200 outline-none cursor-pointer"
                      >
                        {FIELD_TYPE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt} className="bg-[#181820] text-zinc-200">
                            {CONSTANT_FIELD_TYPE_LABELS[opt]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      title={`Remove field "${field.name}"`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={() => onRemoveConstantField(id, field.id)}
                      className="nodrag nopan p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 cursor-pointer shrink-0"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>

                  {/* Inline Default Value Widget */}
                  <div
                    className="nodrag nopan"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {renderFieldValueControl(field)}
                  </div>
                </div>

                {/* Output Socket Dot Sitting Directly on the Right ComfyUI Bracket Rail */}
                <Handle
                  type="source"
                  position={Position.Right}
                  id={field.id}
                  title={`${field.name} (${CONSTANT_FIELD_TYPE_LABELS[field.type]})`}
                  style={{
                    width: 10,
                    height: 10,
                    background: socketColor,
                    border: '1.5px solid #141418',
                    right: -19,
                  }}
                />
              </div>
            );
          })}

          {/* Bottom ComfyUI "+" Dynamic Add-Field Slot */}
          <div className="relative flex items-center pl-4 pt-0.5">
            <button
              type="button"
              onClick={() => onAddConstantField(id, 'float')}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              title="Drag any input wire to this dot (or click) to add a new constant field"
              className="nodrag nopan w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md border border-dashed border-zinc-700/90 hover:border-violet-400/70 bg-[#181820]/70 hover:bg-violet-500/10 text-[10px] text-zinc-400 hover:text-violet-200 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-1 truncate">
                <Plus className="w-3 h-3 text-violet-400 shrink-0" />
                <span>Connect wire to add field</span>
              </span>
              <span className="text-[9px] font-mono text-zinc-500">any</span>
            </button>

            <Handle
              type="source"
              position={Position.Right}
              id={MATERIAL_CONSTANT_ADD_HANDLE}
              title="Connect any input wire here to expose a new material constant field"
              style={{
                width: 11,
                height: 11,
                background: '#16161d',
                border: '2px solid #a78bfa',
                right: -19,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const MaterialConstantNode = memo(MaterialConstantNodeComponent);
