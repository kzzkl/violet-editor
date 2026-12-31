import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Columns2, Rows2 } from 'lucide-react';
import {
  LAYOUT_TARGETS,
  buildMemoryRows,
  getFieldColor,
  type ComputedFieldLayout,
  type ComputedStructLayout,
  type FieldComparison,
  type MemoryRow,
  type MemoryRowSegment,
} from '@/structLayout';

export interface MemoryRowVisualizerProps {
  leftLayout: ComputedStructLayout;
  rightLayout: ComputedStructLayout;
  fieldComparisons: readonly FieldComparison[];
  activeFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onHoverField: (fieldId: string | null) => void;
  stacked: boolean;
  onToggleStacked: () => void;
}

const HATCHED_PADDING_STYLE: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(-45deg, rgba(245, 158, 11, 0.22) 0px, rgba(245, 158, 11, 0.22) 4px, rgba(20, 20, 26, 0.85) 4px, rgba(20, 20, 26, 0.85) 8px)',
};

const HATCHED_INTERNAL_STYLE: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(-45deg, rgba(244, 63, 94, 0.2) 0px, rgba(244, 63, 94, 0.2) 4px, rgba(20, 20, 26, 0.85) 4px, rgba(20, 20, 26, 0.85) 8px)',
};

function formatHexOffset(offset: number): string {
  return `0x${offset.toString(16).toUpperCase().padStart(3, '0')}`;
}

interface TargetGridCardProps {
  layout: ComputedStructLayout;
  rows: readonly MemoryRow[];
  comparisonByFieldId: ReadonlyMap<string, FieldComparison>;
  side: 'left' | 'right';
  activeFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onHoverField: (fieldId: string | null) => void;
}

