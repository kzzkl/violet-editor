import { afterEach, describe, expect, it } from 'vitest';
import { UndoHistoryStack, useHistoryStore } from '@/commands/historyStore';

describe('UndoHistoryStack', () => {
  it('executes commands, supports undo/redo, and truncates redo branch on new action', async () => {
    const stack = new UndoHistoryStack(10);
    let value = 0;

    expect(stack.getSnapshot()).toMatchObject({
      entries: [],
      currentIndex: -1,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
    });

    await stack.executeCommand({
      label: 'Set value to 10',
      category: 'Entity',
      execute: () => {
        value = 10;
      },
      undo: () => {
        value = 0;
      },
    });
    await stack.executeCommand({
      label: 'Set value to 25',
      category: 'Entity',
      execute: () => {
        value = 25;
      },
      undo: () => {
        value = 10;
      },
    });

    expect(value).toBe(25);
    expect(stack.getSnapshot()).toMatchObject({
      currentIndex: 1,
      canUndo: true,
      canRedo: false,
      undoLabel: 'Set value to 25',
      redoLabel: null,
    });

    // Undo once
    await stack.undo();
    expect(value).toBe(10);
    expect(stack.getSnapshot()).toMatchObject({
      currentIndex: 0,
      canUndo: true,
      canRedo: true,
      undoLabel: 'Set value to 10',
      redoLabel: 'Set value to 25',
    });

    // Redo restores 25
    await stack.redo();
    expect(value).toBe(25);
    expect(stack.getSnapshot().currentIndex).toBe(1);

    // Undo once, then execute a diverging command -> truncates old redo branch
    await stack.undo();
    expect(value).toBe(10);

    await stack.executeCommand({
      label: 'Set value to 99',
      category: 'Entity',
      execute: () => {
        value = 99;
      },
      undo: () => {
        value = 10;
      },
    });

    const snap = stack.getSnapshot();
    expect(value).toBe(99);
    expect(snap.entries.map((e) => e.label)).toEqual(['Set value to 10', 'Set value to 99']);
    expect(snap.currentIndex).toBe(1);
    expect(snap.canRedo).toBe(false);
  });

  it('supports jumpTo(index) across multiple backward and forward steps including -1 baseline', async () => {
    const stack = new UndoHistoryStack(20);
    const trace: string[] = [];
    let state = 'initial';

    const pushStep = (from: string, to: string) =>
      stack.executeCommand({
        label: `Transition to ${to}`,
        category: 'Viewport',
        execute: () => {
          state = to;
          trace.push(`do:${to}`);
        },
        undo: () => {
          state = from;
          trace.push(`undo:${to}`);
        },
      });

    await pushStep('initial', 'albedo');
    await pushStep('albedo', 'normal');
    await pushStep('normal', 'wireframe');
    trace.length = 0;

    // Jump back from index 2 -> 0 (2 undo steps)
    const stepsBack = await stack.jumpTo(0);
    expect(stepsBack).toBe(2);
    expect(state).toBe('albedo');
    expect(trace).toEqual(['undo:wireframe', 'undo:normal']);

    // Jump back to initial baseline (-1)
    trace.length = 0;
    const toBaseline = await stack.jumpTo(-1);
    expect(toBaseline).toBe(1);
    expect(state).toBe('initial');
    expect(stack.getSnapshot().currentIndex).toBe(-1);
    expect(trace).toEqual(['undo:albedo']);

    // Jump forward past end clamps safely to last entry (index 2)
    trace.length = 0;
    const stepsForward = await stack.jumpTo(999);
    expect(stepsForward).toBe(3);
    expect(state).toBe('wireframe');
    expect(stack.getSnapshot().currentIndex).toBe(2);
    expect(trace).toEqual(['do:albedo', 'do:normal', 'do:wireframe']);

    // Jumping to current index is a no-op
    expect(await stack.jumpTo(2)).toBe(0);
  });

  it('enforces maxDepth eviction and prevents recursive recording during undo/redo', async () => {
    const stack = new UndoHistoryStack(3);
    let counter = 0;

    const recordIncrement = (label: string) => {
      const prev = counter;
      const next = counter + 1;
      counter = next;
      stack.recordCommand({
        label,
        execute: () => {
          counter = next;
          // Simulate a store setter attempting to re-record while redo is running.
          stack.recordCommand({
            label: 'Duplicate nested entry',
            execute: () => {},
            undo: () => {},
          });
        },
        undo: () => {
          counter = prev;
          stack.recordCommand({
            label: 'Duplicate nested entry',
            execute: () => {},
            undo: () => {},
          });
        },
      });
    };

    recordIncrement('Step 1');
    recordIncrement('Step 2');
    recordIncrement('Step 3');
    recordIncrement('Step 4');
    recordIncrement('Step 5');

    const snap = stack.getSnapshot();
    expect(snap.maxDepth).toBe(3);
    expect(snap.entries.map((e) => e.label)).toEqual(['Step 3', 'Step 4', 'Step 5']);
    expect(snap.currentIndex).toBe(2);

    await stack.undo();
    expect(counter).toBe(4);
    expect(stack.getSnapshot().entries.map((e) => e.label)).toEqual(['Step 3', 'Step 4', 'Step 5']);

    await stack.redo();
    expect(counter).toBe(5);
    expect(stack.getSnapshot().entries.map((e) => e.label)).toEqual(['Step 3', 'Step 4', 'Step 5']);
  });

  it('does not push an entry if execute() throws', async () => {
    const stack = new UndoHistoryStack(5);
    await expect(
      stack.executeCommand({
        label: 'Failing action',
        execute: () => {
          throw new Error('boom');
        },
        undo: () => {},
      }),
    ).rejects.toThrow('boom');

    expect(stack.getSnapshot().entries).toHaveLength(0);
    expect(stack.getSnapshot().currentIndex).toBe(-1);
  });
});

describe('useHistoryStore', () => {
  afterEach(() => {
    useHistoryStore.getState().clear();
  });

  it('synchronizes Zustand reactive snapshot across execute, undo, redo, jumpTo, and clear', async () => {
    let debugMode = 'final';

    await useHistoryStore.getState().executeCommand({
      label: 'Viewport Debug: Wireframe',
      category: 'Viewport',
      detail: 'Lit (Final) -> Wireframe',
      execute: () => {
        debugMode = 'wireframe';
      },
      undo: () => {
        debugMode = 'final';
      },
    });

    expect(debugMode).toBe('wireframe');
    expect(useHistoryStore.getState().canUndo).toBe(true);
    expect(useHistoryStore.getState().undoLabel).toBe('Viewport Debug: Wireframe');

    const undone = await useHistoryStore.getState().undo();
    expect(undone).toBe(true);
    expect(debugMode).toBe('final');
    expect(useHistoryStore.getState().canUndo).toBe(false);
    expect(useHistoryStore.getState().canRedo).toBe(true);
    expect(useHistoryStore.getState().redoLabel).toBe('Viewport Debug: Wireframe');

    const redone = await useHistoryStore.getState().redo();
    expect(redone).toBe(true);
    expect(debugMode).toBe('wireframe');
    expect(useHistoryStore.getState().currentIndex).toBe(0);

    await useHistoryStore.getState().jumpTo(-1);
    expect(debugMode).toBe('final');

    useHistoryStore.getState().clear();
    expect(useHistoryStore.getState().entries).toHaveLength(0);
    expect(useHistoryStore.getState().currentIndex).toBe(-1);
  });
});
