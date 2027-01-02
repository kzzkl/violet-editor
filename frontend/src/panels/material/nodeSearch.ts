import { CATEGORY_META, NODE_CATALOG, type NodeDefinition } from '@/material/nodeRegistry';

const INSERTABLE_NODES: NodeDefinition[] = NODE_CATALOG.filter(
  (d) => d.kind !== 'pbr_output' && d.kind !== 'param_texture2d',
);

/**
 * Simple subsequence + prefix fuzzy matcher. Returns a positive score on match,
 * or -1 when `query` does not match `text`.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return 1;
  const target = text.toLowerCase();

  const exactIdx = target.indexOf(q);
  if (exactIdx === 0) return 200 - target.length * 0.1;
  if (exactIdx > 0) return 120 - exactIdx;

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < target.length && qi < q.length; ti += 1) {
    if (target[ti] === q[qi]) {
      qi += 1;
      consecutive += 1;
      score += 10 + consecutive * 4;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : -1;
}

export function filterNodeDefinitions(query: string): NodeDefinition[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return INSERTABLE_NODES;

  const scored: Array<{ def: NodeDefinition; score: number }> = [];
  for (const def of INSERTABLE_NODES) {
    const titleScore = fuzzyScore(trimmed, def.title) * 2;
    const kindScore = fuzzyScore(trimmed, def.kind.replace(/_/g, ' ')) * 1.4;
    const catScore = fuzzyScore(trimmed, CATEGORY_META[def.category].label);
    const descScore = fuzzyScore(trimmed, def.description) * 0.5;
    const best = Math.max(titleScore, kindScore, catScore, descScore);
    if (best > 0) {
      scored.push({ def, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.def.title.localeCompare(b.def.title));
  return scored.map((entry) => entry.def);
}

/**
 * Returns true when an event target is an editable form control where global
 * canvas shortcuts (Space, Ctrl+Z, etc.) must NOT be hijacked.
 */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return target.closest('[contenteditable="true"]') !== null;
}
