import React, { useId, useRef, useState } from 'react';
import type { CurvePoint } from '@/protocol/types';
import {
  CURVE_PRESETS,
  addCurvePoint,
  normalizeCurvePoints,
  removeCurvePoint,
  updateCurvePoint,
} from './controlHelpers';

export interface CurveEditorProps {
  value: CurvePoint[];
  onChange: (next: CurvePoint[]) => void;
  disabled?: boolean;
}

const SVG_WIDTH = 200;
const SVG_HEIGHT = 84;
const PAD_X = 10;
const PAD_Y = 8;
const PLOT_W = SVG_WIDTH - PAD_X * 2;
const PLOT_H = SVG_HEIGHT - PAD_Y * 2;

function toSvgX(x: number): number {
  return PAD_X + x * PLOT_W;
}

function toSvgY(y: number): number {
  return PAD_Y + (1 - y) * PLOT_H;
}

export const CurveEditor: React.FC<CurveEditorProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const gradientId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const draggingIndexRef = useRef<number | null>(null);

  const points = normalizeCurvePoints(value);

  const clientToNormalized = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const svgX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const svgY = ((clientY - rect.top) / rect.height) * SVG_HEIGHT;
    const u = (svgX - PAD_X) / PLOT_W;
    const v = 1 - (svgY - PAD_Y) / PLOT_H;
    return [Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v))];
  };

  const handlePointPointerDown = (
    index: number,
    event: React.PointerEvent<SVGCircleElement>,
  ) => {
    if (disabled || event.button !== 0) return;
    event.stopPropagation();
    draggingIndexRef.current = index;
    setActiveIndex(index);
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const handleSvgPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const idx = draggingIndexRef.current;
    if (idx === null || disabled) return;
    const coords = clientToNormalized(event.clientX, event.clientY);
    if (!coords) return;
    onChange(updateCurvePoint(points, idx, coords[0], coords[1]));
  };

  const finishDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    draggingIndexRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSvgDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (disabled) return;
    const coords = clientToNormalized(event.clientX, event.clientY);
    if (!coords) return;
    onChange(addCurvePoint(points, coords[0], coords[1]));
  };

  const polylineStr = points.map(([x, y]) => `${toSvgX(x)},${toSvgY(y)}`).join(' ');
  const areaPathStr =
    points.length > 0
      ? `M ${toSvgX(points[0][0])},${toSvgY(0)} ` +
        points.map(([x, y]) => `L ${toSvgX(x)},${toSvgY(y)}`).join(' ') +
        ` L ${toSvgX(points[points.length - 1][0])},${toSvgY(0)} Z`
      : '';

  const activePoint =
    activeIndex !== null && activeIndex < points.length ? points[activeIndex] : null;

  return (
    <div className={`w-full space-y-1 ${disabled ? 'opacity-50' : ''}`}>
      <div className="rounded bg-[#121217] border border-zinc-700/70 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className={`w-full h-[84px] block select-none ${
            disabled ? 'cursor-not-allowed' : 'cursor-crosshair'
          }`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onDoubleClick={handleSvgDoubleClick}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.38" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Plot frame */}
          <rect
            x={PAD_X}
            y={PAD_Y}
            width={PLOT_W}
            height={PLOT_H}
            fill="#14141a"
            stroke="#272732"
            strokeWidth="1"
          />

          {/* Subtle quarter grid lines */}
          {[0.25, 0.5, 0.75].map((t) => (
            <g key={t}>
              <line
                x1={toSvgX(t)}
                y1={PAD_Y}
                x2={toSvgX(t)}
                y2={PAD_Y + PLOT_H}
                stroke="#23232e"
                strokeWidth="0.75"
                strokeDasharray="2 2"
              />
              <line
                x1={PAD_X}
                y1={toSvgY(t)}
                x2={PAD_X + PLOT_W}
                y2={toSvgY(t)}
                stroke="#23232e"
                strokeWidth="0.75"
                strokeDasharray="2 2"
              />
            </g>
          ))}

          {/* Filled curve area & stroke */}
          {areaPathStr && <path d={areaPathStr} fill={`url(#${gradientId})`} />}
          <polyline
            points={polylineStr}
            fill="none"
            stroke="#a78bfa"
            strokeWidth="1.75"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Interactive control points */}
          {points.map(([x, y], index) => {
            const isEndpoint = index === 0 || index === points.length - 1;
            const isActive = activeIndex === index;
            return (
              <circle
                key={`${index}-${x}-${y}`}
                cx={toSvgX(x)}
                cy={toSvgY(y)}
                r={isActive ? 4.5 : 3.5}
                fill={isActive ? '#f5f3ff' : isEndpoint ? '#8b5cf6' : '#c4b5fd'}
                stroke="#18181f"
                strokeWidth="1.25"
                className={disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}
                onPointerDown={(e) => handlePointPointerDown(index, e)}
                onPointerEnter={() => setActiveIndex(index)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!disabled && !isEndpoint) {
                    onChange(removeCurvePoint(points, index));
                    setActiveIndex(null);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!disabled && !isEndpoint) {
                    onChange(removeCurvePoint(points, index));
                    setActiveIndex(null);
                  }
                }}
              >
                <title>
                  {isEndpoint
                    ? `Endpoint (${x.toFixed(2)}, ${y.toFixed(2)}) — drag vertically`
                    : `Point #${index} (${x.toFixed(2)}, ${y.toFixed(2)}) — drag to move, right-click to remove`}
                </title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-between gap-1 text-[9px] text-zinc-500">
        <span className="font-mono truncate" title="Double-click canvas to add point; right-click interior point to remove">
          {activePoint
            ? `(${activePoint[0].toFixed(2)}, ${activePoint[1].toFixed(2)})`
            : `${points.length} pts · dbl-click +`}
        </span>
        {!disabled && (
          <div className="flex items-center gap-1 shrink-0">
            {Object.entries(CURVE_PRESETS).map(([presetKey, preset]) => (
              <button
                key={presetKey}
                type="button"
                onClick={() => onChange(preset.points.map(([px, py]): CurvePoint => [px, py]))}
                className="px-1 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
