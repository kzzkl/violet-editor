import { describe, expect, it, vi } from 'vitest';
import {
  createBuiltinCommands,
  VIEWPORT_DEBUG_MODE_OPTIONS,
  type BuiltinCommandContext,
} from '@/commands/builtinCommands';
import { CommandRegistry, fuzzyMatch, type EditorCommand } from '@/commands/commandRegistry';
import { WORKSPACE_LAYOUT_PRESETS, WORKSPACE_PANELS } from '@/commands/layoutPresets';

describe('fuzzyMatch', () => {
  it('ranks exact > prefix > word-boundary > scattered subsequence matches', () => {
    const exact = fuzzyMatch('Wireframe', 'Wireframe');
    const prefix = fuzzyMatch('Wire', 'Wireframe Mode');
    const boundary = fuzzyMatch('rdg', 'Open / Focus RDG Graph');
    const scattered = fuzzyMatch('rdg', 'Renderer Debug Toggle');

    expect(exact).not.toBeNull();
    expect(prefix).not.toBeNull();
    expect(boundary).not.toBeNull();
    expect(scattered).not.toBeNull();

    expect(exact!.score).toBeGreaterThan(prefix!.score);
    expect(prefix!.score).toBeGreaterThan(scattered!.score);
    expect(boundary!.score).toBeGreaterThan(scattered!.score);
  });

  it('produces accurate merged highlight ranges and returns null on non-match', () => {
    const text = 'Switch Layout: Material Authoring';
    const hit = fuzzyMatch('mat', text);
    expect(hit).not.toBeNull();
    expect(hit!.ranges).toEqual([{ start: 15, end: 18 }]);
    expect(text.slice(hit!.ranges[0].start, hit!.ranges[0].end).toLowerCase()).toBe('mat');

    const acronym = fuzzyMatch('slma', text);
    expect(acronym).not.toBeNull();
    const matchedChars = acronym!.ranges
      .map((r) => text.slice(r.start, r.end))
      .join('')
      .toLowerCase();
    expect(matchedChars).toBe('slma');

    expect(fuzzyMatch('zzz', text)).toBeNull();
  });
});

