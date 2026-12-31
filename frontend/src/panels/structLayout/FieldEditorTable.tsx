import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  LAYOUT_TARGETS,
  STRUCT_FIELD_TYPES,
  getFieldColor,
  type FieldComparison,
  type LayoutTarget,
  type StructField,
  type StructFieldType,
} from '@/structLayout';

export interface FieldEditorTableProps {
  fields: readonly StructField[];
  fieldComparisons: readonly FieldComparison[];
  leftTarget: LayoutTarget;
  rightTarget: LayoutTarget;
  activeFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onHoverField: (fieldId: string | null) => void;
  onUpdateField: (fieldId: string, patch: Partial<Omit<StructField, 'id'>>) => void;
  onMoveField: (fieldId: string, direction: -1 | 1) => void;
  onDeleteField: (fieldId: string) => void;
  onAddField: (type?: StructFieldType) => void;
}

export const FieldEditorTable: React.FC<FieldEditorTableProps> = ({
  fields,
  fieldComparisons,
  leftTarget,
  rightTarget,
  activeFieldId,
  onSelectField,
  onHoverField,
  onUpdateField,
  onMoveField,
  onDeleteField,
  onAddField,
}) => {
  const leftShort = LAYOUT_TARGETS[leftTarget].shortLabel;
  const rightShort = LAYOUT_TARGETS[rightTarget].shortLabel;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#16161c]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800 bg-[#1a1a22] shrink-0">
        <span className="text-[11px] font-semibold text-zinc-200 uppercase tracking-wider">
          Fields ({fields.length})
        </span>
        <div className="flex items-center gap-1">
          {(['float', 'float3', 'uint', 'float4x4'] as const).map((quickType) => (
            <button
              key={quickType}
              type="button"
              onClick={() => onAddField(quickType)}
              title={`Append ${quickType} field`}
              className="px-1.5 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 text-[10px] font-mono text-zinc-300 cursor-pointer"
            >
              +{quickType}
            </button>
          ))}
        </div>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-[18px_1fr_84px_44px_34px_50px_50px_64px] items-center gap-1 px-2 py-1 border-b border-zinc-800/80 bg-[#141419] text-[10px] font-mono text-zinc-500 shrink-0">
        <span className="text-center">#</span>
        <span>Name</span>
        <span>Type</span>
        <span className="text-center" title="Array element count (1 = non-array)">
          [N]
        </span>
        <span className="text-center" title="Explicit C++ alignas(16)">
          a16
        </span>
        <span className="text-right truncate" title={`${leftShort} byte offset`}>
          {leftShort.split(' ')[1] ?? leftShort}
        </span>
        <span className="text-right truncate" title={`${rightShort} byte offset`}>
          {rightShort.split(' ')[0]}
        </span>
        <span className="text-right">Order</span>
      </div>

      {/* Field Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-zinc-800/50">
        {fields.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-zinc-500">
            Empty struct. Click <strong className="text-zinc-300">+ Add Field</strong> below.
          </div>
        ) : (
          fields.map((field, index) => {
            const comp = fieldComparisons[index];
            const color = getFieldColor(index);
            const isActive = activeFieldId === field.id;
            const isMismatched = comp ? comp.offsetMismatch || comp.sizeMismatch : false;
            const hasStraddle = comp
              ? comp.left.crosses16ByteBoundary || comp.right.crosses16ByteBoundary
              : false;

            return (
              <div
                key={field.id}
                onMouseEnter={() => onHoverField(field.id)}
                onMouseLeave={() => onHoverField(null)}
                onClick={() => onSelectField(field.id)}
                className={`grid grid-cols-[18px_1fr_84px_44px_34px_50px_50px_64px] items-center gap-1 px-2 py-1 text-[11px] transition-colors ${
                  isActive
                    ? 'bg-violet-500/15'
                    : isMismatched
                      ? 'bg-rose-500/8 hover:bg-rose-500/14'
                      : 'hover:bg-zinc-800/40'
                }`}
              >
                {/* Color swatch dot */}
                <div className="flex items-center justify-center">
                  <span className={`w-2.5 h-2.5 rounded-xs ${color.dot}`} />
                </div>

                {/* Editable Field Name */}
                <input
                  type="text"
                  value={field.name}
                  aria-label={`Field ${index + 1} name`}
                  onChange={(e) => onUpdateField(field.id, { name: e.target.value })}
                  className="h-6 px-1.5 rounded bg-[#101015] border border-zinc-800 focus:border-violet-500 font-mono text-[11px] text-zinc-100 outline-none min-w-0"
                />

                {/* Field Type Selector */}
                <select
                  value={field.type}
                  aria-label={`Field ${index + 1} type`}
                  onChange={(e) =>
                    onUpdateField(field.id, { type: e.target.value as StructFieldType })
                  }
                  className="h-6 px-1 rounded bg-[#101015] border border-zinc-800 focus:border-violet-500 font-mono text-[11px] text-zinc-200 outline-none cursor-pointer"
                >
                  {STRUCT_FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                {/* Array Length */}
                <input
                  type="number"
                  min={1}
                  max={256}
                  value={field.arrayLength ?? 1}
                  aria-label={`Field ${index + 1} array length`}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    onUpdateField(field.id, {
                      arrayLength: Number.isFinite(parsed) && parsed > 1 ? Math.min(256, parsed) : undefined,
                    });
                  }}
                  className="h-6 px-1 rounded bg-[#101015] border border-zinc-800 focus:border-violet-500 font-mono text-[11px] text-zinc-200 text-center outline-none"
                />

                {/* alignas(16) toggle */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateField(field.id, { alignAs16: !field.alignAs16 });
                    }}
                    title="Toggle C++ alignas(16) on this field"
                    className={`h-5 px-1 rounded font-mono text-[9px] font-semibold border cursor-pointer transition-colors ${
                      field.alignAs16
                        ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                        : 'bg-[#101015] border-zinc-800 text-zinc-600 hover:text-zinc-300'
                    }`}
                  >
                    16
                  </button>
                </div>

                {/* Left Offset */}
                <span
                  className={`font-mono text-[10px] text-right ${
                    isMismatched
                      ? 'text-rose-400 font-semibold'
                      : hasStraddle
                        ? 'text-amber-300'
                        : 'text-zinc-300'
                  }`}
                  title={comp ? `Left offset +${comp.left.offset}B, size ${comp.left.size}B` : ''}
                >
                  {comp ? `+${comp.left.offset}` : '—'}
                </span>

                {/* Right Offset */}
                <span
                  className={`font-mono text-[10px] text-right ${
                    isMismatched ? 'text-rose-400 font-semibold' : 'text-zinc-400'
                  }`}
                  title={comp ? `Right offset +${comp.right.offset}B, size ${comp.right.size}B` : ''}
                >
                  {comp ? `+${comp.right.offset}` : '—'}
                </span>

                {/* Reorder & Delete Actions */}
                <div className="flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveField(field.id, -1);
                    }}
                    title="Move field up"
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index === fields.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveField(field.id, 1);
                    }}
                    title="Move field down"
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteField(field.id);
                    }}
                    title="Remove field"
                    className="p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Field Footer */}
      <div className="px-2.5 py-1.5 border-t border-zinc-800 bg-[#1a1a22] shrink-0">
        <button
          type="button"
          onClick={() => onAddField('float')}
          className="w-full h-6 rounded border border-dashed border-zinc-700 hover:border-violet-500/70 hover:bg-violet-500/10 text-[11px] text-zinc-300 hover:text-violet-200 flex items-center justify-center gap-1 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Field
        </button>
      </div>
    </div>
  );
};
