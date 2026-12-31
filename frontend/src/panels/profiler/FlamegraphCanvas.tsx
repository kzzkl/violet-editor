import React, { useEffect, useImperativeHandle, useRef } from 'react';
import {
  buildFlamegraphBlocks,
  DEFAULT_FLAMEGRAPH_VIEWPORT,
  focusBlockViewport,
  getFlamegraphBlockRect,
  getFlamegraphZoomFactor,
  hitTestFlamegraph,
  panFlamegraphViewport,
  zoomFlamegraphViewport,
  type FlamegraphBlock,
  type FlamegraphLayout,
  type FlamegraphRenderMetrics,
  type FlamegraphViewport,
} from '@/profiler/flamegraph';
import { profilerStream } from '@/profiler/profilerStream';
import type { ProfilerFrame } from '@/protocol/types';

export interface FlamegraphCanvasHandle {
  resetZoom: () => void;
}

interface FlamegraphCanvasProps {
  /** When non-null, inspect this frozen/selected/offline frame; otherwise follow live stream. */
  inspectedFrame: ProfilerFrame | null;
  isOffline: boolean;
  onZoomStateChange?: (isZoomed: boolean) => void;
}

function chooseRulerStepMs(visibleMs: number): number {
  if (visibleMs <= 0) return 1;
  const targetTicks = 7;
  const rawStep = visibleMs / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  if (norm <= 1) return mag;
  if (norm <= 2) return 2 * mag;
  if (norm <= 5) return 5 * mag;
  return 10 * mag;
}