describe('CommandRegistry', () => {
  function sampleCommands(): EditorCommand[] {
    return [
      {
        id: 'panel.rdg',
        title: 'Open / Focus RDG Graph',
        category: 'View',
        keywords: ['render graph', 'passes'],
        run: vi.fn(),
      },
      {
        id: 'viewport.wireframe',
        title: 'Viewport Debug Mode: Wireframe',
        category: 'Viewport',
        keywords: ['mesh', 'edges'],
        run: vi.fn(),
      },
      {
        id: 'edit.undo',
        title: 'Undo',
        category: 'Edit',
        shortcut: 'Ctrl+Z',
        run: vi.fn(),
      },
      {
        id: 'edit.redo',
        title: 'Redo',
        category: 'Edit',
        shortcut: 'Ctrl+Shift+Z',
        alternateShortcuts: ['Ctrl+Y'],
        run: vi.fn(),
      },
    ];
  }

  it('registers, searches, executes commands, and prioritizes recent executions', async () => {
    const registry = new CommandRegistry();
    const listener = vi.fn();
    const unsubscribe = registry.subscribe(listener);

    const dispose = registry.registerMany(sampleCommands());
    expect(registry.getAll()).toHaveLength(4);
    expect(listener).toHaveBeenCalledTimes(1);

    // Search by title, category+title, and keyword
    expect(registry.search('wireframe')[0]?.command.id).toBe('viewport.wireframe');
    expect(registry.search('view rdg')[0]?.command.id).toBe('panel.rdg');
    expect(registry.search('passes')[0]?.command.id).toBe('panel.rdg');

    // Executing promotes the command to the top of empty-query MRU ordering
    const executed = await registry.execute('viewport.wireframe');
    expect(executed).toBe(true);
    expect(registry.get('viewport.wireframe')?.run).toHaveBeenCalledTimes(1);
    expect(registry.getRecentIds()).toEqual(['viewport.wireframe']);

    const emptyQueryHits = registry.search('');
    expect(emptyQueryHits[0]?.command.id).toBe('viewport.wireframe');
    expect(emptyQueryHits[0]?.recentRank).toBe(0);

    await registry.execute('edit.undo');
    expect(registry.getRecentIds()).toEqual(['edit.undo', 'viewport.wireframe']);
    expect(registry.search('')[0]?.command.id).toBe('edit.undo');

    registry.clearRecent();
    expect(registry.getRecentIds()).toEqual([]);

    dispose();
    expect(registry.getAll()).toHaveLength(0);
    unsubscribe();
  });

  it('respects dynamic when() predicates across search, execute, and shortcut matching', async () => {
    const registry = new CommandRegistry();
    let enabled = false;
    const runSpy = vi.fn();

    registry.register({
      id: 'renderer.pt',
      title: 'Use Path Tracing Renderer',
      category: 'Renderer',
      shortcut: 'Alt+P',
      when: () => enabled,
      run: runSpy,
    });

    expect(registry.search('path tracing')).toHaveLength(0);
    expect(await registry.execute('renderer.pt')).toBe(false);
    expect(
      registry.findByShortcut({
        key: 'p',
        ctrlKey: false,
        shiftKey: false,
        altKey: true,
        metaKey: false,
      }),
    ).toBeUndefined();

    enabled = true;
    expect(registry.search('path tracing')).toHaveLength(1);
    expect(
      registry.findByShortcut({
        key: 'p',
        ctrlKey: false,
        shiftKey: false,
        altKey: true,
        metaKey: false,
      })?.id,
    ).toBe('renderer.pt');
    expect(await registry.execute('renderer.pt')).toBe(true);
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it('matches primary and alternate shortcuts while ignoring editable targets', () => {
    const registry = new CommandRegistry();
    registry.registerMany(sampleCommands());

    const redoViaCtrlY = registry.findByShortcut({
      key: 'y',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    });
    expect(redoViaCtrlY?.id).toBe('edit.redo');

    const input = document.createElement('input');
    const undoInsideInput = registry.findByShortcut({
      key: 'z',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      target: input,
    });
    expect(undoInsideInput).toBeUndefined();
  });
});

describe('createBuiltinCommands', () => {
  it('registers commands for all panels, layout presets, debug modes, and core actions', async () => {
    const ctx: BuiltinCommandContext = {
      openPanel: vi.fn(),
      applyLayoutPreset: vi.fn(),
      resetLayout: vi.fn(),
      setViewportDebugMode: vi.fn(),
      toggleActiveRenderer: vi.fn(),
      setActiveRenderer: vi.fn(),
      isPathTracingAvailable: () => true,
      undo: vi.fn(),
      redo: vi.fn(),
      clearConsoleLogs: vi.fn(),
      refreshRdgGraph: vi.fn(),
      toggleProfilerPaused: vi.fn(),
    };

    const commands = createBuiltinCommands(ctx);
    const ids = commands.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);

    const registry = new CommandRegistry();
    registry.registerMany(commands);

    for (const panel of WORKSPACE_PANELS) {
      expect(registry.get(`panel.open.${panel.id}`)).toBeDefined();
    }
    for (const preset of WORKSPACE_LAYOUT_PRESETS) {
      expect(registry.get(`layout.preset.${preset.id}`)).toBeDefined();
    }
    for (const mode of VIEWPORT_DEBUG_MODE_OPTIONS) {
      expect(registry.get(`viewport.debug.${mode.value}`)).toBeDefined();
    }

    await registry.execute('panel.open.history');
    expect(ctx.openPanel).toHaveBeenCalledWith('history');

    await registry.execute('layout.preset.material');
    expect(ctx.applyLayoutPreset).toHaveBeenCalledWith('material');

    await registry.execute('viewport.debug.vsm_pages');
    expect(ctx.setViewportDebugMode).toHaveBeenCalledWith('vsm_pages');

    await registry.execute('renderer.toggle');
    expect(ctx.toggleActiveRenderer).toHaveBeenCalledTimes(1);

    await registry.execute('console.clear');
    expect(ctx.clearConsoleLogs).toHaveBeenCalledTimes(1);
  });
});
