import {
  shouldHandleGlobalShortcut,
  type KeyboardEventLike,
  type MatchShortcutOptions,
} from './shortcuts';

export type CommandCategory =
  | 'View'
  | 'Workspace'
  | 'Viewport'
  | 'Renderer'
  | 'Edit'
  | 'Debug'
  | 'Tools';

export interface EditorCommand {
  id: string;
  title: string;
  category: CommandCategory | string;
  description?: string;
  shortcut?: string;
  /** Optional secondary shortcut bindings (e.g. 'Ctrl+Y' alongside 'Ctrl+Shift+Z'). */
  alternateShortcuts?: string[];
  keywords?: string[];
  /** Dynamic availability check; commands returning false are hidden & skipped. */
  when?: () => boolean;
  /** Permit matching shortcut even inside editable inputs (reserved for palette toggle/close). */
  allowInEditable?: boolean;
  run: () => void | Promise<void>;
}

export interface MatchRange {
  start: number;
  /** Exclusive end index. */
  end: number;
}

export interface FuzzyMatchResult {
  score: number;
  ranges: MatchRange[];
}

export interface CommandSearchHit {
  command: EditorCommand;
  score: number;
  titleRanges: MatchRange[];
  categoryRanges: MatchRange[];
  /** 0-based recency rank if recently executed, otherwise null. */
  recentRank: number | null;
}

const MAX_RECENT_COMMANDS = 10;
const WORD_SEPARATORS = new Set([' ', '-', '_', '/', ':', '.', '(', ')', '[']);

function isWordBoundary(text: string, index: number): boolean {
  if (index === 0) {
    return true;
  }
  const prev = text[index - 1];
  const curr = text[index];
  if (WORD_SEPARATORS.has(prev)) {
    return true;
  }
  // CamelCase boundary (e.g., "renderGraph" -> 'G')
  return prev >= 'a' && prev <= 'z' && curr >= 'A' && curr <= 'Z';
}

function mergeIndicesToRanges(indices: number[]): MatchRange[] {
  if (indices.length === 0) {
    return [];
  }
  const ranges: MatchRange[] = [];
  let start = indices[0];
  let end = indices[0] + 1;

  for (let i = 1; i < indices.length; i += 1) {
    const idx = indices[i];
    if (idx === end) {
      end = idx + 1;
    } else {
      ranges.push({ start, end });
      start = idx;
      end = idx + 1;
    }
  }
  ranges.push({ start, end });
  return ranges;
}

