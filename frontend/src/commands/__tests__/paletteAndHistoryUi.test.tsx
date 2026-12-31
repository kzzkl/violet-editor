import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandRegistry } from '@/commands/commandRegistry';
import { useHistoryStore } from '@/commands/historyStore';
import { CommandPalette } from '@/layout/CommandPalette';
import { HistoryPanel } from '@/panels/HistoryPanel';

type ActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('CommandPalette & HistoryPanel UI interactions', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useHistoryStore.getState().clear();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    useHistoryStore.getState().clear();
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  it('navigates CommandPalette with keyboard arrows, executes on Enter, and closes on Escape / backdrop click', async () => {
    const registry = new CommandRegistry();
    const runFirst = vi.fn();
    const runSecond = vi.fn();
    const onClose = vi.fn();

    registry.registerMany([
      {
        id: 'panel.open.rdg-graph',
        title: 'Open / Focus RDG Graph',
        category: 'View',
        shortcut: 'Ctrl+Alt+R',
        run: runFirst,
      },
      {
        id: 'viewport.debug.wireframe',
        title: 'Viewport Debug Mode: Wireframe',
        category: 'Viewport',
        run: runSecond,
      },
    ]);

    act(() => {
      root?.render(<CommandPalette open={true} registry={registry} onClose={onClose} />);
    });

    const dialog = container?.querySelector('[role="dialog"]') as HTMLDivElement | null;
    const input = container?.querySelector('input') as HTMLInputElement | null;
    expect(dialog).not.toBeNull();
    expect(input).not.toBeNull();

    // Move selection from index 0 -> index 1 with ArrowDown, then execute with Enter.
    act(() => {
      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await act(async () => {
      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await Promise.resolve();
    });

    expect(runFirst).not.toHaveBeenCalled();
    expect(runSecond).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Escape closes cleanly.
    act(() => {
      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);

    // Backdrop mousedown closes cleanly.
    act(() => {
      dialog?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('renders HistoryPanel empty state, lists chronological actions, and supports click-to-jump and Clear', async () => {
    let debugMode = 'final';

    act(() => {
      root?.render(<HistoryPanel />);
    });

    expect(container?.textContent).toContain('No recorded actions yet');

    await act(async () => {
      await useHistoryStore.getState().executeCommand({
        label: 'Viewport Debug: Albedo',
        category: 'Viewport',
        execute: () => {
          debugMode = 'albedo';
        },
        undo: () => {
          debugMode = 'final';
        },
      });
      await useHistoryStore.getState().executeCommand({
        label: 'Viewport Debug: Wireframe',
        category: 'Viewport',
        execute: () => {
          debugMode = 'wireframe';
        },
        undo: () => {
          debugMode = 'albedo';
        },
      });
    });

    expect(debugMode).toBe('wireframe');
    expect(container?.textContent).toContain('Viewport Debug: Albedo');
    expect(container?.textContent).toContain('Viewport Debug: Wireframe');
    expect(container?.textContent).toContain('2/2');

    // Click "Initial State" row to jump directly back to index -1.
    const buttons = Array.from(container?.querySelectorAll('button') ?? []);
    const initialBtn = buttons.find((btn) => btn.textContent?.includes('Initial State'));
    expect(initialBtn).toBeDefined();

    await act(async () => {
      initialBtn?.click();
    });

    expect(debugMode).toBe('final');
    expect(useHistoryStore.getState().currentIndex).toBe(-1);
    expect(container?.textContent).toContain('0/2');

    // Click "Clear" button to empty history stack.
    const clearBtn = Array.from(container?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Clear'),
    );
    expect(clearBtn).toBeDefined();

    act(() => {
      clearBtn?.click();
    });

    expect(useHistoryStore.getState().entries).toHaveLength(0);
    expect(container?.textContent).toContain('No recorded actions yet');
  });
});
