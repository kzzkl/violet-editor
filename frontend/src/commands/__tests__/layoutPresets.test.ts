import type { DockviewApi, IDockviewPanel } from 'dockview';
import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_PRESET_STORAGE_KEY,
  LAYOUT_STORAGE_KEY,
  WORKSPACE_LAYOUT_PRESETS,
  WORKSPACE_PANELS,
  WORKSPACE_PANEL_MAP,
  applyWorkspaceLayoutPreset,
  clearDockviewLayout,
  getOpenWorkspacePanelIds,
  getWorkspaceLayoutPreset,
  isLayoutPresetId,
  loadActiveLayoutPreset,
  loadDockviewLayout,
  openOrFocusWorkspacePanel,
  saveActiveLayoutPreset,
  saveDockviewLayout,
  type WorkspacePanelId,
} from '@/commands/layoutPresets';

interface MockPanelRecord {
  id: string;
  component: string;
  title: string;
  position?: { referencePanel?: MockPanelRecord; direction?: string };
  api: {
    setActive: ReturnType<typeof vi.fn>;
  };
}

function createMockDockviewApi() {
  const panels = new Map<string, MockPanelRecord>();
  let activePanelId: string | null = null;

  const clear = vi.fn(() => {
    panels.clear();
    activePanelId = null;
  });

  const getPanel = vi.fn((id: string) => panels.get(id));

  const addPanel = vi.fn(
    (options: {
      id: string;
      component: string;
      title?: string;
      position?: { referencePanel?: MockPanelRecord; direction?: string };
    }) => {
      const record: MockPanelRecord = {
        id: options.id,
        component: options.component,
        title: options.title ?? options.id,
        position: options.position,
        api: {
          setActive: vi.fn(() => {
            activePanelId = options.id;
          }),
        },
      };
      panels.set(options.id, record);
      return record as unknown as IDockviewPanel;
    },
  );

  const mockApi = {
    clear,
    getPanel,
    addPanel,
    get panels() {
      return Array.from(panels.values());
    },
  } as unknown as DockviewApi;

  return {
    api: mockApi,
    clear,
    getPanel,
    addPanel,
    getActivePanelId: () => activePanelId,
    removePanel: (id: string) => panels.delete(id),
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (idx) => Array.from(store.keys())[idx] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe('layoutPresets metadata & Dockview orchestration', () => {
  it('defines valid unique workspace panel descriptors including History', () => {
    const ids = WORKSPACE_PANELS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);

    const expectedPanels: WorkspacePanelId[] = [
      'viewport-main',
      'material-editor',
      'rdg-graph',
      'struct-layout',
      'hierarchy',
      'inspector',
      'renderer',
      'console',
      'profiler',
      'history',
    ];
    for (const id of expectedPanels) {
      expect(WORKSPACE_PANEL_MAP[id]).toBeDefined();
      for (const anchorId of WORKSPACE_PANEL_MAP[id].preferredAnchorPanelIds) {
        expect(WORKSPACE_PANEL_MAP[anchorId]).toBeDefined();
      }
    }
  });

  it('validates all 3 named layout presets and creates their declared panels cleanly', () => {
    expect(WORKSPACE_LAYOUT_PRESETS.map((p) => p.id)).toEqual(['default', 'material', 'debug']);
    expect(isLayoutPresetId('default')).toBe(true);
    expect(isLayoutPresetId('material')).toBe(true);
    expect(isLayoutPresetId('debug')).toBe(true);
    expect(isLayoutPresetId('unknown')).toBe(false);

    for (const preset of WORKSPACE_LAYOUT_PRESETS) {
      expect(preset.panelIds.includes(preset.activePanelId)).toBe(true);
      expect(getWorkspaceLayoutPreset(preset.id)).toBe(preset);

      const mock = createMockDockviewApi();
      applyWorkspaceLayoutPreset(mock.api, preset.id);

      expect(mock.clear).toHaveBeenCalledTimes(1);
      const openIds = getOpenWorkspacePanelIds(mock.api);
      expect(openIds.size).toBe(preset.panelIds.length);
      for (const panelId of preset.panelIds) {
        expect(openIds.has(panelId)).toBe(true);
      }
      expect(mock.getActivePanelId()).toBe(preset.activePanelId);
    }
  });

  it('focuses existing panels and reopens closed panels cleanly', () => {
    const mock = createMockDockviewApi();
    applyWorkspaceLayoutPreset(mock.api, 'default');

    // Focusing an open panel should not call addPanel again
    const countBefore = mock.addPanel.mock.calls.length;
    expect(openOrFocusWorkspacePanel(mock.api, 'console')).toBe(true);
    expect(mock.addPanel.mock.calls.length).toBe(countBefore);
    expect(mock.getActivePanelId()).toBe('console');

    // Closing and reopening a panel recreates it anchored to a preferred open panel
    mock.removePanel('history');
    expect(getOpenWorkspacePanelIds(mock.api).has('history')).toBe(false);
    expect(openOrFocusWorkspacePanel(mock.api, 'history')).toBe(true);
    expect(getOpenWorkspacePanelIds(mock.api).has('history')).toBe(true);
    expect(mock.getActivePanelId()).toBe('history');

    // Reopening into an empty workspace succeeds without throwing
    mock.api.clear();
    expect(openOrFocusWorkspacePanel(mock.api, 'profiler')).toBe(true);
    expect(getOpenWorkspacePanelIds(mock.api).has('profiler')).toBe(true);
  });

  it('persists active preset and layout JSON safely with graceful corruption fallback', () => {
    const storage = createMemoryStorage();
    expect(loadActiveLayoutPreset(storage)).toBe('default');

    expect(saveActiveLayoutPreset('material', storage)).toBe(true);
    expect(storage.getItem(ACTIVE_PRESET_STORAGE_KEY)).toBe('material');
    expect(loadActiveLayoutPreset(storage)).toBe('material');

    storage.setItem(ACTIVE_PRESET_STORAGE_KEY, 'not-a-preset');
    expect(loadActiveLayoutPreset(storage)).toBe('default');

    const sampleLayout = { grid: { orientation: 'HORIZONTAL', width: 1280, height: 720 } };
    expect(saveDockviewLayout(sampleLayout, storage)).toBe(true);
    expect(loadDockviewLayout(storage)).toEqual(sampleLayout);

    // Corrupted JSON is discarded gracefully
    storage.setItem(LAYOUT_STORAGE_KEY, '{broken json');
    expect(loadDockviewLayout(storage)).toBeNull();
    expect(storage.getItem(LAYOUT_STORAGE_KEY)).toBeNull();

    saveDockviewLayout(sampleLayout, storage);
    clearDockviewLayout(storage);
    expect(storage.getItem(LAYOUT_STORAGE_KEY)).toBeNull();
  });
});
