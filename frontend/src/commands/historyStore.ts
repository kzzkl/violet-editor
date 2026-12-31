import { create } from 'zustand';

export const DEFAULT_HISTORY_MAX_DEPTH = 100;

export type HistoryCategory =
  | 'Workspace'
  | 'Viewport'
  | 'Renderer'
  | 'Entity'
  | 'Material'
  | 'General';

export interface UndoableCommand {
  label: string;
  category?: HistoryCategory | string;
  detail?: string;
  /** Runs the command initially (for executeCommand) and again on Redo. */
  execute: () => void | Promise<void>;
  /** Reverts the command on Undo. */
  undo: () => void | Promise<void>;
}

export interface HistoryEntry {
  id: number;
  label: string;
  category: string;
  detail?: string;
  timestamp: number;
  execute: () => void | Promise<void>;
  undo: () => void | Promise<void>;
}

export interface HistoryEntrySnapshot {
  id: number;
  label: string;
  category: string;
  detail?: string;
  timestamp: number;
}

export interface HistoryStateSnapshot {
  entries: HistoryEntrySnapshot[];
  /** Index of the currently applied entry, or -1 at the initial baseline state. */
  currentIndex: number;
  maxDepth: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

/**
 * Bounded linear Undo/Redo command stack with jump-to-index navigation and
 * re-entrancy protection so actions invoked during undo/redo do not record
 * duplicate history entries.
 */
export class UndoHistoryStack {
  private entries: HistoryEntry[] = [];
  private currentIndex = -1;
  private nextId = 1;
  private readonly maxDepth: number;
  private applying = false;

  constructor(maxDepth = DEFAULT_HISTORY_MAX_DEPTH) {
    this.maxDepth = Math.max(1, Math.trunc(maxDepth));
  }

  isApplyingHistory(): boolean {
    return this.applying;
  }

  async executeCommand(command: UndoableCommand): Promise<HistoryEntry | null> {
    if (this.applying) {
      await command.execute();
      return null;
    }

    // Execute first so a throwing command never leaves a broken entry on the stack.
    this.applying = true;
    try {
      await command.execute();
    } finally {
      this.applying = false;
    }

    return this.pushEntry(command);
  }

  /**
   * Records a command whose side-effect has already been performed by the caller.
   * Safe to call from store setters: automatically ignored while undo/redo/jumpTo runs.
   */
  recordCommand(command: UndoableCommand): HistoryEntry | null {
    if (this.applying) {
      return null;
    }
    return this.pushEntry(command);
  }

  async undo(): Promise<HistoryEntry | null> {
    if (this.applying || this.currentIndex < 0) {
      return null;
    }

    const entry = this.entries[this.currentIndex];
    this.applying = true;
    try {
      await entry.undo();
      this.currentIndex -= 1;
      return entry;
    } finally {
      this.applying = false;
    }
  }

  async redo(): Promise<HistoryEntry | null> {
    if (this.applying || this.currentIndex >= this.entries.length - 1) {
      return null;
    }

    const nextEntry = this.entries[this.currentIndex + 1];
    this.applying = true;
    try {
      await nextEntry.execute();
      this.currentIndex += 1;
      return nextEntry;
    } finally {
      this.applying = false;
    }
  }

  /**
   * Steps sequentially backward or forward to reach `targetIndex`
   * (`-1` = initial state before entry 0; `entries.length - 1` = latest state).
   * Returns the number of undo/redo steps executed.
   */
  async jumpTo(targetIndex: number): Promise<number> {
    if (this.applying) {
      return 0;
    }

    const clamped = Math.max(-1, Math.min(this.entries.length - 1, Math.trunc(targetIndex)));
    if (clamped === this.currentIndex) {
      return 0;
    }

    let steps = 0;
    this.applying = true;
    try {
      if (clamped < this.currentIndex) {
        while (this.currentIndex > clamped) {
          const entry = this.entries[this.currentIndex];
          await entry.undo();
          this.currentIndex -= 1;
          steps += 1;
        }
      } else {
        while (this.currentIndex < clamped) {
          const nextEntry = this.entries[this.currentIndex + 1];
          await nextEntry.execute();
          this.currentIndex += 1;
          steps += 1;
        }
      }
    } finally {
      this.applying = false;
    }

    return steps;
  }

