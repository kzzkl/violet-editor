import React, { useEffect, useRef } from 'react';
import { profilerStream } from '@/profiler/profilerStream';
import type { ProfilerFrame } from '@/protocol/types';

export type BudgetDisplayMode = '60' | '120' | 'both';

const BUDGET_60_MS = 16.67;
const BUDGET_120_MS = 8.33;

interface FrameTimelineCanvasProps {
  offlineFrames: readonly ProfilerFrame[] | null;
  budgetMode: BudgetDisplayMode;
  selectedFrameIndex: number | null;
  pinnedAFrameIndex: number | null;
  pinnedBFrameIndex: number | null;
  onSelectFrame: (frame: ProfilerFrame) => void;
}

interface TimelineGeometry {
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  slotCount: number;
  slotOffset: number;
  barStep: number;
  frameCount: number;
}

function getBarColor(frameTimeMs: number, budgetMode: BudgetDisplayMode): string {
  if (budgetMode === '120') {
    if (frameTimeMs > BUDGET_120_MS) return '#f43f5e';
    if (frameTimeMs > BUDGET_120_MS * 0.8) return '#f59e0b';
    return '#8b5cf6';
  }
  if (budgetMode === '60') {
    if (frameTimeMs > BUDGET_60_MS) return '#f43f5e';
    if (frameTimeMs > BUDGET_60_MS * 0.8) return '#f59e0b';
    return '#8b5cf6';
  }
  // 'both'
  if (frameTimeMs > BUDGET_60_MS) return '#f43f5e';
  if (frameTimeMs > BUDGET_120_MS) return '#f59e0b';
  return '#8b5cf6';
}

/**
 * Canvas 2D frame-time history bar chart driven by `requestAnimationFrame`.
 *
 * // WHY: Hard Invariant #4 & P-005 — reads directly from `profilerStream` inside rAF with
 * // zero per-frame React state updates or array copies.
 */
