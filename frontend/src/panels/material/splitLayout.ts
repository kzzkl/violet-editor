export type MaterialRightTab = 'preview' | 'code' | 'layout' | 'split';

export interface MaterialSplitLayout {
  rightPaneWidth: number;
  previewHeight: number;
  footerHeight: number;
  activeTab: MaterialRightTab | null;
}

export interface MaterialSplitBounds {
  workspaceWidth?: number;
  rightPaneHeight?: number;
}

export const MATERIAL_SPLIT_STORAGE_KEY = 'violet-editor.material.split.v2';

const VALID_TABS = new Set<MaterialRightTab>(['preview', 'code', 'layout', 'split']);

export const DEFAULT_MATERIAL_SPLIT: MaterialSplitLayout = {
  rightPaneWidth: 440,
  previewHeight: 210,
  footerHeight: 132,
  activeTab: 'split',
};

export const SPLIT_LIMITS = {
  canvasMinWidth: 240,
  railWidth: 36,
  rightMinWidth: 260,
  rightFallbackMaxWidth: 960,
  previewMinHeight: 110,
  previewMaxHeight: 540,
  footerMinHeight: 52,
  footerMaxHeight: 360,
  codeMinHeight: 110,
} as const;

function clamp(value: number, min: number, max: number): number {
  const safeMax = Math.max(min, max);
  return Math.max(min, Math.min(safeMax, Math.round(value)));
}

export function clampMaterialSplit(
  layout: MaterialSplitLayout,
  bounds: MaterialSplitBounds = {},
): MaterialSplitLayout {
  const maxRightFromWorkspace =
    bounds.workspaceWidth !== undefined
      ? Math.max(
          SPLIT_LIMITS.rightMinWidth,
          bounds.workspaceWidth - SPLIT_LIMITS.canvasMinWidth - SPLIT_LIMITS.railWidth - 6,
        )
      : SPLIT_LIMITS.rightFallbackMaxWidth;

  const rightPaneWidth = clamp(
    layout.rightPaneWidth,
    SPLIT_LIMITS.rightMinWidth,
    maxRightFromWorkspace,
  );

  // Reserve vertical space for code header + minimum code area + footer in split view.
  const maxPreviewFromHeight =
    bounds.rightPaneHeight !== undefined
      ? Math.max(
          SPLIT_LIMITS.previewMinHeight,
          bounds.rightPaneHeight - SPLIT_LIMITS.codeMinHeight - SPLIT_LIMITS.footerMinHeight - 48,
        )
      : SPLIT_LIMITS.previewMaxHeight;

  const previewHeight = clamp(
    layout.previewHeight,
    SPLIT_LIMITS.previewMinHeight,
    Math.min(SPLIT_LIMITS.previewMaxHeight, maxPreviewFromHeight),
  );

  const reservedPreview = previewHeight + 34;
  const maxFooterFromHeight =
    bounds.rightPaneHeight !== undefined
      ? Math.max(
          SPLIT_LIMITS.footerMinHeight,
          bounds.rightPaneHeight - reservedPreview - SPLIT_LIMITS.codeMinHeight - 36,
        )
      : SPLIT_LIMITS.footerMaxHeight;

  const footerHeight = clamp(
    layout.footerHeight,
    SPLIT_LIMITS.footerMinHeight,
    Math.min(SPLIT_LIMITS.footerMaxHeight, maxFooterFromHeight),
  );

  const activeTab: MaterialRightTab | null =
    layout.activeTab === null
      ? null
      : VALID_TABS.has(layout.activeTab)
        ? layout.activeTab
        : DEFAULT_MATERIAL_SPLIT.activeTab;

  return {
    rightPaneWidth,
    previewHeight,
    footerHeight,
    activeTab,
  };
}

export function toggleRightTab(
  current: MaterialRightTab | null,
  clicked: MaterialRightTab,
): MaterialRightTab | null {
  return current === clicked ? null : clicked;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export type SplitStorage = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: SplitStorage): SplitStorage | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadMaterialSplit(storage?: SplitStorage): MaterialSplitLayout {
  const target = resolveStorage(storage);
  if (!target) return { ...DEFAULT_MATERIAL_SPLIT };
  try {
    const raw = target.getItem(MATERIAL_SPLIT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MATERIAL_SPLIT };
    const parsed = JSON.parse(raw) as Partial<Record<keyof MaterialSplitLayout, unknown>>;
    const rawTab = parsed.activeTab;
    const activeTab: MaterialRightTab | null =
      rawTab === null
        ? null
        : typeof rawTab === 'string' && VALID_TABS.has(rawTab as MaterialRightTab)
          ? (rawTab as MaterialRightTab)
          : DEFAULT_MATERIAL_SPLIT.activeTab;

    return clampMaterialSplit({
      rightPaneWidth: isFiniteNumber(parsed.rightPaneWidth)
        ? parsed.rightPaneWidth
        : DEFAULT_MATERIAL_SPLIT.rightPaneWidth,
      previewHeight: isFiniteNumber(parsed.previewHeight)
        ? parsed.previewHeight
        : DEFAULT_MATERIAL_SPLIT.previewHeight,
      footerHeight: isFiniteNumber(parsed.footerHeight)
        ? parsed.footerHeight
        : DEFAULT_MATERIAL_SPLIT.footerHeight,
      activeTab,
    });
  } catch {
    return { ...DEFAULT_MATERIAL_SPLIT };
  }
}

export function saveMaterialSplit(layout: MaterialSplitLayout, storage?: SplitStorage): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(MATERIAL_SPLIT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}
