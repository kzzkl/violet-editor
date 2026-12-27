import React, { useEffect, useRef } from 'react';
import { Pause, Play } from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';
import type { ProfilerNode } from '@/protocol/types';

interface ProfilerRowProps {
  node: ProfilerNode;
  depth: number;
  totalMs: number;
}

const ProfilerRow: React.FC<ProfilerRowProps> = ({ node, depth, totalMs }) => {
  const pct = totalMs > 0 ? Math.min(100, (node.timeMs / totalMs) * 100) : 0;

  return (
    <>
      <div className="grid grid-cols-[1fr_72px_96px] items-center h-6 px-2 border-b border-zinc-800/50 hover:bg-zinc-800/40 text-[11px]">
        <span className="truncate text-zinc-200" style={{ paddingLeft: `${depth * 14}px` }}>
          {node.name}
        </span>
        <span className="text-right font-mono text-zinc-300">{node.timeMs.toFixed(2)} ms</span>
        <div className="flex items-center gap-1.5 pl-2">
          <div className="flex-1 h-2 bg-zinc-800 rounded overflow-hidden">
            <div className="h-full bg-violet-500" style={{ width: `${pct}%` }} />
          </div>
          <span className="w-9 text-right font-mono text-[10px] text-zinc-400">
            {pct.toFixed(0)}%
          </span>
        </div>
      </div>
      {node.children.map((child) => (
        <ProfilerRow key={`${node.name}-${child.name}`} node={child} depth={depth + 1} totalMs={totalMs} />
      ))}
    </>
  );
};

export const ProfilerPanel: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frame = useEditorStore((s) => s.latestProfilerFrame);
  const history = useEditorStore((s) => s.frameTimeHistory);
  const paused = useEditorStore((s) => s.profilerPaused);
  const setPaused = useEditorStore((s) => s.setProfilerPaused);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#131318';
    ctx.fillRect(0, 0, w, h);

    const maxMs = Math.max(16.6, ...history, 1);

    // 16.67ms (60 FPS) reference line
    const y60 = h - (16.67 / maxMs) * (h - 12) - 4;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y60);
    ctx.lineTo(w, y60);
    ctx.stroke();
    ctx.setLineDash([]);

    if (history.length > 1) {
      const stepX = w / Math.max(history.length - 1, 1);
      ctx.beginPath();
      history.forEach((ms, i) => {
        const x = i * stepX;
        const y = h - (ms / maxMs) * (h - 12) - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }, [history]);

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-zinc-800 bg-[#17171d]">
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-zinc-200 font-semibold">GPU Frame</span>
          {frame && (
            <>
              <span className="text-emerald-400">{frame.fps.toFixed(1)} FPS</span>
              <span className="text-violet-300">{frame.frameTimeMs.toFixed(2)} ms</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
        >
          {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>

      <div className="px-2.5 py-2 border-b border-zinc-800">
        <canvas ref={canvasRef} width={520} height={74} className="w-full h-[74px] rounded border border-zinc-800" />
      </div>

      <div className="grid grid-cols-[1fr_72px_96px] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800 bg-[#18181e]">
        <span>Render Pass</span>
        <span className="text-right">GPU Time</span>
        <span className="text-right">Frame %</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {frame ? (
          <ProfilerRow node={frame.root} depth={0} totalMs={frame.root.timeMs} />
        ) : (
          <div className="p-4 text-center text-zinc-500">Waiting for profiler samples...</div>
        )}
      </div>
    </div>
  );
};