export const FrameTimelineCanvas: React.FC<FrameTimelineCanvasProps> = ({
  offlineFrames,
  budgetMode,
  selectedFrameIndex,
  pinnedAFrameIndex,
  pinnedBFrameIndex,
  onSelectFrame,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    offlineFrames,
    budgetMode,
    selectedFrameIndex,
    pinnedAFrameIndex,
    pinnedBFrameIndex,
    onSelectFrame,
  });
  propsRef.current = {
    offlineFrames,
    budgetMode,
    selectedFrameIndex,
    pinnedAFrameIndex,
    pinnedBFrameIndex,
    onSelectFrame,
  };

  const dirtyRef = useRef(true);
  const lastStreamVersionRef = useRef(-1);
  const hoveredChronoIndexRef = useRef<number | null>(null);
  const geometryRef = useRef<TimelineGeometry>({
    padLeft: 6,
    padRight: 52,
    padTop: 12,
    padBottom: 6,
    slotCount: 60,
    slotOffset: 60,
    barStep: 8,
    frameCount: 0,
  });
  const sizeRef = useRef({ width: 520, height: 84 });

  // Mark canvas dirty whenever discrete UI props change.
  useEffect(() => {
    dirtyRef.current = true;
  }, [offlineFrames, budgetMode, selectedFrameIndex, pinnedAFrameIndex, pinnedBFrameIndex]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) {
      return;
    }

    const updateCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(120, Math.floor(rect.width));
      const height = Math.max(64, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { width, height };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      dirtyRef.current = true;
    };

    const observer = new ResizeObserver(updateCanvasSize);
    observer.observe(container);
    updateCanvasSize();

    const getFrameAt = (chronoIndex: number): ProfilerFrame | undefined => {
      const offline = propsRef.current.offlineFrames;
      if (offline) {
        return offline[chronoIndex];
      }
      return profilerStream.getFrameAt(chronoIndex);
    };

    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { width, height } = sizeRef.current;
      const dpr = window.devicePixelRatio || 1;
      const {
        offlineFrames: offline,
        budgetMode: mode,
        selectedFrameIndex: selIdx,
        pinnedAFrameIndex: pinA,
        pinnedBFrameIndex: pinB,
      } = propsRef.current;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background
      ctx.fillStyle = '#121217';
      ctx.fillRect(0, 0, width, height);

      const padLeft = 6;
      const padRight = 54;
      const padTop = 14;
      const padBottom = 6;
      const plotW = Math.max(20, width - padLeft - padRight);
      const plotH = Math.max(20, height - padTop - padBottom);

      const frameCount = offline ? offline.length : profilerStream.size;
      const slotCount = offline
        ? Math.max(frameCount, 1)
        : Math.max(60, Math.min(profilerStream.capacity, Math.max(frameCount, 60)));
      const slotOffset = Math.max(0, slotCount - frameCount);
      const barStep = plotW / slotCount;
      const barGap = barStep > 4 ? 1 : 0;
      const barW = Math.max(1, barStep - barGap);

      geometryRef.current = {
        padLeft,
        padRight,
        padTop,
        padBottom,
        slotCount,
        slotOffset,
        barStep,
        frameCount,
      };

      // Compute Y scale ceiling without allocating arrays
      let maxObservedMs = 0;
      if (offline) {
        for (let i = 0; i < offline.length; i += 1) {
          if (offline[i].frameTimeMs > maxObservedMs) {
            maxObservedMs = offline[i].frameTimeMs;
          }
        }
      } else {
        profilerStream.forEachFrame((frame) => {
          if (frame.frameTimeMs > maxObservedMs) {
            maxObservedMs = frame.frameTimeMs;
          }
        });
      }

      const referenceFloor = mode === '120' ? BUDGET_120_MS * 1.35 : BUDGET_60_MS * 1.2;
      const maxMs = Math.max(referenceFloor, maxObservedMs * 1.15, 2);

      const msToY = (ms: number): number =>
        padTop + plotH - Math.min(1, Math.max(0, ms / maxMs)) * plotH;

      // Subtle horizontal baseline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, padTop + plotH + 0.5);
      ctx.lineTo(width - padRight, padTop + plotH + 0.5);
      ctx.stroke();

      // Render frame bars
      const hoveredChrono = hoveredChronoIndexRef.current;
      let hoveredFrame: ProfilerFrame | null = null;

      const drawBar = (frame: ProfilerFrame, chronoIdx: number) => {
        const slot = slotOffset + chronoIdx;
        const x = padLeft + slot * barStep;
        const y = msToY(frame.frameTimeMs);
        const h = Math.max(1.5, padTop + plotH - y);

        const isSelected = selIdx !== null && frame.frameIndex === selIdx;
        const isHovered = hoveredChrono === chronoIdx;
        const isPinA = pinA !== null && frame.frameIndex === pinA;
        const isPinB = pinB !== null && frame.frameIndex === pinB;

        if (isHovered) {
          hoveredFrame = frame;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.fillRect(x, padTop, Math.max(barW, 2), plotH);
        }

        ctx.fillStyle = getBarColor(frame.frameTimeMs, mode);
        ctx.globalAlpha = isSelected || isHovered ? 1 : 0.85;
        ctx.fillRect(x, y, barW, h);
        ctx.globalAlpha = 1;

        if (isSelected) {
          ctx.strokeStyle = '#f4f4f5';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, barW - 1), Math.max(1, h - 1));
        }

        // Pin A / Pin B markers above plot area
        const centerX = x + barW * 0.5;
        if (isPinA) {
          ctx.fillStyle = '#22d3ee';
          ctx.beginPath();
          ctx.moveTo(centerX, 11);
          ctx.lineTo(centerX - 3.5, 4);
          ctx.lineTo(centerX + 3.5, 4);
          ctx.closePath();
          ctx.fill();
        }
        if (isPinB) {
          ctx.fillStyle = '#e879f9';
          ctx.beginPath();
          ctx.moveTo(centerX + (isPinA ? 4 : 0), 11);
          ctx.lineTo(centerX + (isPinA ? 0.5 : -3.5), 4);
          ctx.lineTo(centerX + (isPinA ? 7.5 : 3.5), 4);
          ctx.closePath();
          ctx.fill();
        }
      };

      if (offline) {
        for (let i = 0; i < offline.length; i += 1) {
          drawBar(offline[i], i);
        }
      } else {
        profilerStream.forEachFrame(drawBar);
      }

      // Budget reference lines
      const drawBudgetLine = (ms: number, label: string, color: string) => {
        if (ms > maxMs) return;
        const y = Math.round(msToY(ms)) + 0.5;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, width - padRight + 4, y);
        ctx.restore();
      };

      if (mode === '60' || mode === 'both') {
        drawBudgetLine(BUDGET_60_MS, '16.7ms', 'rgba(244, 63, 94, 0.8)');
      }
      if (mode === '120' || mode === 'both') {
        drawBudgetLine(BUDGET_120_MS, '8.3ms', 'rgba(245, 158, 11, 0.8)');
      }

      // Right axis max scale hint
      ctx.fillStyle = '#71717a';
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${maxMs.toFixed(1)}ms`, width - padRight + 4, 2);

      // Empty state or hover readout pill
      if (frameCount === 0) {
        ctx.fillStyle = '#71717a';
        ctx.font = '11px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Waiting for GPU frame timeline samples…', padLeft + plotW / 2, padTop + plotH / 2);
      } else if (hoveredFrame !== null) {
        const f: ProfilerFrame = hoveredFrame;
        const text = `Frame #${f.frameIndex} · ${f.frameTimeMs.toFixed(2)} ms (${f.fps.toFixed(1)} FPS) · Click to inspect`;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const metrics = ctx.measureText(text);
        const boxW = Math.min(plotW - 8, metrics.width + 12);
        const boxX = padLeft + 4;
        const boxY = 2;
        ctx.fillStyle = 'rgba(20, 20, 26, 0.92)';
        ctx.fillRect(boxX, boxY, boxW, 16);
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, 15);
        ctx.fillStyle = '#e4e4e7';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, boxX + 6, boxY + 8.5, boxW - 10);
      } else {
        ctx.fillStyle = '#71717a';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const label = offline
          ? `Offline Trace · ${frameCount} frame${frameCount === 1 ? '' : 's'} · Click bar to inspect`
          : `Ring Buffer ${frameCount}/${profilerStream.capacity} · Click bar to freeze & inspect`;
        ctx.fillText(label, padLeft + 2, 2);
      }

      ctx.restore();
    };

    const resolveChronoIndex = (clientX: number): number | null => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const geom = geometryRef.current;
      if (geom.frameCount === 0 || x < geom.padLeft || x > rect.width - geom.padRight) {
        return null;
      }
      const slot = Math.floor((x - geom.padLeft) / geom.barStep);
      const chronoIdx = slot - geom.slotOffset;
      if (chronoIdx < 0 || chronoIdx >= geom.frameCount) {
        return null;
      }
      return chronoIdx;
    };

    const handleMouseMove = (e: MouseEvent) => {
      const nextIdx = resolveChronoIndex(e.clientX);
      if (nextIdx !== hoveredChronoIndexRef.current) {
        hoveredChronoIndexRef.current = nextIdx;
        dirtyRef.current = true;
      }
    };

    const handleMouseLeave = () => {
      if (hoveredChronoIndexRef.current !== null) {
        hoveredChronoIndexRef.current = null;
        dirtyRef.current = true;
      }
    };

    const handleClick = (e: MouseEvent) => {
      const chronoIdx = resolveChronoIndex(e.clientX);
      if (chronoIdx === null) return;
      const frame = getFrameAt(chronoIdx);
      if (frame) {
        propsRef.current.onSelectFrame(frame);
      }
    };

    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mouseleave', handleMouseLeave);
    canvas.addEventListener('click', handleClick);

    let rafId = 0;
    const tick = () => {
      const streamVersion = propsRef.current.offlineFrames ? -1 : profilerStream.getVersion();
      if (dirtyRef.current || streamVersion !== lastStreamVersionRef.current) {
        lastStreamVersionRef.current = streamVersion;
        dirtyRef.current = false;
        draw();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      canvas.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('mouseleave', handleMouseLeave);
      canvas.removeEventListener('click', handleClick);
    };
  }, []);

  return (
    <div ref={containerRef} className="w-full h-[84px] relative select-none">
      <canvas
        ref={canvasRef}
        className="w-full h-full block rounded border border-zinc-800 cursor-crosshair"
      />
    </div>
  );
};
