import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Binary,
  CheckCircle2,
  FileCode2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { SplitHandle } from '@/components/controls/SplitHandle';
import {
  LAYOUT_TARGETS,
  STRUCT_PRESETS,
  analyzeStructLayout,
  autoPackFields,
  clonePresetFields,
  consumePendingStructLayoutInspect,
  getStructPresetById,
  subscribeStructLayoutInspect,
  type LayoutTarget,
  type StructField,
  type StructFieldType,
} from '@/structLayout';
import { CodegenPane } from './structLayout/CodegenPane';
import { DiagnosticsPanel } from './structLayout/DiagnosticsPanel';
import { FieldEditorTable } from './structLayout/FieldEditorTable';
import { MemoryRowVisualizer } from './structLayout/MemoryRowVisualizer';
import { PasteStructModal } from './structLayout/PasteStructModal';

export interface StructLayoutPanelProps {
  /** Optional initial struct name when launched/linked from MaterialEditorPanel. */
  initialStructName?: string;
  /** Optional initial field list (overrides `initialPresetId` when provided). */
  initialFields?: readonly StructField[];
  /** Optional initial preset id (defaults to `'pbr_material_constant'`). */
  initialPresetId?: string;
  /** Optional initial left comparison target. */
  initialLeftTarget?: LayoutTarget;
  /** Optional initial right comparison target. */
  initialRightTarget?: LayoutTarget;
}

type ComparePresetKey = 'scalar_vs_cpp' | 'cbuffer_vs_cpp' | 'scalar_vs_cbuffer';

