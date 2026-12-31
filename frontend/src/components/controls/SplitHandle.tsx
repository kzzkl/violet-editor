import React, { useRef, useState } from 'react';

export interface SplitHandleProps {
  /**
   * `vertical` renders a vertical bar separating left/right panes (`col-resize`).
   * `horizontal` renders a horizontal bar separating top/bottom panes (`row-resize`).
   */
  orientation: 'vertical' | 'horizontal';
  label: string;
  onDragStart?: () => void;
  /** Cumulative pointer movement in CSS pixels since pointer down. */
  onDrag: (totalDeltaPx: number) => void;
  onDragEnd?: () => void;
  onReset?: () => void;
}

export const SplitHandle: React.FC<SplitHandleProps> = ({
  orientation,
  label,
  onDragStart,
  onDrag,
  onDragEnd,
  onReset,
}) => {
  const [dragging, setDragging] = useState(false);
  const anchorRef = useRef<number | null>(null);

  const isVertical = orientation === 'vertical';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    anchorRef.current = isVertical ? e.clientX : e.clientY;
    setDragging(true);
    onDragStart?.();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (anchorRef.current === null) return;
    e.stopPropagation();
    const current = isVertical ? e.clientX : e.clientY;
    onDrag(current - anchorRef.current);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (anchorRef.current === null) return;
    anchorRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onDragEnd?.();
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      title={`${label} (Drag to resize · Double-click to reset)`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onReset?.();
      }}
      className={`group relative shrink-0 select-none touch-none z-20 flex items-center justify-center transition-colors ${
        isVertical
          ? 'w-1.5 cursor-col-resize bg-[#18181f] hover:bg-violet-500/45'
          : 'h-1.5 cursor-row-resize bg-[#18181f] hover:bg-violet-500/45'
      } ${dragging ? '!bg-violet-500/75' : ''}`}
    >
      {/* Subtle hairline divider + grip pill */}
      <span
        className={`pointer-events-none transition-colors ${
          isVertical ? 'w-px h-full' : 'h-px w-full'
        } ${dragging ? 'bg-violet-300' : 'bg-zinc-800 group-hover:bg-violet-400'}`}
      />
      <span
        className={`pointer-events-none absolute rounded-full transition-opacity ${
          isVertical ? 'w-0.5 h-7' : 'h-0.5 w-7'
        } ${
          dragging
            ? 'bg-violet-200 opacity-100'
            : 'bg-zinc-500 opacity-0 group-hover:opacity-100'
        }`}
      />
    </div>
  );
};
