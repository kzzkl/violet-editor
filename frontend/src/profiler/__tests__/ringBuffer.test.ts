import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILER_CAPACITY,
  ProfilerRingBuffer,
} from '@/profiler/ringBuffer';
import { ProfilerStreamController } from '@/profiler/profilerStream';
import type { ProfilerFrame } from '@/protocol/types';

function makeFrame(frameIndex: number, frameTimeMs: number): ProfilerFrame {
  return {
    frameIndex,
    frameTimeMs,
    fps: frameTimeMs > 0 ? Number((1000 / frameTimeMs).toFixed(1)) : 0,
    root: {
      name: 'GPU Frame',
      timeMs: frameTimeMs,
      children: [
        { name: 'Pass A', timeMs: Number((frameTimeMs * 0.6).toFixed(2)), children: [] },
        { name: 'Pass B', timeMs: Number((frameTimeMs * 0.4).toFixed(2)), children: [] },
      ],
    },
  };
}

describe('ProfilerRingBuffer', () => {
  it('validates positive integer capacities', () => {
    expect(() => new ProfilerRingBuffer(0)).toThrow(RangeError);
    expect(() => new ProfilerRingBuffer(-4)).toThrow(RangeError);
    expect(() => new ProfilerRingBuffer(2.5)).toThrow(RangeError);
    expect(new ProfilerRingBuffer().capacity).toBe(DEFAULT_PROFILER_CAPACITY);
  });

  it('wraps around capacity while preserving chronological order', () => {
    const rb = new ProfilerRingBuffer(4);
    expect(rb.isEmpty()).toBe(true);
    expect(rb.latest()).toBeUndefined();
    expect(rb.oldest()).toBeUndefined();

    for (let i = 1; i <= 10; i += 1) {
      rb.push(makeFrame(i, i * 1.5));
    }

    expect(rb.size).toBe(4);
    expect(rb.isEmpty()).toBe(false);
    expect(rb.oldest()?.frameIndex).toBe(7);
    expect(rb.latest()?.frameIndex).toBe(10);
    expect(rb.at(-1)).toBeUndefined();
    expect(rb.at(4)).toBeUndefined();
    expect(rb.toArray().map((f) => f.frameIndex)).toEqual([7, 8, 9, 10]);

    const visited: Array<{ idx: number; frameIndex: number }> = [];
    rb.forEach((frame, idx) => {
      visited.push({ idx, frameIndex: frame.frameIndex });
    });
    expect(visited).toEqual([
      { idx: 0, frameIndex: 7 },
      { idx: 1, frameIndex: 8 },
      { idx: 2, frameIndex: 9 },
      { idx: 3, frameIndex: 10 },
    ]);
  });

  it('finds frames by frameIndex and drops evicted entries', () => {
    const rb = new ProfilerRingBuffer(3);
    rb.push(makeFrame(10, 5));
    rb.push(makeFrame(11, 6));
    rb.push(makeFrame(12, 7));
    rb.push(makeFrame(13, 8));

    expect(rb.findByFrameIndex(10)).toBeUndefined();
    expect(rb.findByFrameIndex(11)?.frameTimeMs).toBe(6);
    expect(rb.findByFrameIndex(13)?.frameTimeMs).toBe(8);
  });

  it('locates the worst spike and updates after eviction', () => {
    const rb = new ProfilerRingBuffer(4);
    expect(rb.findWorstSpike()).toBeNull();

    rb.push(makeFrame(1, 6.2));
    rb.push(makeFrame(2, 19.4)); // worst spike
    rb.push(makeFrame(3, 8.1));
    rb.push(makeFrame(4, 7.0));

    const spike1 = rb.findWorstSpike();
    expect(spike1?.frame.frameIndex).toBe(2);
    expect(spike1?.index).toBe(1);

    // Push two more frames so frame #2 is evicted; frame #6 ties with #5 at 12.5ms (prefers latest).
    rb.push(makeFrame(5, 12.5));
    rb.push(makeFrame(6, 12.5));

    const spike2 = rb.findWorstSpike();
    expect(spike2?.frame.frameIndex).toBe(6);
    expect(spike2?.index).toBe(3);
  });

  it('clears all buffered entries cleanly', () => {
    const rb = new ProfilerRingBuffer(5);
    rb.push(makeFrame(1, 4.0));
    rb.push(makeFrame(2, 5.0));
    rb.clear();

    expect(rb.size).toBe(0);
    expect(rb.isEmpty()).toBe(true);
    expect(rb.toArray()).toEqual([]);

    rb.push(makeFrame(99, 9.9));
    expect(rb.size).toBe(1);
    expect(rb.latest()?.frameIndex).toBe(99);
  });
});

describe('ProfilerStreamController', () => {
  it('gates incoming frames when paused and tracks revision versions', () => {
    const stream = new ProfilerStreamController(5);
    const v0 = stream.getVersion();
    expect(stream.getHudStats()).toBeNull();

    expect(stream.pushFrame(makeFrame(1, 6.5))).toBe(true);
    expect(stream.size).toBe(1);
    expect(stream.getVersion()).toBe(v0 + 1);
    expect(stream.getHudStats()).toEqual({
      frameIndex: 1,
      frameTimeMs: 6.5,
      fps: 153.8,
    });

    stream.setPaused(true);
    expect(stream.isPaused()).toBe(true);
    const pausedVersion = stream.getVersion();

    expect(stream.pushFrame(makeFrame(2, 22.0))).toBe(false);
    expect(stream.size).toBe(1);
    expect(stream.getLatestFrame()?.frameIndex).toBe(1);
    expect(stream.getVersion()).toBe(pausedVersion);

    stream.setPaused(false);
    expect(stream.pushFrame(makeFrame(3, 14.2))).toBe(true);
    expect(stream.size).toBe(2);
    expect(stream.findWorstSpike()?.frame.frameIndex).toBe(3);

    stream.reset();
    expect(stream.size).toBe(0);
    expect(stream.isPaused()).toBe(false);
    expect(stream.getHudStats()).toBeNull();
  });
});
