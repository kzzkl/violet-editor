import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATERIAL_SPLIT,
  MATERIAL_SPLIT_STORAGE_KEY,
  SPLIT_LIMITS,
  clampMaterialSplit,
  loadMaterialSplit,
  saveMaterialSplit,
  toggleRightTab,
  type SplitStorage,
} from '@/panels/material/splitLayout';

function createMemoryStorage(): SplitStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('material splitLayout clamping, tab toggling, and persistence', () => {
  it('clamps pane widths and heights within min/max and dynamic container bounds', () => {
    const clamped = clampMaterialSplit(
      {
        rightPaneWidth: 1200,
        previewHeight: 900,
        footerHeight: 10,
        activeTab: 'split',
      },
      {
        workspaceWidth: 1000,
        rightPaneHeight: 600,
      },
    );

    // Remaining workspace width after min canvas (240), right rail (36), handle (6) = 718
    expect(clamped.rightPaneWidth).toBe(718);
    expect(clamped.previewHeight).toBeLessThanOrEqual(
      600 - SPLIT_LIMITS.codeMinHeight - SPLIT_LIMITS.footerMinHeight,
    );
    expect(clamped.footerHeight).toBe(SPLIT_LIMITS.footerMinHeight);
    expect(clamped.activeTab).toBe('split');
  });

  it('toggles right tabs to expand, switch, or collapse (null)', () => {
    expect(toggleRightTab(null, 'preview')).toBe('preview');
    expect(toggleRightTab('preview', 'code')).toBe('code');
    expect(toggleRightTab('code', 'code')).toBeNull();
    expect(toggleRightTab('split', 'split')).toBeNull();
  });

  it('persists layout and collapsed state to storage and handles malformed/throwing storage', () => {
    const storage = createMemoryStorage();
    const custom = {
      rightPaneWidth: 520,
      previewHeight: 260,
      footerHeight: 180,
      activeTab: null,
    };
    saveMaterialSplit(custom, storage);
    expect(loadMaterialSplit(storage)).toEqual(custom);

    saveMaterialSplit({ ...custom, activeTab: 'preview' }, storage);
    expect(loadMaterialSplit(storage).activeTab).toBe('preview');

    storage.map.set(MATERIAL_SPLIT_STORAGE_KEY, '{invalid json');
    expect(loadMaterialSplit(storage)).toEqual(DEFAULT_MATERIAL_SPLIT);

    const throwingStorage: SplitStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => saveMaterialSplit(custom, throwingStorage)).not.toThrow();
    expect(loadMaterialSplit(throwingStorage)).toEqual(DEFAULT_MATERIAL_SPLIT);
  });
});
