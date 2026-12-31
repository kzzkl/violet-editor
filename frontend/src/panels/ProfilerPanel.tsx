import React, { useCallback, useRef, useState } from 'react';
import {
  Activity,
  Download,
  FileJson,
  Flame,
  GitCompare,
  Pause,
  Pin,
  Play,
  Radio,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { cloneProfilerFrame } from '@/profiler/comparison';
import { profilerStream } from '@/profiler/profilerStream';
import {
  exportChromeTraceJson,
  exportVioletProfilerJson,
  parseProfilerImport,
  type ProfilerImportFormat,
} from '@/profiler/traceIo';
import { useEditorStore } from '@/stores/editorStore';
import type { ProfilerFrame } from '@/protocol/types';
import { FlamegraphCanvas, type FlamegraphCanvasHandle } from './profiler/FlamegraphCanvas';
import { FrameCompareView } from './profiler/FrameCompareView';
import { FrameTimelineCanvas, type BudgetDisplayMode } from './profiler/FrameTimelineCanvas';
import { ProfilerLiveHeaderStats } from './profiler/ProfilerHudBadge';

type ProfilerViewTab = 'flamegraph' | 'compare';

interface OfflineTraceSession {
  fileName: string;
  format: ProfilerImportFormat;
  frames: ProfilerFrame[];
  warnings: string[];
}

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function findWorstInArray(frames: readonly ProfilerFrame[]): ProfilerFrame | null {
  let worst: ProfilerFrame | null = null;
  for (const frame of frames) {
    if (worst === null || frame.frameTimeMs >= worst.frameTimeMs) {
      worst = frame;
    }
  }
  return worst;
}

export const ProfilerPanel: React.FC = () => {
  const paused = useEditorStore((s) => s.profilerPaused);
  const setPaused = useEditorStore((s) => s.setProfilerPaused);

  const flamegraphRef = useRef<FlamegraphCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [viewTab, setViewTab] = useState<ProfilerViewTab>('flamegraph');
  const [budgetMode, setBudgetMode] = useState<BudgetDisplayMode>('both');
  const [selectedFrame, setSelectedFrame] = useState<ProfilerFrame | null>(null);
  const [pinnedA, setPinnedA] = useState<ProfilerFrame | null>(null);
  const [pinnedB, setPinnedB] = useState<ProfilerFrame | null>(null);
  const [offlineSession, setOfflineSession] = useState<OfflineTraceSession | null>(null);
  const [isFlamegraphZoomed, setIsFlamegraphZoomed] = useState(false);
  const [ioError, setIoError] = useState<string | null>(null);
  const [ioNotice, setIoNotice] = useState<string | null>(null);

  const activeInspectedFrame = offlineSession
    ? (selectedFrame ?? offlineSession.frames[offlineSession.frames.length - 1] ?? null)
    : selectedFrame;

  const resolveCurrentFrame = useCallback((): ProfilerFrame | null => {
    if (activeInspectedFrame) {
      return activeInspectedFrame;
    }
    return profilerStream.getLatestFrame() ?? null;
  }, [activeInspectedFrame]);

  const handleSelectTimelineFrame = useCallback((frame: ProfilerFrame) => {
    setSelectedFrame(cloneProfilerFrame(frame));
    setIoNotice(null);
  }, []);

  const handlePinFrameA = useCallback(() => {
    const current = resolveCurrentFrame();
    if (!current) {
      setIoError('No profiler frame available yet to pin as Frame A.');
      return;
    }
    const cloned = cloneProfilerFrame(current);
    setPinnedA(cloned);
    setIoError(null);
    setIoNotice(`Pinned Frame #${cloned.frameIndex} (${cloned.frameTimeMs.toFixed(2)} ms) as A`);
  }, [resolveCurrentFrame]);

  const handlePinFrameB = useCallback(() => {
    const current = resolveCurrentFrame();
    if (!current) {
      setIoError('No profiler frame available yet to pin as Frame B.');
      return;
    }
    const cloned = cloneProfilerFrame(current);
    setPinnedB(cloned);
    setIoError(null);
    setIoNotice(`Pinned Frame #${cloned.frameIndex} (${cloned.frameTimeMs.toFixed(2)} ms) as B`);
  }, [resolveCurrentFrame]);

  const handleCaptureWorstSpike = useCallback(() => {
    const worst = offlineSession
      ? findWorstInArray(offlineSession.frames)
      : (profilerStream.findWorstSpike()?.frame ?? null);

    if (!worst) {
      setIoError('No profiler frames buffered yet to capture a worst spike.');
      return;
    }

    const cloned = cloneProfilerFrame(worst);
    setSelectedFrame(cloned);
    setPinnedB(cloned);
    setIoError(null);
    setIoNotice(
      `Captured worst spike: Frame #${cloned.frameIndex} (${cloned.frameTimeMs.toFixed(2)} ms) → pinned as B`,
    );
  }, [offlineSession]);

  const handleSwapPins = useCallback(() => {
    setPinnedA(pinnedB);
    setPinnedB(pinnedA);
  }, [pinnedA, pinnedB]);

  const collectExportFrames = useCallback((): ProfilerFrame[] => {
    if (offlineSession) {
      return offlineSession.frames;
    }
    const liveFrames = profilerStream.getFramesSnapshot();
    if (liveFrames.length > 0) {
      return liveFrames;
    }
    return selectedFrame ? [selectedFrame] : [];
  }, [offlineSession, selectedFrame]);

  const handleExportChromeTrace = useCallback(() => {
    const frames = collectExportFrames();
    if (frames.length === 0) {
      setIoError('No profiler frames available to export.');
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadJsonFile(`violet-profiler-${stamp}.trace.json`, exportChromeTraceJson(frames));
    setIoError(null);
    setIoNotice(`Exported ${frames.length} frame(s) to Chrome Trace JSON (Perfetto / chrome://tracing).`);
  }, [collectExportFrames]);

  const handleExportVioletJson = useCallback(() => {
    const frames = collectExportFrames();
    if (frames.length === 0) {
      setIoError('No profiler frames available to export.');
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadJsonFile(`violet-profiler-${stamp}.vprof.json`, exportVioletProfilerJson(frames));
    setIoError(null);
    setIoNotice(`Exported ${frames.length} frame(s) to Violet Profiler JSON.`);
  }, [collectExportFrames]);

  const handleImportFile = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = parseProfilerImport(text);
      if (!result.ok) {
        setIoError(`Import failed (${file.name}): ${result.error}`);
        setIoNotice(null);
        return;
      }
      const firstFrame = result.frames[0] ?? null;
      setOfflineSession({
        fileName: file.name,
        format: result.format,
        frames: result.frames,
        warnings: result.warnings,
      });
      setSelectedFrame(firstFrame ? cloneProfilerFrame(firstFrame) : null);
      flamegraphRef.current?.resetZoom();
      setIoError(null);
      setIoNotice(
        `Loaded ${result.frames.length} frame(s) from ${file.name} (${result.format === 'chrome-trace' ? 'Chrome Trace' : 'Violet JSON'}).`,
      );
    };
    reader.onerror = () => {
      setIoError(`Could not read file "${file.name}".`);
    };
    reader.readAsText(file);
  }, []);

  const handleBackToLive = useCallback(() => {
    setOfflineSession(null);
    setSelectedFrame(null);
    setIoError(null);
    setIoNotice(null);
    flamegraphRef.current?.resetZoom();
  }, []);

  const handleResetZoom = useCallback(() => {
    flamegraphRef.current?.resetZoom();
  }, []);

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21] overflow-hidden">
      {/* Hidden File Input for Chrome Trace & Violet Profiler JSON import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* Primary Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d] shrink-0">
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="flex items-center gap-1 text-zinc-200 font-semibold font-sans">
            <Activity className="w-3.5 h-3.5 text-violet-400" />
            GPU Profiler
          </span>
          {activeInspectedFrame ? (
            <>
              <span className="px-1 py-0.5 rounded text-[10px] bg-amber-500/15 border border-amber-500/35 text-amber-300">
                {offlineSession ? 'OFFLINE' : 'FROZEN'}
              </span>
              <span className="text-zinc-300">#{activeInspectedFrame.frameIndex}</span>
              <span className="text-emerald-400">{activeInspectedFrame.fps.toFixed(1)} FPS</span>
              <span className="text-violet-300">{activeInspectedFrame.frameTimeMs.toFixed(2)} ms</span>
            </>
          ) : (
            <ProfilerLiveHeaderStats />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {!offlineSession && selectedFrame && (
            <button
              type="button"
              onClick={() => setSelectedFrame(null)}
              title="Resume following newest live frame"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] text-emerald-300 cursor-pointer"
            >
              <Radio className="w-3 h-3" />
              Follow Live
            </button>
          )}

          {!offlineSession && (
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
            >
              {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
          )}

          <select
            value={budgetMode}
            onChange={(e) => setBudgetMode(e.target.value as BudgetDisplayMode)}
            aria-label="Frame budget target"
            title="Frame-time budget reference lines"
            className="h-6 px-1.5 rounded bg-[#121216] border border-zinc-700 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
          >
            <option value="both">Budget: 8.3 &amp; 16.7ms</option>
            <option value="60">Budget: 16.67ms (60 FPS)</option>
            <option value="120">Budget: 8.33ms (120 FPS)</option>
          </select>

          <div className="h-4 w-px bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={handlePinFrameA}
            title="Pin current/inspected frame as Baseline A"
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border cursor-pointer ${
              pinnedA
                ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                : 'bg-zinc-800/80 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <Pin className="w-3 h-3 text-cyan-400" />
            Pin A
          </button>

          <button
            type="button"
            onClick={handlePinFrameB}
            title="Pin current/inspected frame as Target B"
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border cursor-pointer ${
              pinnedB
                ? 'bg-fuchsia-500/20 border-fuchsia-500/45 text-fuchsia-200'
                : 'bg-zinc-800/80 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <Pin className="w-3 h-3 text-fuchsia-400" />
            Pin B
          </button>

          <button
            type="button"
            onClick={handleCaptureWorstSpike}
            title="Auto-select highest frameTimeMs in buffer and pin as Frame B"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] text-rose-200 cursor-pointer"
          >
            <Flame className="w-3 h-3" />
            Worst Spike
          </button>

          <div className="h-4 w-px bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import Chrome Trace (.json) or Violet Profiler JSON"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Import
          </button>

          <button
            type="button"
            onClick={handleExportChromeTrace}
            title="Export Chrome Trace JSON (chrome://tracing & Perfetto)"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <Download className="w-3 h-3 text-violet-400" />
            Trace
          </button>

          <button
            type="button"
            onClick={handleExportVioletJson}
            title="Export Violet Profiler JSON"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <FileJson className="w-3 h-3 text-emerald-400" />
            JSON
          </button>
        </div>
      </div>

      {/* Offline Inspection Banner */}
      {offlineSession && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-amber-500/10 border-b border-amber-500/30 text-[11px] text-amber-200 shrink-0">
          <span className="truncate font-mono">
            Offline Trace: <strong>{offlineSession.fileName}</strong> ({offlineSession.frames.length}{' '}
            frame{offlineSession.frames.length === 1 ? '' : 's'},{' '}
            {offlineSession.format === 'chrome-trace' ? 'Chrome Trace' : 'Violet JSON'})
          </span>
          <button
            type="button"
            onClick={handleBackToLive}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] text-amber-100 shrink-0 cursor-pointer"
          >
            <Radio className="w-3 h-3" />
            Back to Live Stream
          </button>
        </div>
      )}

      {/* Error / Notice Banners */}
      {ioError && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-rose-500/15 border-b border-rose-500/40 text-[11px] text-rose-200 shrink-0">
          <span className="truncate">{ioError}</span>
          <button
            type="button"
            onClick={() => setIoError(null)}
            aria-label="Dismiss error"
            className="text-rose-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!ioError && ioNotice && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-violet-500/10 border-b border-violet-500/30 text-[11px] text-violet-200 shrink-0">
          <span className="truncate">{ioNotice}</span>
          <button
            type="button"
            onClick={() => setIoNotice(null)}
            aria-label="Dismiss notice"
            className="text-violet-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Frame-Time History Timeline Canvas */}
      <div className="px-2.5 py-1.5 border-b border-zinc-800 shrink-0">
        <FrameTimelineCanvas
          offlineFrames={offlineSession ? offlineSession.frames : null}
          budgetMode={budgetMode}
          selectedFrameIndex={activeInspectedFrame ? activeInspectedFrame.frameIndex : null}
          pinnedAFrameIndex={pinnedA ? pinnedA.frameIndex : null}
          pinnedBFrameIndex={pinnedB ? pinnedB.frameIndex : null}
          onSelectFrame={handleSelectTimelineFrame}
        />
      </div>

      {/* View Switcher Tabs + Reset Zoom */}
      <div className="flex items-center justify-between px-2.5 h-7 border-b border-zinc-800 bg-[#17171d] shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setViewTab('flamegraph')}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
              viewTab === 'flamegraph'
                ? 'bg-violet-500/20 text-violet-200 border border-violet-500/40'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
            }`}
          >
            <Activity className="w-3 h-3" />
            Live Flamegraph
          </button>

          <button
            type="button"
            onClick={() => setViewTab('compare')}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
              viewTab === 'compare'
                ? 'bg-violet-500/20 text-violet-200 border border-violet-500/40'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
            }`}
          >
            <GitCompare className="w-3 h-3" />
            Compare A vs B
            {(pinnedA || pinnedB) && (
              <span className="ml-1 font-mono text-[10px] text-zinc-400">
                ({pinnedA ? `#${pinnedA.frameIndex}` : '—'} vs {pinnedB ? `#${pinnedB.frameIndex}` : '—'})
              </span>
            )}
          </button>
        </div>

        {viewTab === 'flamegraph' && (
          <button
            type="button"
            onClick={handleResetZoom}
            disabled={!isFlamegraphZoomed}
            title="Reset horizontal flamegraph zoom"
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] ${
              isFlamegraphZoomed
                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer'
                : 'bg-zinc-900 text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            Reset Zoom
          </button>
        )}
      </div>

      {/* Main Content View */}
      {viewTab === 'flamegraph' ? (
        <FlamegraphCanvas
          ref={flamegraphRef}
          inspectedFrame={activeInspectedFrame}
          isOffline={offlineSession !== null}
          onZoomStateChange={setIsFlamegraphZoomed}
        />
      ) : (
        <FrameCompareView
          frameA={pinnedA}
          frameB={pinnedB}
          onPinCurrentAsA={handlePinFrameA}
          onPinCurrentAsB={handlePinFrameB}
          onCaptureWorstSpike={handleCaptureWorstSpike}
          onSwapPins={handleSwapPins}
          onClearA={() => setPinnedA(null)}
          onClearB={() => setPinnedB(null)}
        />
      )}
    </div>
  );
};