const COMPARE_PRESETS: readonly {
  key: ComparePresetKey;
  label: string;
  left: LayoutTarget;
  right: LayoutTarget;
}[] = [
  {
    key: 'scalar_vs_cpp',
    label: 'ByteAddress ↔ C++',
    left: 'hlsl_byte_address',
    right: 'cpp_msvc',
  },
  {
    key: 'cbuffer_vs_cpp',
    label: 'cbuffer ↔ C++',
    left: 'hlsl_cbuffer',
    right: 'cpp_msvc',
  },
  {
    key: 'scalar_vs_cbuffer',
    label: 'ByteAddress ↔ cbuffer',
    left: 'hlsl_byte_address',
    right: 'hlsl_cbuffer',
  },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const StructLayoutPanel: React.FC<StructLayoutPanelProps> = ({
  initialStructName,
  initialFields,
  initialPresetId = 'pbr_material_constant',
  initialLeftTarget,
  initialRightTarget,
}) => {
  const defaultPreset =
    getStructPresetById(initialPresetId) ?? STRUCT_PRESETS[0];

  const [activePresetId, setActivePresetId] = useState<string>(
    initialFields ? 'custom' : defaultPreset.id,
  );
  const [structName, setStructName] = useState<string>(
    initialStructName ?? defaultPreset.structName,
  );
  const [fields, setFields] = useState<StructField[]>(() =>
    initialFields
      ? initialFields.map((f) => ({ ...f }))
      : clonePresetFields(defaultPreset),
  );
  const [leftTarget, setLeftTarget] = useState<LayoutTarget>(
    initialLeftTarget ?? defaultPreset.recommendedLeft,
  );
  const [rightTarget, setRightTarget] = useState<LayoutTarget>(
    initialRightTarget ?? defaultPreset.recommendedRight,
  );

  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [hoveredFieldId, setHoveredFieldId] = useState<string | null>(null);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [stackedMemoryView, setStackedMemoryView] = useState(false);
  const [packNotice, setPackNotice] = useState<string | null>(null);

  // Split pane state (left/right ratio + right top/bottom codegen height + left diagnostics height)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);

  const [leftWidthPx, setLeftWidthPx] = useState(410);
  const [diagHeightPx, setDiagHeightPx] = useState(170);
  const [codegenHeightPx, setCodegenHeightPx] = useState(210);

  const dragBaseLeftRef = useRef(410);
  const dragBaseDiagRef = useRef(170);
  const dragBaseCodegenRef = useRef(210);
  const nextFieldCounterRef = useRef(1);

  // Listen for external inspect payloads (e.g., future "Inspect Struct Layout" link from MaterialEditorPanel).
  useEffect(() => {
    const applyExternalPayload = (payload: {
      structName: string;
      fields: StructField[];
      leftTarget?: LayoutTarget;
      rightTarget?: LayoutTarget;
    }) => {
      setActivePresetId('custom');
      setStructName(payload.structName);
      setFields(payload.fields.map((f) => ({ ...f })));
      if (payload.leftTarget) setLeftTarget(payload.leftTarget);
      if (payload.rightTarget) setRightTarget(payload.rightTarget);
      setSelectedFieldId(null);
      setPackNotice(null);
    };

    const pending = consumePendingStructLayoutInspect();
    if (pending) {
      applyExternalPayload(pending);
    }

    return subscribeStructLayoutInspect(applyExternalPayload);
  }, []);

  const report = useMemo(
    () => analyzeStructLayout(fields, leftTarget, rightTarget),
    [fields, leftTarget, rightTarget],
  );

  const packPreview = useMemo(
    () => autoPackFields(fields, leftTarget, rightTarget),
    [fields, leftTarget, rightTarget],
  );

  const activeFieldId = hoveredFieldId ?? selectedFieldId;

  const handleSelectPreset = useCallback((presetId: string) => {
    const preset = getStructPresetById(presetId);
    if (!preset) return;
    setActivePresetId(preset.id);
    setStructName(preset.structName);
    setFields(clonePresetFields(preset));
    setLeftTarget(preset.recommendedLeft);
    setRightTarget(preset.recommendedRight);
    setSelectedFieldId(null);
    setPackNotice(null);
  }, []);

  const handleReset = useCallback(() => {
    const preset = getStructPresetById(activePresetId) ?? STRUCT_PRESETS[0];
    handleSelectPreset(preset.id);
  }, [activePresetId, handleSelectPreset]);

  const handleUpdateField = useCallback(
    (fieldId: string, patch: Partial<Omit<StructField, 'id'>>) => {
      setActivePresetId('custom');
      setPackNotice(null);
      setFields((prev) =>
        prev.map((field) => (field.id === fieldId ? { ...field, ...patch } : field)),
      );
    },
    [],
  );

  const handleMoveField = useCallback((fieldId: string, direction: -1 | 1) => {
    setActivePresetId('custom');
    setPackNotice(null);
    setFields((prev) => {
      const idx = prev.findIndex((f) => f.id === fieldId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = prev.slice();
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  }, []);

  const handleDeleteField = useCallback((fieldId: string) => {
    setActivePresetId('custom');
    setPackNotice(null);
    setFields((prev) => prev.filter((f) => f.id !== fieldId));
    setSelectedFieldId((cur) => (cur === fieldId ? null : cur));
  }, []);

  const handleAddField = useCallback((type: StructFieldType = 'float') => {
    setActivePresetId('custom');
    setPackNotice(null);
    const serial = nextFieldCounterRef.current;
    nextFieldCounterRef.current += 1;
    const newId = `field_custom_${Date.now()}_${serial}`;
    setFields((prev) => [
      ...prev,
      {
        id: newId,
        name: `param_${prev.length + 1}`,
        type,
      },
    ]);
    setSelectedFieldId(newId);
  }, []);

  const handleAutoPack = useCallback(() => {
    if (!packPreview.changed) return;
    setActivePresetId('custom');
    setFields(packPreview.fields);
    const parts: string[] = [];
    if (packPreview.bytesSavedCbuffer > 0) {
      parts.push(`saved ${packPreview.bytesSavedCbuffer}B in cbuffer`);
    }
    if (packPreview.mismatchesFixed > 0) {
      parts.push(
        `fixed ${packPreview.mismatchesFixed} mismatch${packPreview.mismatchesFixed > 1 ? 'es' : ''}`,
      );
    }
    if (parts.length === 0) {
      parts.push('aligned 16-byte register lanes');
    }
    setPackNotice(`Auto-Packed: ${parts.join(', ')} (${packPreview.beforeCbufferSize}B → ${packPreview.afterCbufferSize}B).`);
  }, [packPreview]);

  const handleApplyPasted = useCallback(
    (parsedName: string | null, parsedFields: StructField[]) => {
      setActivePresetId('custom');
      if (parsedName) setStructName(parsedName);
      setFields(parsedFields);
      setSelectedFieldId(null);
      setPackNotice(null);
      setPasteModalOpen(false);
    },
    [],
  );

  const straddleCount = useMemo(
    () =>
      report.fieldComparisons.filter(
        (c) => c.left.crosses16ByteBoundary || c.right.crosses16ByteBoundary,
      ).length,
    [report.fieldComparisons],
  );

  const activeCompareKey = COMPARE_PRESETS.find(
    (p) => p.left === leftTarget && p.right === rightTarget,
  )?.key;

  return (
    <div
      ref={containerRef}
      className="relative flex flex-col w-full h-full bg-[#141418] text-zinc-200 overflow-hidden"
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#1a1a22] border-b border-zinc-800 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100 shrink-0">
            <Binary className="w-3.5 h-3.5 text-violet-400" />
            <span>Struct Layout</span>
          </div>

          <input
            type="text"
            value={structName}
            aria-label="Struct name"
            onChange={(e) => setStructName(e.target.value)}
            placeholder="struct_name"
            className="h-6 w-44 px-2 rounded bg-[#101015] border border-zinc-700/80 focus:border-violet-500 font-mono text-[11px] text-violet-200 outline-none"
          />

          <select
            value={activePresetId}
            aria-label="Violet Engine struct preset"
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="h-6 px-2 rounded bg-[#101015] border border-zinc-700/80 focus:border-violet-500 text-[11px] text-zinc-200 outline-none cursor-pointer"
          >
            {activePresetId === 'custom' && <option value="custom">Custom Struct</option>}
            {STRUCT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                Preset: {preset.label}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded bg-[#101015] border border-zinc-800 p-0.5">
            {COMPARE_PRESETS.map((preset) => {
              const isSelected = activeCompareKey === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    setLeftTarget(preset.left);
                    setRightTarget(preset.right);
                  }}
                  className={`px-2 py-0.5 rounded-xs text-[10px] font-mono cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-violet-600/35 text-violet-200 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPasteModalOpen(true)}
            className="inline-flex items-center gap-1 h-6 px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
            Paste HLSL/C++
          </button>

          <button
            type="button"
            disabled={!packPreview.changed}
            onClick={handleAutoPack}
            title={
              packPreview.changed
                ? `Reorder fields to pack 16-byte lanes (${packPreview.beforeCbufferSize}B → ${packPreview.afterCbufferSize}B)`
                : 'Field ordering is already optimal'
            }
            className={`inline-flex items-center gap-1 h-6 px-2.5 rounded text-[11px] font-medium transition-colors ${
              packPreview.changed
                ? 'bg-violet-600 hover:bg-violet-500 text-white cursor-pointer'
                : 'bg-zinc-800/70 text-zinc-500 cursor-default'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Auto-Pack</span>
            {packPreview.changed && packPreview.bytesSavedCbuffer > 0 && (
              <span className="px-1 py-px rounded bg-black/30 font-mono text-[9px]">
                -{packPreview.bytesSavedCbuffer}B
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="Reset fields to active preset"
            className="inline-flex items-center gap-1 h-6 px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* KPI Summary Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 bg-[#141419] border-b border-zinc-800/90 text-[10px] font-mono shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <span className="text-zinc-500">{LAYOUT_TARGETS[leftTarget].shortLabel}:</span>{' '}
            <strong className="text-zinc-100">{report.leftLayout.totalSize}B</strong>{' '}
            <span className="text-zinc-400">
              ({report.leftLayout.registerCount} reg{report.leftLayout.registerCount === 1 ? '' : 's'} ·{' '}
              {report.leftLayout.wastedPaddingBytes}B pad · {report.leftLayout.efficiencyPct}%)
            </span>
          </span>

          <span className="text-zinc-700">|</span>

          <span>
            <span className="text-zinc-500">{LAYOUT_TARGETS[rightTarget].shortLabel}:</span>{' '}
            <strong className="text-zinc-100">{report.rightLayout.totalSize}B</strong>{' '}
            <span className="text-zinc-400">
              ({report.rightLayout.wastedPaddingBytes}B pad · {report.rightLayout.efficiencyPct}%)
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {packNotice && (
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              {packNotice}
            </span>
          )}

          {report.mismatchedFieldIds.length === 0 && !report.totalSizeMismatch ? (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="w-3 h-3" />
              0 Mismatches
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {report.mismatchedFieldIds.length} Field Mismatch
              {report.mismatchedFieldIds.length === 1 ? '' : 'es'}
              {report.totalSizeMismatch ? ' · Size Diff' : ''}
            </span>
          )}

          {straddleCount > 0 && (
            <span className="text-amber-300">
              {straddleCount} × 16B Straddle
            </span>
          )}
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Pane: Interactive Field Editor + Diagnostics */}
        <div
          ref={leftPaneRef}
          style={{ width: `${leftWidthPx}px` }}
          className="flex flex-col min-w-[280px] max-w-[65%] h-full min-h-0 shrink-0"
        >
          <div className="flex-1 min-h-0 overflow-hidden">
            <FieldEditorTable
              fields={fields}
              fieldComparisons={report.fieldComparisons}
              leftTarget={leftTarget}
              rightTarget={rightTarget}
              activeFieldId={activeFieldId}
              onSelectField={setSelectedFieldId}
              onHoverField={setHoveredFieldId}
              onUpdateField={handleUpdateField}
              onMoveField={handleMoveField}
              onDeleteField={handleDeleteField}
              onAddField={handleAddField}
            />
          </div>

          <SplitHandle
            orientation="horizontal"
            label="Resize Diagnostics Pane"
            onDragStart={() => {
              dragBaseDiagRef.current = diagHeightPx;
            }}
            onDrag={(deltaY) => {
              const totalH = leftPaneRef.current?.clientHeight ?? 500;
              setDiagHeightPx(clamp(dragBaseDiagRef.current - deltaY, 96, totalH - 140));
            }}
            onReset={() => setDiagHeightPx(170)}
          />

          <div style={{ height: `${diagHeightPx}px` }} className="shrink-0 overflow-hidden">
            <DiagnosticsPanel
              diagnostics={report.diagnostics}
              packPreview={packPreview}
              onFocusField={(fieldId) => setSelectedFieldId(fieldId)}
              onAutoPack={handleAutoPack}
            />
          </div>
        </div>

        {/* Vertical Split Handle */}
        <SplitHandle
          orientation="vertical"
          label="Resize Field List and Memory Visualizer"
          onDragStart={() => {
            dragBaseLeftRef.current = leftWidthPx;
          }}
          onDrag={(deltaX) => {
            const totalW = containerRef.current?.clientWidth ?? 1100;
            setLeftWidthPx(clamp(dragBaseLeftRef.current + deltaX, 300, totalW - 340));
          }}
          onReset={() => setLeftWidthPx(410)}
        />

        {/* Right Pane: 16-Byte Memory Row Visualizer + Synchronized Codegen */}
        <div ref={rightPaneRef} className="flex-1 min-w-0 flex flex-col h-full min-h-0">
          <div className="flex-1 min-h-0 overflow-hidden">
            <MemoryRowVisualizer
              leftLayout={report.leftLayout}
              rightLayout={report.rightLayout}
              fieldComparisons={report.fieldComparisons}
              activeFieldId={activeFieldId}
              onSelectField={setSelectedFieldId}
              onHoverField={setHoveredFieldId}
              stacked={stackedMemoryView}
              onToggleStacked={() => setStackedMemoryView((v) => !v)}
            />
          </div>

          <SplitHandle
            orientation="horizontal"
            label="Resize Generated Code Pane"
            onDragStart={() => {
              dragBaseCodegenRef.current = codegenHeightPx;
            }}
            onDrag={(deltaY) => {
              const totalH = rightPaneRef.current?.clientHeight ?? 500;
              setCodegenHeightPx(clamp(dragBaseCodegenRef.current - deltaY, 120, totalH - 160));
            }}
            onReset={() => setCodegenHeightPx(210)}
          />

          <div style={{ height: `${codegenHeightPx}px` }} className="shrink-0 overflow-hidden">
            <CodegenPane
              structName={structName}
              fields={fields}
              leftTarget={leftTarget}
            />
          </div>
        </div>
      </div>

      {/* Paste HLSL/C++ Struct Modal */}
      {pasteModalOpen && (
        <PasteStructModal
          onApply={handleApplyPasted}
          onClose={() => setPasteModalOpen(false)}
        />
      )}
    </div>
  );
};
