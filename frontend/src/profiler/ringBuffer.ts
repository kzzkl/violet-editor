import type { ProfilerFrame } from '@/protocol/types';

export const DEFAULT_PROFILER_CAPACITY = 240;

export interface WorstSpikeResult {
  frame: ProfilerFrame;
  /** Chronological index in the current ring buffer (0 = oldest, size - 1 = newest). */
  index: number;
}

/**
 * Fixed-capacity circular buffer storing GPU Profiler frames outside React/Zustand.
 *
 * // WHY: Hard Invariant #4 & P-005 — incoming 15-60Hz `profiler.frame` samples must never
 * // allocate new arrays or trigger Zustand/React re-renders. All pushes and iterations are
 * // O(1) / zero-allocation so Canvas 2D `requestAnimationFrame` loops stay smooth.
 */
export class ProfilerRingBuffer {
  private readonly slots: Array<ProfilerFrame | undefined>;
  private readonly _capacity: number;
  private writeIndex = 0;
  private count = 0;

  constructor(capacity: number = DEFAULT_PROFILER_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`ProfilerRingBuffer capacity must be a positive integer, got ${capacity}`);
    }
    this._capacity = capacity;
    this.slots = new Array<ProfilerFrame | undefined>(capacity);
  }

  get capacity(): number {
    return this._capacity;
  }

  get size(): number {
    return this.count;
  }

  isEmpty(): boolean {
    return this.count === 0;
  }

  push(frame: ProfilerFrame): void {
    this.slots[this.writeIndex] = frame;
    this.writeIndex = (this.writeIndex + 1) % this._capacity;
    if (this.count < this._capacity) {
      this.count += 1;
    }
  }

  /**
   * Returns the frame at chronological index `index` (0 = oldest, size - 1 = newest).
   */
  at(index: number): ProfilerFrame | undefined {
    if (index < 0 || index >= this.count) {
      return undefined;
    }
    const oldestSlot = this.count === this._capacity ? this.writeIndex : 0;
    const slotIndex = (oldestSlot + index) % this._capacity;
    return this.slots[slotIndex];
  }

  oldest(): ProfilerFrame | undefined {
    return this.at(0);
  }

  latest(): ProfilerFrame | undefined {
    if (this.count === 0) {
      return undefined;
    }
    return this.at(this.count - 1);
  }

  findByFrameIndex(frameIndex: number): ProfilerFrame | undefined {
    for (let i = this.count - 1; i >= 0; i -= 1) {
      const frame = this.at(i);
      if (frame && frame.frameIndex === frameIndex) {
        return frame;
      }
    }
    return undefined;
  }

  /**
   * Returns the frame with the highest `frameTimeMs` currently stored in the ring buffer.
   * Ties prefer the most recent spike frame.
   */
  findWorstSpike(): WorstSpikeResult | null {
    if (this.count === 0) {
      return null;
    }
    let bestFrame: ProfilerFrame | null = null;
    let bestIndex = -1;

    for (let i = 0; i < this.count; i += 1) {
      const frame = this.at(i);
      if (!frame) continue;
      if (bestFrame === null || frame.frameTimeMs >= bestFrame.frameTimeMs) {
        bestFrame = frame;
        bestIndex = i;
      }
    }

    return bestFrame !== null ? { frame: bestFrame, index: bestIndex } : null;
  }

  /**
   * Iterates frames from oldest to newest without allocating an intermediate array.
   */
  forEach(callback: (frame: ProfilerFrame, chronologicalIndex: number) => void): void {
    if (this.count === 0) {
      return;
    }
    const oldestSlot = this.count === this._capacity ? this.writeIndex : 0;
    for (let i = 0; i < this.count; i += 1) {
      const frame = this.slots[(oldestSlot + i) % this._capacity];
      if (frame !== undefined) {
        callback(frame, i);
      }
    }
  }

  /**
   * Materializes a chronological array snapshot `[oldest ... newest]`.
   */
  toArray(): ProfilerFrame[] {
    const out: ProfilerFrame[] = [];
    this.forEach((frame) => {
      out.push(frame);
    });
    return out;
  }

  clear(): void {
    this.slots.fill(undefined);
    this.writeIndex = 0;
    this.count = 0;
  }
}