/**
 * Case-insensitive fuzzy subsequence matcher returning a ranking score and
 * merged character highlight ranges. Favors exact matches, prefixes,
 * contiguous substrings, and word-boundary initials.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatchResult | null {
  const trimmed = query.trim();
  if (!trimmed) {
    return { score: 0, ranges: [] };
  }

  const q = trimmed.toLowerCase();
  const targetLower = text.toLowerCase();

  if (q.length > targetLower.length) {
    return null;
  }

  // Fast path for exact / contiguous substring matches so they always get optimal ranges.
  const exactSubstringIndex = targetLower.indexOf(q);
  if (exactSubstringIndex !== -1) {
    let score = 40 + q.length * 14;
    if (targetLower === q) {
      score += 120;
    } else if (exactSubstringIndex === 0) {
      score += 65;
    } else if (isWordBoundary(text, exactSubstringIndex)) {
      score += 32;
    } else {
      score -= exactSubstringIndex;
    }
    score -= Math.min(20, (text.length - q.length) * 0.25);
    return {
      score,
      ranges: [{ start: exactSubstringIndex, end: exactSubstringIndex + q.length }],
    };
  }

  // Greedy word-boundary-aware subsequence search.
  // For each query char, prefer an exact word-boundary occurrence ahead if the
  // remaining query still matches from there; otherwise pick the earliest match.
  const matchedIndices: number[] = [];
  let cursor = 0;

  for (let qi = 0; qi < q.length; qi += 1) {
    const qChar = q[qi];
    const firstPos = targetLower.indexOf(qChar, cursor);
    if (firstPos === -1) {
      return null;
    }

    let chosenPos = firstPos;
    if (!isWordBoundary(text, firstPos)) {
      // Look ahead for a word-boundary match that still allows the rest of query to match.
      let probe = targetLower.indexOf(qChar, firstPos + 1);
      while (probe !== -1) {
        if (isWordBoundary(text, probe) && canMatchRemainder(q, qi + 1, targetLower, probe + 1)) {
          chosenPos = probe;
          break;
        }
        probe = targetLower.indexOf(qChar, probe + 1);
      }
    }

    matchedIndices.push(chosenPos);
    cursor = chosenPos + 1;
  }

  let score = 0;
  let consecutive = 0;
  let prevIdx = -2;

  for (let i = 0; i < matchedIndices.length; i += 1) {
    const idx = matchedIndices[i];
    score += 10;

    if (idx === prevIdx + 1) {
      consecutive += 1;
      score += 12 + consecutive * 3;
    } else {
      consecutive = 0;
      if (prevIdx >= 0) {
        score -= Math.min(12, idx - prevIdx - 1);
      }
    }

    if (idx === 0) {
      score += 20;
    } else if (isWordBoundary(text, idx)) {
      score += 18;
    }

    prevIdx = idx;
  }

  score -= Math.min(20, (text.length - q.length) * 0.25);

  return {
    score,
    ranges: mergeIndicesToRanges(matchedIndices),
  };
}

function canMatchRemainder(
  queryLower: string,
  queryStart: number,
  targetLower: string,
  targetStart: number,
): boolean {
  let pos = targetStart;
  for (let i = queryStart; i < queryLower.length; i += 1) {
    const next = targetLower.indexOf(queryLower[i], pos);
    if (next === -1) {
      return false;
    }
    pos = next + 1;
  }
  return true;
}

function sliceCombinedRanges(
  ranges: MatchRange[],
  categoryLen: number,
  titleOffset: number,
): { categoryRanges: MatchRange[]; titleRanges: MatchRange[] } {
  const categoryRanges: MatchRange[] = [];
  const titleRanges: MatchRange[] = [];

  for (const range of ranges) {
    if (range.start < categoryLen) {
      categoryRanges.push({
        start: range.start,
        end: Math.min(range.end, categoryLen),
      });
    }
    if (range.end > titleOffset) {
      titleRanges.push({
        start: Math.max(0, range.start - titleOffset),
        end: range.end - titleOffset,
      });
    }
  }

  return { categoryRanges, titleRanges };
}

function scoreCommandMatch(
  query: string,
  command: EditorCommand,
  recentRank: number | null,
): CommandSearchHit | null {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      command,
      score: recentRank !== null ? 1000 - recentRank * 10 : 0,
      titleRanges: [],
      categoryRanges: [],
      recentRank,
    };
  }

  const titleMatch = fuzzyMatch(trimmed, command.title);
  const separator = ': ';
  const combinedText = `${command.category}${separator}${command.title}`;
  const combinedMatch = fuzzyMatch(trimmed, combinedText);

  let bestScore = -Infinity;
  let titleRanges: MatchRange[] = [];
  let categoryRanges: MatchRange[] = [];

  if (titleMatch) {
    bestScore = titleMatch.score + 30;
    titleRanges = titleMatch.ranges;
  }

  if (combinedMatch) {
    // Allow "Viewport Wireframe" or "View RDG" queries to match across category + title.
    const combinedScore = combinedMatch.score + 12;
    if (combinedScore > bestScore) {
      bestScore = combinedScore;
      const sliced = sliceCombinedRanges(
        combinedMatch.ranges,
        command.category.length,
        command.category.length + separator.length,
      );
      categoryRanges = sliced.categoryRanges;
      titleRanges = sliced.titleRanges;
    }
  }

  if (command.keywords && command.keywords.length > 0) {
    for (const kw of command.keywords) {
      const kwMatch = fuzzyMatch(trimmed, kw);
      if (kwMatch) {
        const kwScore = kwMatch.score - 5;
        if (kwScore > bestScore) {
          bestScore = kwScore;
          titleRanges = titleMatch?.ranges ?? [];
          categoryRanges = [];
        }
      }
    }
  }

  if (command.description) {
    const descMatch = fuzzyMatch(trimmed, command.description);
    if (descMatch) {
      const descScore = descMatch.score - 20;
      if (descScore > bestScore) {
        bestScore = descScore;
        titleRanges = titleMatch?.ranges ?? [];
        categoryRanges = [];
      }
    }
  }

  if (!Number.isFinite(bestScore)) {
    return null;
  }

  // Modest recency boost helps break ties without overriding exact/prefix matches.
  if (recentRank !== null) {
    bestScore += Math.max(2, 12 - recentRank);
  }

  return {
    command,
    score: bestScore,
    titleRanges,
    categoryRanges,
    recentRank,
  };
}

export class CommandRegistry {
  private readonly commands = new Map<string, EditorCommand>();
  private readonly recentIds: string[] = [];
  private readonly listeners = new Set<() => void>();
  private version = 0;

  register(command: EditorCommand): () => void {
    this.commands.set(command.id, command);
    this.notify();
    return () => {
      if (this.commands.get(command.id) === command) {
        this.commands.delete(command.id);
        this.notify();
      }
    };
  }

  registerMany(commands: readonly EditorCommand[]): () => void {
    for (const cmd of commands) {
      this.commands.set(cmd.id, cmd);
    }
    this.notify();

    return () => {
      let changed = false;
      for (const cmd of commands) {
        if (this.commands.get(cmd.id) === cmd) {
          this.commands.delete(cmd.id);
          changed = true;
        }
      }
      if (changed) {
        this.notify();
      }
    };
  }

  unregister(id: string): boolean {
    const deleted = this.commands.delete(id);
    if (deleted) {
      this.notify();
    }
    return deleted;
  }

  get(id: string): EditorCommand | undefined {
    return this.commands.get(id);
  }

  getAll(includeDisabled = false): EditorCommand[] {
    const result: EditorCommand[] = [];
    for (const cmd of this.commands.values()) {
      if (includeDisabled || (cmd.when ? cmd.when() : true)) {
        result.push(cmd);
      }
    }
    return result;
  }

  getRecentIds(): string[] {
    return [...this.recentIds];
  }

  clearRecent(): void {
    if (this.recentIds.length === 0) {
      return;
    }
    this.recentIds.length = 0;
    this.notify();
  }

  recordRecent(id: string): void {
    const existingIdx = this.recentIds.indexOf(id);
    if (existingIdx !== -1) {
      this.recentIds.splice(existingIdx, 1);
    }
    this.recentIds.unshift(id);
    if (this.recentIds.length > MAX_RECENT_COMMANDS) {
      this.recentIds.length = MAX_RECENT_COMMANDS;
    }
    this.notify();
  }

  search(query: string, limit?: number): CommandSearchHit[] {
    const available = this.getAll(false);
    const recentIndexMap = new Map<string, number>();
    this.recentIds.forEach((id, idx) => recentIndexMap.set(id, idx));

    const hits: CommandSearchHit[] = [];
    for (let i = 0; i < available.length; i += 1) {
      const cmd = available[i];
      const recentRank = recentIndexMap.has(cmd.id) ? recentIndexMap.get(cmd.id)! : null;
      const hit = scoreCommandMatch(query, cmd, recentRank);
      if (hit) {
        hits.push(hit);
      }
    }

    const hasQuery = query.trim().length > 0;
    hits.sort((a, b) => {
      if (hasQuery) {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        if (a.recentRank !== null && b.recentRank === null) return -1;
        if (a.recentRank === null && b.recentRank !== null) return 1;
        if (a.recentRank !== null && b.recentRank !== null && a.recentRank !== b.recentRank) {
          return a.recentRank - b.recentRank;
        }
        return a.command.title.localeCompare(b.command.title);
      }

      // Empty query: recent commands first in MRU order, then registration order.
      if (a.recentRank !== null && b.recentRank !== null) {
        return a.recentRank - b.recentRank;
      }
      if (a.recentRank !== null) return -1;
      if (b.recentRank !== null) return 1;
      return 0;
    });

    return limit !== undefined && limit >= 0 ? hits.slice(0, limit) : hits;
  }

  async execute(id: string): Promise<boolean> {
    const command = this.commands.get(id);
    if (!command) {
      return false;
    }
    if (command.when && !command.when()) {
      return false;
    }
    await command.run();
    this.recordRecent(id);
    return true;
  }

  findByShortcut(
    event: KeyboardEventLike,
    options?: MatchShortcutOptions,
  ): EditorCommand | undefined {
    for (const command of this.commands.values()) {
      if (command.when && !command.when()) {
        continue;
      }
      const bindings: string[] = [];
      if (command.shortcut) {
        bindings.push(command.shortcut);
      }
      if (command.alternateShortcuts) {
        bindings.push(...command.alternateShortcuts);
      }
      for (const spec of bindings) {
        if (
          shouldHandleGlobalShortcut(event, spec, {
            acceptMetaAsCtrl: options?.acceptMetaAsCtrl,
            allowInEditable: command.allowInEditable,
          })
        ) {
          return command;
        }
      }
    }
    return undefined;
  }

  getVersion(): number {
    return this.version;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.version += 1;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