  clear(): void {
    if (this.applying) {
      return;
    }
    this.entries = [];
    this.currentIndex = -1;
  }

  getSnapshot(): HistoryStateSnapshot {
    const canUndo = this.currentIndex >= 0;
    const canRedo = this.currentIndex < this.entries.length - 1;
    return {
      entries: this.entries.map(({ id, label, category, detail, timestamp }) => ({
        id,
        label,
        category,
        detail,
        timestamp,
      })),
      currentIndex: this.currentIndex,
      maxDepth: this.maxDepth,
      canUndo,
      canRedo,
      undoLabel: canUndo ? this.entries[this.currentIndex].label : null,
      redoLabel: canRedo ? this.entries[this.currentIndex + 1].label : null,
    };
  }

  private pushEntry(command: UndoableCommand): HistoryEntry {
    // Recording a new action after undoing truncates the obsolete redo branch.
    if (this.currentIndex < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.currentIndex + 1);
    }

    const entry: HistoryEntry = {
      id: this.nextId,
      label: command.label,
      category: command.category ?? 'General',
      detail: command.detail,
      timestamp: Date.now(),
      execute: command.execute,
      undo: command.undo,
    };
    this.nextId += 1;

    this.entries.push(entry);
    this.currentIndex = this.entries.length - 1;

    if (this.entries.length > this.maxDepth) {
      const overflow = this.entries.length - this.maxDepth;
      this.entries.splice(0, overflow);
      this.currentIndex = Math.max(-1, this.currentIndex - overflow);
    }

    return entry;
  }
}

export interface HistoryStoreState extends HistoryStateSnapshot {
  isApplying: boolean;
  executeCommand: (command: UndoableCommand) => Promise<void>;
  recordCommand: (command: UndoableCommand) => void;
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  jumpTo: (targetIndex: number) => Promise<number>;
  clear: () => void;
}

const historyStack = new UndoHistoryStack(DEFAULT_HISTORY_MAX_DEPTH);

export const useHistoryStore = create<HistoryStoreState>((set) => {
  const syncSnapshot = (isApplying = false) => {
    set({
      ...historyStack.getSnapshot(),
      isApplying,
    });
  };

  return {
    ...historyStack.getSnapshot(),
    isApplying: false,

    executeCommand: async (command) => {
      set({ isApplying: true });
      try {
        await historyStack.executeCommand(command);
      } finally {
        syncSnapshot(false);
      }
    },

    recordCommand: (command) => {
      const recorded = historyStack.recordCommand(command);
      if (recorded) {
        syncSnapshot(false);
      }
    },

    undo: async () => {
      if (!historyStack.getSnapshot().canUndo || historyStack.isApplyingHistory()) {
        return false;
      }
      set({ isApplying: true });
      try {
        const entry = await historyStack.undo();
        return entry !== null;
      } finally {
        syncSnapshot(false);
      }
    },

    redo: async () => {
      if (!historyStack.getSnapshot().canRedo || historyStack.isApplyingHistory()) {
        return false;
      }
      set({ isApplying: true });
      try {
        const entry = await historyStack.redo();
        return entry !== null;
      } finally {
        syncSnapshot(false);
      }
    },

    jumpTo: async (targetIndex) => {
      set({ isApplying: true });
      try {
        return await historyStack.jumpTo(targetIndex);
      } finally {
        syncSnapshot(false);
      }
    },

    clear: () => {
      historyStack.clear();
      syncSnapshot(false);
    },
  };
});
