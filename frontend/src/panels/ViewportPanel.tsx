import React, { useEffect, useRef, useState } from 'react';
import { Camera, Eye, Grid } from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';
import type { ViewportDebugMode } from '@/protocol/types';

const DEBUG_MODES: Array<{ value: ViewportDebugMode; label: string }> = [
  { value: 'final', label: 'Lit (Final)' },
  { value: 'albedo', label: 'GBuffer: Albedo' },
  { value: 'normal', label: 'GBuffer: Normal' },
  { value: 'roughness', label: 'GBuffer: Roughness' },
  { value: 'visibility', label: 'Visibility Buffer' },
  { value: 'vsm_pages', label: 'VSM Pages' },
  { value: 'gtao', label: 'GTAO' },
  { value: 'wireframe', label: 'Wireframe' },
];

interface ViewportPanelProps {
  viewportId?: string;
}

export const ViewportPanel: React.FC<ViewportPanelProps> = ({ viewportId = 'main' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sizeText, setSizeText] = useState('0 × 0');

  const mode = useEditorStore((s) => s.mode);
  const rendererState = useEditorStore((s) => s.rendererState);
  const latestFrame = useEditorStore((s) => s.latestProfilerFrame);
  const debugMode = useEditorStore((s) => s.viewportDebugModes[viewportId] ?? 'final');
  const updateViewportRect = useEditorStore((s) => s.updateViewportRect);
  const removeViewportRect = useEditorStore((s) => s.removeViewportRect);
  const setViewportDebugMode = useEditorStore((s) => s.setViewportDebugMode);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const sync = () => {
      const rect = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(0, Math.round(rect.width * dpr));
      const h = Math.max(0, Math.round(rect.height * dpr));
      setSizeText(`${w} × ${h}`);

      updateViewportRect({
        id: viewportId,
        x: Math.max(0, Math.round(rect.left * dpr)),
        y: Math.max(0, Math.round(rect.top * dpr)),
        width: w,
        height: h,
        visible: w > 0 && h > 0,
      });
    };

    const observer = new ResizeObserver(sync);
    observer.observe(el);
    window.addEventListener('resize', sync);
    sync();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', sync);
      removeViewportRect(viewportId);
    };
  }, [viewportId, updateViewportRect, removeViewportRect]);

  return (
    <div className="flex flex-col w-full h-full bg-transparent">
      {/* Slim viewport header bar */}
      <div className="flex items-center justify-between h-7 px-2 bg-[#1a1a21]/95 border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-[11px] font-medium text-zinc-300">
            <Camera className="w-3.5 h-3.5 text-violet-400" />
            Perspective
          </span>
          <div className="flex items-center gap-1">
            <Eye className="w-3.5 h-3.5 text-zinc-400" />
            <select
              value={debugMode}
              onChange={(e) => setViewportDebugMode(viewportId, e.target.value as ViewportDebugMode)}
              className="h-5 px-1.5 rounded bg-[#121216] border border-zinc-700 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
            >
              {DEBUG_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-400">
          <span>{rendererState?.activeRenderer === 'path_tracing' ? 'Path Tracing' : 'Deferred'}</span>
          <span>{sizeText}</span>
          {latestFrame && (
            <span className="text-emerald-400">
              {latestFrame.fps.toFixed(0)} FPS ({latestFrame.frameTimeMs.toFixed(2)} ms)
            </span>
          )}
        </div>
      </div>

      {/* Native Vulkan punch-through region */}
      <div
        ref={containerRef}
        className={`relative flex-1 w-full h-full ${
          mode === 'live' ? 'bg-transparent' : 'bg-[#0e0e13]'
        }`}
      >
        {mode === 'mock' && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 50% 42%, rgba(139,92,246,0.16), transparent 55%), linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 32px 32px, 32px 32px',
            }}
          >
            <Grid className="w-8 h-8 text-violet-400/70 mb-2" />
            <div className="text-xs font-semibold text-zinc-300">
              Native Vulkan Viewport Slot ({viewportId})
            </div>
            <div className="text-[11px] text-zinc-500 mt-1">
              Transparent CEF OSR composite region · Debug View: {debugMode} · {sizeText}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