function formatAxisMs(ms: number, stepMs: number): string {
  if (stepMs < 0.01) return `${ms.toFixed(3)}ms`;
  if (stepMs < 0.1) return `${ms.toFixed(2)}ms`;
  if (stepMs < 1) return `${ms.toFixed(2)}ms`;
  return `${ms.toFixed(1)}ms`;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = '…';
  const ellipsisW = ctx.measureText(ellipsis).width;
  if (ellipsisW >= maxWidth) return '';

  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid)).width + ellipsisW <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo)}${ellipsis}` : '';
}

/**
 * Interactive Canvas 2D GPU Flamegraph driven by `requestAnimationFrame`.
 *
 * Supports mouse-wheel horizontal zoom, click-drag horizontal pan, click-to-zoom into a pass,
 * double-click reset, and canvas-rendered tooltips — all via refs with zero per-frame React churn.
 */
export const FlamegraphCanvas = React.forwardRef<FlamegraphCanvasHandle, FlamegraphCanvasProps>(
  ({ inspectedFrame, isOffline, onZoomStateChange }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const propsRef = useRef({ inspectedFrame, isOffline, onZoomStateChange });
    propsRef.current = { inspectedFrame, isOffline, onZoomStateChange };

    const viewportRef = useRef<FlamegraphViewport>({ ...DEFAULT_FLAMEGRAPH_VIEWPORT });
    const isZoomedReportedRef = useRef(false);
    const hoveredBlockRef = useRef<FlamegraphBlock | null>(null);
    const pointerRef = useRef<{ x: number; y: number } | null>(null);
    const dragRef = useRef({ active: false, startX: 0, lastX: 0, moved: false });
    const sizeRef = useRef({ width: 600, height: 220 });
    const dirtyRef = useRef(true);
    const lastStreamVersionRef = useRef(-1);

    const cachedLayoutRef = useRef<{
      frame: ProfilerFrame | null;
      layout: FlamegraphLayout;
    }>({
      frame: null,
      layout: { totalMs: 0, maxDepth: 0, blocks: [] },
    });

    const reportZoomState = (vp: FlamegraphViewport) => {
      const zoomed = getFlamegraphZoomFactor(vp) > 1.01;
      if (zoomed !== isZoomedReportedRef.current) {
        isZoomedReportedRef.current = zoomed;
        propsRef.current.onZoomStateChange?.(zoomed);
      }
    };

    useImperativeHandle(ref, () => ({
      resetZoom: () => {
        viewportRef.current = { ...DEFAULT_FLAMEGRAPH_VIEWPORT };
        reportZoomState(viewportRef.current);
        dirtyRef.current = true;
      },
    }));

    useEffect(() => {
      dirtyRef.current = true;
    }, [inspectedFrame, isOffline]);

    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) {
        return;
      }

      const getMetrics = (): FlamegraphRenderMetrics => ({
        width: sizeRef.current.width,
        height: sizeRef.current.height,
        paddingLeft: 8,
        paddingRight: 8,
        paddingTop: 24,
        rowHeight: 22,
        rowGap: 3,
      });

      const getActiveFrame = (): ProfilerFrame | null => {
        const pinned = propsRef.current.inspectedFrame;
        if (pinned !== null) {
          return pinned;
        }
        return profilerStream.getLatestFrame() ?? null;
      };

      const getActiveLayout = (): { frame: ProfilerFrame | null; layout: FlamegraphLayout } => {
        const frame = getActiveFrame();
        if (frame !== cachedLayoutRef.current.frame) {
          cachedLayoutRef.current = {
            frame,
            layout: frame ? buildFlamegraphBlocks(frame) : { totalMs: 0, maxDepth: 0, blocks: [] },
          };
        }
        return cachedLayoutRef.current;
      };

      const updateSize = () => {
        const rect = container.getBoundingClientRect();
        const width = Math.max(160, Math.floor(rect.width));
        const height = Math.max(120, Math.floor(rect.height));
        const dpr = window.devicePixelRatio || 1;
        sizeRef.current = { width, height };
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        dirtyRef.current = true;
      };

      const observer = new ResizeObserver(updateSize);
      observer.observe(container);
      updateSize();

      const drawTooltip = (
        ctx: CanvasRenderingContext2D,
        block: FlamegraphBlock,
        pointer: { x: number; y: number },
        width: number,
        height: number,
      ) => {
        const title = block.name;
        const pathLine = block.path;
        const line1 = `Total: ${block.rawTimeMs.toFixed(3)} ms (${block.framePct.toFixed(1)}% frame)`;
        const line2 = `Self:  ${block.selfMs.toFixed(3)} ms  ·  Parent: ${block.parentPct.toFixed(1)}%`;
        const hint = 'Click to zoom · Wheel to scale · Drag to pan';

        ctx.save();
        ctx.font = 'bold 11px Inter, system-ui, sans-serif';
        const wTitle = ctx.measureText(title).width;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const wPath = Math.min(340, ctx.measureText(pathLine).width);
        const w1 = ctx.measureText(line1).width;
        const w2 = ctx.measureText(line2).width;
        const wHint = ctx.measureText(hint).width;

        const boxW = Math.min(width - 16, Math.max(wTitle, wPath, w1, w2, wHint) + 20);
        const boxH = 82;

        let bx = pointer.x + 14;
        let by = pointer.y + 14;
        if (bx + boxW > width - 8) {
          bx = Math.max(8, pointer.x - boxW - 14);
        }
        if (by + boxH > height - 8) {
          by = Math.max(8, pointer.y - boxH - 14);
        }

        ctx.fillStyle = 'rgba(18, 18, 24, 0.96)';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeStyle = block.borderColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        ctx.font = 'bold 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#f4f4f5';
        ctx.fillText(truncateText(ctx, title, boxW - 16), bx + 8, by + 7);

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = '#a1a1aa';
        ctx.fillText(truncateText(ctx, pathLine, boxW - 16), bx + 8, by + 23);

        ctx.fillStyle = '#e4e4e7';
        ctx.fillText(line1, bx + 8, by + 39);
        ctx.fillStyle = '#c4b5fd';
        ctx.fillText(line2, bx + 8, by + 53);

        ctx.fillStyle = '#71717a';
        ctx.fillText(truncateText(ctx, hint, boxW - 16), bx + 8, by + 67);
        ctx.restore();
      };

      const draw = () => {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const metrics = getMetrics();
        const { width, height, paddingLeft, paddingRight, paddingTop } = metrics;
        const plotW = Math.max(1, width - paddingLeft - paddingRight);
        const dpr = window.devicePixelRatio || 1;
        const { frame, layout } = getActiveLayout();
        const vp = viewportRef.current;

        // Recompute hovered block if pointer is currently over canvas
        if (pointerRef.current && !dragRef.current.active) {
          hoveredBlockRef.current = hitTestFlamegraph(
            layout,
            vp,
            pointerRef.current.x,
            pointerRef.current.y,
            metrics,
          );
        } else if (!pointerRef.current) {
          hoveredBlockRef.current = null;
        }

        ctx.save();
        ctx.scale(dpr, dpr);

        // Background
        ctx.fillStyle = '#14141a';
        ctx.fillRect(0, 0, width, height);

        // Top ms ruler strip
        ctx.fillStyle = '#191921';
        ctx.fillRect(0, 0, width, paddingTop - 2);
        ctx.strokeStyle = '#272732';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, paddingTop - 1.5);
        ctx.lineTo(width, paddingTop - 1.5);
        ctx.stroke();

        if (!frame || layout.blocks.length === 0) {
          ctx.fillStyle = '#71717a';
          ctx.font = '12px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            'Waiting for GPU profiler flamegraph samples…',
            width / 2,
            paddingTop + (height - paddingTop) / 2,
          );
          ctx.restore();
          return;
        }

        // Ruler ticks & vertical gridlines
        const startMs = vp.viewStart * layout.totalMs;
        const endMs = vp.viewEnd * layout.totalMs;
        const visibleMs = Math.max(1e-6, endMs - startMs);
        const stepMs = chooseRulerStepMs(visibleMs);
        const firstTick = Math.ceil(startMs / stepMs) * stepMs;

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textBaseline = 'middle';

        for (let tick = firstTick; tick <= endMs + stepMs * 0.001; tick += stepMs) {
          const norm = (tick - startMs) / visibleMs;
          const x = paddingLeft + norm * plotW;
          if (x < paddingLeft - 1 || x > width - paddingRight + 1) continue;

          // Subtle vertical grid line
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, paddingTop);
          ctx.lineTo(Math.round(x) + 0.5, height);
          ctx.stroke();

          // Ruler notch
          ctx.strokeStyle = '#52525b';
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, paddingTop - 6);
          ctx.lineTo(Math.round(x) + 0.5, paddingTop - 2);
          ctx.stroke();

          ctx.fillStyle = '#a1a1aa';
          ctx.textAlign = norm > 0.9 ? 'right' : 'left';
          ctx.fillText(formatAxisMs(tick, stepMs), x + (norm > 0.9 ? -3 : 3), (paddingTop - 2) / 2);
        }

        // Draw flamegraph blocks
        const hoveredId = hoveredBlockRef.current?.id ?? null;

        for (const block of layout.blocks) {
          const rect = getFlamegraphBlockRect(block, layout.totalMs, vp, metrics);
          if (!rect) continue;

          const isHovered = block.id === hoveredId;

          ctx.fillStyle = block.color;
          ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

          if (isHovered) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
          }

          // Top accent stripe & crisp border
          ctx.fillStyle = block.borderColor;
          ctx.fillRect(rect.x, rect.y, rect.width, 2);

          ctx.strokeStyle = isHovered ? '#ffffff' : 'rgba(15, 15, 20, 0.75)';
          ctx.lineWidth = isHovered ? 1.25 : 1;
          ctx.strokeRect(
            rect.x + 0.5,
            rect.y + 0.5,
            Math.max(1, rect.width - 1),
            Math.max(1, rect.height - 1),
          );

          // Label inside bar
          if (rect.width >= 30) {
            const fullLabel = `${block.name} (${block.rawTimeMs.toFixed(2)} ms)`;
            ctx.font = '11px Inter, system-ui, sans-serif';
            const label =
              ctx.measureText(fullLabel).width <= rect.width - 8
                ? fullLabel
                : truncateText(ctx, block.name, rect.width - 8);

            if (label.length > 0) {
              ctx.fillStyle = '#f4f4f5';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(label, rect.x + 5, rect.y + rect.height / 2 + 1);
            }
          }
        }

        // Bottom status / zoom badge
        const zoomFactor = getFlamegraphZoomFactor(vp);
        const modeTag = propsRef.current.isOffline
          ? 'OFFLINE'
          : propsRef.current.inspectedFrame !== null
            ? 'FROZEN'
            : 'LIVE';
        const statusText =
          zoomFactor > 1.01
            ? `${modeTag} · Frame #${frame.frameIndex} (${layout.totalMs.toFixed(2)} ms) · ${zoomFactor.toFixed(1)}x zoom · Dbl-click to reset`
            : `${modeTag} · Frame #${frame.frameIndex} (${layout.totalMs.toFixed(2)} ms) · Wheel zoom · Click pass to focus`;

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const statusW = Math.min(width - 16, ctx.measureText(statusText).width + 14);
        const statusX = width - statusW - 8;
        const statusY = height - 22;
        ctx.fillStyle = 'rgba(18, 18, 24, 0.88)';
        ctx.fillRect(statusX, statusY, statusW, 17);
        ctx.strokeStyle = 'rgba(63, 63, 70, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(statusX + 0.5, statusY + 0.5, statusW - 1, 16);
        ctx.fillStyle = '#a1a1aa';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(statusText, statusX + 7, statusY + 8.5, statusW - 12);

        // Hover tooltip
        if (hoveredBlockRef.current && pointerRef.current && !dragRef.current.active) {
          drawTooltip(ctx, hoveredBlockRef.current, pointerRef.current, width, height);
        }

        ctx.restore();
      };

      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const metrics = getMetrics();
        const plotW = Math.max(1, metrics.width - metrics.paddingLeft - metrics.paddingRight);
        const x = e.clientX - rect.left;
        const anchorRatio = (x - metrics.paddingLeft) / plotW;
        const zoomFactor = e.deltaY < 0 ? 0.82 : 1.22;

        viewportRef.current = zoomFlamegraphViewport(viewportRef.current, anchorRatio, zoomFactor);
        reportZoomState(viewportRef.current);
        dirtyRef.current = true;
      };

      const handleMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) return;
        dragRef.current = {
          active: true,
          startX: e.clientX,
          lastX: e.clientX,
          moved: false,
        };
      };

      const handleWindowMouseMove = (e: MouseEvent) => {
        const rect = canvas.getBoundingClientRect();
        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;

        if (dragRef.current.active) {
          const dx = e.clientX - dragRef.current.lastX;
          if (Math.abs(e.clientX - dragRef.current.startX) > 4) {
            dragRef.current.moved = true;
          }
          dragRef.current.lastX = e.clientX;
          if (dragRef.current.moved) {
            const metrics = getMetrics();
            const plotW = Math.max(1, metrics.width - metrics.paddingLeft - metrics.paddingRight);
            viewportRef.current = panFlamegraphViewport(viewportRef.current, dx, plotW);
            dirtyRef.current = true;
          }
          return;
        }

        if (localX >= 0 && localX <= rect.width && localY >= 0 && localY <= rect.height) {
          pointerRef.current = { x: localX, y: localY };
          dirtyRef.current = true;
        }
      };

      const handleWindowMouseUp = (e: MouseEvent) => {
        if (!dragRef.current.active) return;
        const wasDrag = dragRef.current.moved;
        dragRef.current.active = false;
        dragRef.current.moved = false;

        if (!wasDrag) {
          const rect = canvas.getBoundingClientRect();
          const localX = e.clientX - rect.left;
          const localY = e.clientY - rect.top;
          const { layout } = getActiveLayout();
          const hit = hitTestFlamegraph(layout, viewportRef.current, localX, localY, getMetrics());
          if (hit) {
            viewportRef.current = focusBlockViewport(hit, layout.totalMs);
            reportZoomState(viewportRef.current);
            dirtyRef.current = true;
          }
        }
      };

      const handleMouseLeave = () => {
        pointerRef.current = null;
        hoveredBlockRef.current = null;
        dirtyRef.current = true;
      };

      const handleDoubleClick = () => {
        viewportRef.current = { ...DEFAULT_FLAMEGRAPH_VIEWPORT };
        reportZoomState(viewportRef.current);
        dirtyRef.current = true;
      };

      canvas.addEventListener('wheel', handleWheel, { passive: false });
      canvas.addEventListener('mousedown', handleMouseDown);
      canvas.addEventListener('mouseleave', handleMouseLeave);
      canvas.addEventListener('dblclick', handleDoubleClick);
      window.addEventListener('mousemove', handleWindowMouseMove);
      window.addEventListener('mouseup', handleWindowMouseUp);

      let rafId = 0;
      const tick = () => {
        const followingLive = propsRef.current.inspectedFrame === null;
        const streamVersion = followingLive ? profilerStream.getVersion() : -1;
        if (dirtyRef.current || (followingLive && streamVersion !== lastStreamVersionRef.current)) {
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
        canvas.removeEventListener('wheel', handleWheel);
        canvas.removeEventListener('mousedown', handleMouseDown);
        canvas.removeEventListener('mouseleave', handleMouseLeave);
        canvas.removeEventListener('dblclick', handleDoubleClick);
        window.removeEventListener('mousemove', handleWindowMouseMove);
        window.removeEventListener('mouseup', handleWindowMouseUp);
      };
    }, []);

    return (
      <div ref={containerRef} className="flex-1 min-h-0 w-full relative select-none">
        <canvas ref={canvasRef} className="w-full h-full block cursor-grab active:cursor-grabbing" />
      </div>
    );
  },
);

FlamegraphCanvas.displayName = 'FlamegraphCanvas';
