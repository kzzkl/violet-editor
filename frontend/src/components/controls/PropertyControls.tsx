import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import type { CurvePoint, PropertyDesc, PropertyValue } from '@/protocol/types';
import { BitmaskInput } from './BitmaskInput';
import { CurveEditor } from './CurveEditor';
import { TextureSlotInput } from './TextureSlotInput';
import { isPropertyModified } from './controlHelpers';

function clamp(v: number, min?: number, max?: number): number {
  let out = v;
  if (min !== undefined) out = Math.max(min, out);
  if (max !== undefined) out = Math.min(max, out);
  return out;
}

interface DragNumberInputProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  prefix?: string;
  prefixColor?: string;
  disabled?: boolean;
}

export const DragNumberInput: React.FC<DragNumberInputProps> = ({
  value,
  onChange,
  min,
  max,
  step = 0.1,
  integer = false,
  prefix,
  prefixColor = 'text-zinc-400',
  disabled = false,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const dragStartRef = useRef<{ x: number; startVal: number; moved: boolean } | null>(null);

  const commit = (raw: string) => {
    const parsed = integer ? parseInt(raw, 10) : parseFloat(raw);
    if (!Number.isNaN(parsed)) {
      onChange(clamp(parsed, min, max));
    }
    setEditing(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || editing) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, startVal: value, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStartRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 2) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const scale = e.shiftKey ? 0.1 : 1.0;
    const raw = drag.startVal + dx * step * scale;
    const next = integer ? Math.round(raw) : Number(raw.toFixed(3));
    onChange(clamp(next, min, max));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStartRef.current;
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved && !disabled) {
      setDraft(integer ? String(Math.round(value)) : Number(value.toFixed(3)).toString());
      setEditing(true);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      className={`flex items-center h-6 rounded bg-[#141418] border border-zinc-700/70 overflow-hidden ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'hover:border-zinc-500 cursor-ew-resize'
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      {prefix && (
        <span className={`px-1.5 text-[10px] font-semibold border-r border-zinc-800 ${prefixColor}`}>
          {prefix}
        </span>
      )}
      {editing ? (
        <input
          autoFocus
          className="w-full h-full px-1.5 bg-zinc-950 text-zinc-100 text-[11px] font-mono outline-none"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(draft);
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <span className="w-full px-1.5 text-[11px] font-mono text-zinc-200 truncate">
          {integer ? Math.round(value) : value.toFixed(2)}
        </span>
      )}
    </div>
  );
};

interface Vec3InputProps {
  value: [number, number, number];
  onChange: (next: [number, number, number]) => void;
  step?: number;
  disabled?: boolean;
}

export const Vec3Input: React.FC<Vec3InputProps> = ({ value, onChange, step = 0.1, disabled }) => {
  const axes: Array<{ idx: 0 | 1 | 2; label: string; color: string }> = [
    { idx: 0, label: 'X', color: 'text-rose-400' },
    { idx: 1, label: 'Y', color: 'text-emerald-400' },
    { idx: 2, label: 'Z', color: 'text-sky-400' },
  ];

  return (
    <div className="grid grid-cols-3 gap-1 w-full">
      {axes.map(({ idx, label, color }) => (
        <DragNumberInput
          key={label}
          prefix={label}
          prefixColor={color}
          value={value[idx]}
          step={step}
          disabled={disabled}
          onChange={(v) => {
            const next: [number, number, number] = [value[0], value[1], value[2]];
            next[idx] = v;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
};

function rgbToHex([r, g, b]: [number, number, number]): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (
    '#' +
    [toByte(r), toByte(g), toByte(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [Number(r.toFixed(3)), Number(g.toFixed(3)), Number(b.toFixed(3))];
}

interface Color3InputProps {
  value: [number, number, number];
  onChange: (next: [number, number, number]) => void;
  hdr?: boolean;
  disabled?: boolean;
}

export const Color3Input: React.FC<Color3InputProps> = ({ value, onChange, hdr, disabled }) => {
  return (
    <div className="flex items-center gap-1.5 w-full">
      <input
        type="color"
        disabled={disabled}
        value={rgbToHex(value)}
        onChange={(e) => onChange(hexToRgb(e.target.value))}
        className="w-6 h-6 rounded border border-zinc-700 bg-transparent cursor-pointer shrink-0"
      />
      <Vec3Input value={value} onChange={onChange} step={0.02} disabled={disabled} />
      {hdr && (
        <span className="text-[9px] px-1 py-0.5 rounded bg-violet-500/20 text-violet-300 font-semibold">
          HDR
        </span>
      )}
    </div>
  );
};

interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  defaultOpen = true,
  trailing,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b border-zinc-800/80">
      <div
        className="flex items-center justify-between px-2.5 py-1.5 bg-[#202028] hover:bg-[#262630] cursor-pointer"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
          )}
          <span>{title}</span>
        </div>
        {trailing && <div onClick={(e) => e.stopPropagation()}>{trailing}</div>}
      </div>
      {open && <div className="px-2.5 py-2 space-y-1.5 bg-[#1b1b21]">{children}</div>}
    </div>
  );
};

export interface SchemaPropertyRowProps {
  prop: PropertyDesc;
  onChange: (value: PropertyValue) => void;
  mixed?: boolean;
  onReset?: () => void;
}

export const SchemaPropertyRow: React.FC<SchemaPropertyRowProps> = ({
  prop,
  onChange,
  mixed = false,
  onReset,
}) => {
  const modified = !mixed && isPropertyModified(prop);
  const canReset = !prop.readOnly && prop.defaultValue !== undefined && modified;
  const isMultiline = prop.kind === 'curve' || prop.kind === 'bitmask';

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else if (prop.defaultValue !== undefined) {
      onChange(structuredClone(prop.defaultValue));
    }
  };

  const renderControl = () => {
    switch (prop.kind) {
      case 'bool':
        return (
          <button
            type="button"
            disabled={prop.readOnly}
            onClick={() => onChange(!prop.value)}
            className={`w-8 h-4 rounded-full transition-colors flex items-center px-0.5 ${
              prop.value ? 'bg-violet-600 justify-end' : 'bg-zinc-700 justify-start'
            } ${prop.readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <span className="w-3 h-3 rounded-full bg-white shadow" />
          </button>
        );
      case 'int':
      case 'float':
        return (
          <DragNumberInput
            value={Number(prop.value)}
            min={prop.min}
            max={prop.max}
            step={prop.step ?? (prop.kind === 'int' ? 1 : 0.05)}
            integer={prop.kind === 'int'}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
      case 'vec3':
        return (
          <Vec3Input
            value={prop.value as [number, number, number]}
            step={prop.step ?? 0.1}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
      case 'color3':
        return (
          <Color3Input
            value={prop.value as [number, number, number]}
            hdr={prop.hdr}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
      case 'enum':
        return (
          <select
            disabled={prop.readOnly}
            value={String(prop.value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-6 px-1.5 rounded bg-[#141418] border border-zinc-700/70 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
          >
            {(prop.options ?? []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );
      case 'string':
        return (
          <input
            type="text"
            disabled={prop.readOnly}
            value={String(prop.value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-6 px-1.5 rounded bg-[#141418] border border-zinc-700/70 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
          />
        );
      case 'texture':
        return (
          <TextureSlotInput
            value={String(prop.value)}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
      case 'bitmask':
        return (
          <BitmaskInput
            value={Number(prop.value)}
            flags={prop.flags}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
      case 'curve':
        return (
          <CurveEditor
            value={prop.value as CurvePoint[]}
            disabled={prop.readOnly}
            onChange={(v) => onChange(v)}
          />
        );
    }
  };

  return (
    <div
      className={`grid grid-cols-[120px_1fr] gap-2 ${
        isMultiline ? 'items-start' : 'items-center'
      }`}
    >
      <div
        className={`flex items-center gap-1 min-w-0 ${isMultiline ? 'pt-1' : ''}`}
      >
        {modified && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0"
            title="Modified from default"
          />
        )}
        <span
          className={`text-[11px] truncate ${
            modified ? 'text-zinc-200 font-medium' : 'text-zinc-400'
          }`}
          title={prop.label}
        >
          {prop.label}
        </span>
        {mixed && (
          <span
            className="px-1 py-px rounded text-[9px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0"
            title="Selected entities have differing values for this property"
          >
            Mixed
          </span>
        )}
        {canReset && (
          <button
            type="button"
            title={`Reset ${prop.label} to default`}
            aria-label={`Reset ${prop.label} to default`}
            onClick={handleReset}
            className="ml-auto p-0.5 rounded text-zinc-500 hover:text-violet-300 hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
      <div className="min-w-0">{renderControl()}</div>
    </div>
  );
};