const TargetGridCard: React.FC<TargetGridCardProps> = ({
  layout,
  rows,
  comparisonByFieldId,
  side,
  activeFieldId,
  onSelectField,
  onHoverField,
}) => {
  const targetMeta = LAYOUT_TARGETS[layout.target];

  const renderSegment = (seg: MemoryRowSegment, rowIdx: number, segIdx: number) => {
    const gridStyle: React.CSSProperties = {
      gridColumn: `${seg.colStart + 1} / span ${seg.colSpan}`,
    };

    if (seg.kind !== 'field') {
      const label =
        seg.kind === 'tail_padding'
          ? 'TAIL'
          : seg.kind === 'internal_padding'
            ? 'STRIDE'
            : 'PAD';
      const tooltip =
        seg.kind === 'tail_padding'
          ? `Tail struct alignment padding: ${seg.colSpan}B (+${seg.byteStart}..+${seg.byteEnd - 1})`
          : seg.kind === 'internal_padding'
            ? `Internal ${seg.fieldName ?? ''} stride/row padding: ${seg.colSpan}B (+${seg.byteStart}..+${seg.byteEnd - 1})`
            : `Implicit alignment padding: ${seg.colSpan}B (+${seg.byteStart}..+${seg.byteEnd - 1})`;

      return (
        <div
          key={`pad-${rowIdx}-${segIdx}`}
          style={{
            ...gridStyle,
            ...(seg.kind === 'internal_padding' ? HATCHED_INTERNAL_STYLE : HATCHED_PADDING_STYLE),
          }}
          title={tooltip}
          className="h-7 rounded-[3px] border border-amber-500/45 flex items-center justify-center px-1 overflow-hidden select-none"
        >
          <span className="font-mono text-[9px] font-semibold text-amber-300/95 truncate">
            {seg.colSpan >= 4 ? `${label} ${seg.colSpan}B` : `${seg.colSpan}B`}
          </span>
        </div>
      );
    }

    const color = getFieldColor(seg.fieldIndex ?? 0);
    const comp = seg.fieldId ? comparisonByFieldId.get(seg.fieldId) : undefined;
    const isMismatched = comp !== undefined && (comp.offsetMismatch || comp.sizeMismatch);
    const isActive = activeFieldId !== null && seg.fieldId === activeFieldId;
    const hasStraddle = Boolean(seg.crosses16ByteBoundary);

    const otherOffset =
      comp && comp.offsetMismatch
        ? side === 'left'
          ? comp.right.offset
          : comp.left.offset
        : null;

    const tooltipLines = [
      `${seg.fieldName ?? 'field'} (${seg.fieldType ?? ''})`,
      `Bytes: +${seg.byteStart}..+${seg.byteEnd - 1} (${formatHexOffset(seg.byteStart)})`,
    ];
    if (isMismatched && comp) {
      tooltipLines.push(
        `MISMATCH: left +${comp.left.offset}B (${comp.left.size}B) vs right +${comp.right.offset}B (${comp.right.size}B)`,
      );
    }
    if (hasStraddle) {
      tooltipLines.push('WARNING: Crosses 16-byte register boundary');
    }

    return (
      <button
        key={`field-${rowIdx}-${segIdx}`}
        type="button"
        style={gridStyle}
        title={tooltipLines.join('\n')}
        onMouseEnter={() => onHoverField(seg.fieldId ?? null)}
        onMouseLeave={() => onHoverField(null)}
        onClick={() => onSelectField(isActive ? null : (seg.fieldId ?? null))}
        className={`relative h-7 rounded-[3px] border px-1.5 flex items-center justify-between gap-1 overflow-hidden text-left cursor-pointer transition-all ${
          color.bg
        } ${
          isMismatched
            ? 'border-rose-400 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.45)]'
            : hasStraddle
              ? 'border-amber-400/80 border-dashed'
              : color.border
        } ${isActive ? 'ring-1 ring-white brightness-125 z-10' : 'hover:brightness-115'}`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <span className={`font-mono text-[10px] font-medium truncate ${color.text}`}>
            {seg.fieldName}
          </span>
          {seg.sliceTag && seg.colSpan >= 6 && (
            <span className="font-mono text-[9px] text-zinc-300/75 shrink-0">{seg.sliceTag}</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isMismatched && seg.isFirstSlice && seg.colSpan >= 4 && (
            <span className="px-1 py-px rounded bg-rose-500 text-white font-mono text-[8px] font-bold leading-none">
              {otherOffset !== null ? `≠+${otherOffset}` : '≠SZ'}
            </span>
          )}
          {!isMismatched && seg.colSpan >= 8 && (
            <span className="font-mono text-[9px] text-zinc-300/70">{seg.colSpan}B</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col rounded border border-zinc-800 bg-[#141419] min-w-0 overflow-hidden">
      {/* Target Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#1a1a22] border-b border-zinc-800">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-zinc-100 truncate">
            {targetMeta.shortLabel}
          </div>
          <div className="text-[10px] text-zinc-500 truncate">{targetMeta.label}</div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
          <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 font-semibold">
            {layout.totalSize} B
          </span>
          <span
            className={`px-1.5 py-0.5 rounded ${
              layout.wastedPaddingBytes === 0
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            {layout.efficiencyPct}%
          </span>
        </div>
      </div>

      {/* 16-Byte Lane Column Header */}
      <div className="px-2 pt-1.5 pb-1 border-b border-zinc-800/70 bg-[#16161d]">
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 font-mono text-[9px] text-zinc-500 uppercase">
            Reg / Hex
          </span>
          <div
            className="flex-1 grid gap-px font-mono text-[9px] text-zinc-500 text-center"
            style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}
          >
            <span className="bg-zinc-900/70 rounded-xs py-0.5 border border-zinc-800/80">
              .x (0..3)
            </span>
            <span className="bg-zinc-900/70 rounded-xs py-0.5 border border-zinc-800/80">
              .y (4..7)
            </span>
            <span className="bg-zinc-900/70 rounded-xs py-0.5 border border-zinc-800/80">
              .z (8..11)
            </span>
            <span className="bg-zinc-900/70 rounded-xs py-0.5 border border-zinc-800/80">
              .w (12..15)
            </span>
          </div>
        </div>
      </div>

      {/* 16-Byte Memory Rows */}
      <div className="p-2 space-y-1.5 overflow-x-auto">
        {rows.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-zinc-500">
            No struct fields defined. Add a field or load a Violet preset.
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.rowIndex} className="flex items-center gap-2 min-w-[260px]">
              <div className="w-16 shrink-0 flex items-center justify-between font-mono text-[10px]">
                <span className="text-violet-400/90 font-semibold">c{row.rowIndex}</span>
                <span className="text-zinc-500">{formatHexOffset(row.baseOffset)}</span>
              </div>

              <div
                className="relative flex-1 grid gap-0.5 p-0.5 rounded bg-[#0f0f14] border border-zinc-800/90"
                style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}
              >
                {/* 4-byte lane guide lines */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 left-1/4 w-px bg-zinc-800/70"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 left-2/4 w-px bg-zinc-800/70"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 left-3/4 w-px bg-zinc-800/70"
                />

                {row.segments.map((seg, segIdx) => renderSegment(seg, row.rowIndex, segIdx))}

                {row.activeBytes < 16 && (
                  <div
                    style={{
                      gridColumn: `${row.activeBytes + 1} / span ${16 - row.activeBytes}`,
                    }}
                    title={`End of struct (${layout.totalSize}B total; not padded to 16B under ${targetMeta.shortLabel})`}
                    className="h-7 rounded-[3px] border border-dashed border-zinc-800 bg-zinc-950/60 flex items-center justify-center select-none"
                  >
                    <span className="font-mono text-[9px] text-zinc-600">
                      EOF ({16 - row.activeBytes}B free)
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

function formatFieldSummary(label: string, entry: ComputedFieldLayout): string {
  const reg =
    entry.registerSlot === entry.endRegisterSlot
      ? `c${entry.registerSlot}`
      : `c${entry.registerSlot}..c${entry.endRegisterSlot}`;
  return `${label}: +${entry.offset}B (${formatHexOffset(entry.offset)}), size ${entry.size}B, align ${entry.alignment}B, ${reg}${
    entry.paddingBefore > 0 ? `, +${entry.paddingBefore}B pad` : ''
  }`;
}

export const MemoryRowVisualizer: React.FC<MemoryRowVisualizerProps> = ({
  leftLayout,
  rightLayout,
  fieldComparisons,
  activeFieldId,
  onSelectField,
  onHoverField,
  stacked,
  onToggleStacked,
}) => {
  const leftRows = useMemo(() => buildMemoryRows(leftLayout), [leftLayout]);
  const rightRows = useMemo(() => buildMemoryRows(rightLayout), [rightLayout]);

  const comparisonByFieldId = useMemo(() => {
    const map = new Map<string, FieldComparison>();
    for (const comp of fieldComparisons) {
      map.set(comp.fieldId, comp);
    }
    return map;
  }, [fieldComparisons]);

  const activeComparison = activeFieldId ? comparisonByFieldId.get(activeFieldId) ?? null : null;
  const mismatchCount = fieldComparisons.filter(
    (c) => c.offsetMismatch || c.sizeMismatch,
  ).length;
  const totalMismatch = leftLayout.totalSize !== rightLayout.totalSize;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#16161c]">
      {/* Section Subheader */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800 bg-[#1a1a22] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-zinc-200 uppercase tracking-wider">
            16-Byte Memory Layout Comparison
          </span>
          {mismatchCount === 0 && !totalMismatch ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
              <CheckCircle2 className="w-3 h-3" />
              ABI Match
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35 font-mono text-[10px]">
              <AlertTriangle className="w-3 h-3" />
              {mismatchCount > 0
                ? `${mismatchCount} Field Mismatch${mismatchCount > 1 ? 'es' : ''}`
                : 'Total Size Mismatch'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-2 text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-xs border border-amber-500/60 inline-block"
                style={HATCHED_PADDING_STYLE}
              />
              Padding
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs border border-rose-400 bg-rose-500/20 inline-block" />
              Mismatch
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs border border-dashed border-amber-400 inline-block" />
              16B Straddle
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleStacked}
            title={stacked ? 'Switch to Side-by-Side view' : 'Switch to Stacked view'}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] cursor-pointer"
          >
            {stacked ? <Columns2 className="w-3 h-3" /> : <Rows2 className="w-3 h-3" />}
            {stacked ? 'Split' : 'Stack'}
          </button>
        </div>
      </div>

      {/* Side-by-side or Stacked 16-Byte Grids */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
        <div
          className={`grid gap-2.5 ${stacked ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'}`}
        >
          <TargetGridCard
            layout={leftLayout}
            rows={leftRows}
            comparisonByFieldId={comparisonByFieldId}
            side="left"
            activeFieldId={activeFieldId}
            onSelectField={onSelectField}
            onHoverField={onHoverField}
          />
          <TargetGridCard
            layout={rightLayout}
            rows={rightRows}
            comparisonByFieldId={comparisonByFieldId}
            side="right"
            activeFieldId={activeFieldId}
            onSelectField={onSelectField}
            onHoverField={onHoverField}
          />
        </div>
      </div>

      {/* Focused Field Byte Detail Footer */}
      <div className="px-3 py-1.5 border-t border-zinc-800 bg-[#141418] text-[10px] font-mono text-zinc-400 shrink-0 truncate">
        {activeComparison ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="text-zinc-100 font-semibold">
              {activeComparison.fieldName} ({activeComparison.left.field.type}
              {activeComparison.left.arrayCount > 1
                ? `[${activeComparison.left.arrayCount}]`
                : ''}
              )
            </span>
            <span className="text-sky-300">
              {formatFieldSummary(
                LAYOUT_TARGETS[leftLayout.target].shortLabel,
                activeComparison.left,
              )}
            </span>
            <span className="text-violet-300">
              {formatFieldSummary(
                LAYOUT_TARGETS[rightLayout.target].shortLabel,
                activeComparison.right,
              )}
            </span>
            {(activeComparison.offsetMismatch || activeComparison.sizeMismatch) && (
              <span className="text-rose-400 font-semibold">
                Δoffset {activeComparison.offsetDelta >= 0 ? '+' : ''}
                {activeComparison.offsetDelta}B
                {activeComparison.sizeMismatch
                  ? `, Δsize ${activeComparison.sizeDelta >= 0 ? '+' : ''}${activeComparison.sizeDelta}B`
                  : ''}
              </span>
            )}
          </div>
        ) : (
          <span>Hover or click any field block to inspect exact byte offsets and register lanes.</span>
        )}
      </div>
    </div>
  );
};
