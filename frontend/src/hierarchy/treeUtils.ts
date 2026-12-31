import type { SceneNode } from '@/protocol/types';

export type ComponentTagCategory = 'all' | 'mesh' | 'light' | 'camera' | 'atmosphere' | 'custom';

export const COMPONENT_TAG_FILTERS: ReadonlyArray<{
  id: ComponentTagCategory;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'light', label: 'Light' },
  { id: 'camera', label: 'Camera' },
  { id: 'atmosphere', label: 'Atmosphere' },
  { id: 'custom', label: 'Custom' },
];

const CORE_COMPONENT_TAGS: Record<string, Exclude<ComponentTagCategory, 'all' | 'custom'>> = {
  mesh_component: 'mesh',
  light_component: 'light',
  camera_component: 'camera',
  atmosphere_component: 'atmosphere',
};

export function getNodeTagCategories(
  node: SceneNode,
): Array<Exclude<ComponentTagCategory, 'all'>> {
  const tags = new Set<Exclude<ComponentTagCategory, 'all'>>();
  let hasNonStandardCustom = false;

  for (const comp of node.components) {
    const core = CORE_COMPONENT_TAGS[comp];
    if (core) {
      tags.add(core);
    } else if (comp !== 'transform_component') {
      hasNonStandardCustom = true;
    }
  }

  if (hasNonStandardCustom || tags.size === 0) {
    tags.add('custom');
  }

  return Array.from(tags);
}

export function nodeMatchesTag(node: SceneNode, tag: ComponentTagCategory): boolean {
  if (tag === 'all') {
    return true;
  }
  return getNodeTagCategories(node).includes(tag);
}

export interface FuzzyMatchResult {
  matched: boolean;
  score: number;
  indices: number[];
}

export function fuzzyMatch(text: string, query: string): FuzzyMatchResult {
  const trimmed = query.trim();
  if (!trimmed) {
    return { matched: true, score: 0, indices: [] };
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();

  // Prefer direct contiguous substring match when available for cleanest highlighting.
  const exactIdx = lowerText.indexOf(lowerQuery);
  if (exactIdx !== -1) {
    const indices: number[] = [];
    for (let i = 0; i < lowerQuery.length; i++) {
      indices.push(exactIdx + i);
    }
    const boundaryBonus =
      exactIdx === 0 || /[\s_\-/(]/.test(text[exactIdx - 1]) ? 12 : 0;
    return {
      matched: true,
      score: 40 + boundaryBonus + lowerQuery.length * 4 - exactIdx,
      indices,
    };
  }

  // Subsequence fuzzy matching with consecutive & word-boundary scoring.
  const indices: number[] = [];
  let qi = 0;
  let score = 0;
  let lastMatchedIdx = -2;

  for (let ti = 0; ti < lowerText.length && qi < lowerQuery.length; ti++) {
    if (lowerText[ti] === lowerQuery[qi]) {
      indices.push(ti);
      let charScore = 2;
      if (ti === lastMatchedIdx + 1) {
        charScore += 6; // consecutive streak
      }
      if (ti === 0 || /[\s_\-/(]/.test(text[ti - 1])) {
        charScore += 8; // word boundary
      } else if (
        text[ti] >= 'A' &&
        text[ti] <= 'Z' &&
        ti > 0 &&
        text[ti - 1] >= 'a' &&
        text[ti - 1] <= 'z'
      ) {
        charScore += 6; // camelCase boundary
      }
      score += charScore;
      lastMatchedIdx = ti;
      qi++;
    }
  }

  if (qi < lowerQuery.length) {
    return { matched: false, score: -1, indices: [] };
  }

  const spreadPenalty =
    indices.length > 1 ? indices[indices.length - 1] - indices[0] - (indices.length - 1) : 0;
  return {
    matched: true,
    score: Math.max(1, score - spreadPenalty),
    indices,
  };
}

export interface FilteredTreeResult {
  nodes: SceneNode[];
  directMatchIds: Set<number>;
  matchIndicesById: Map<number, number[]>;
  totalMatches: number;
}

export function filterSceneTree(
  nodes: SceneNode[],
  query: string,
  tag: ComponentTagCategory = 'all',
): FilteredTreeResult {
  const directMatchIds = new Set<number>();
  const matchIndicesById = new Map<number, number[]>();
  const hasQuery = query.trim().length > 0;
  const hasFilter = hasQuery || tag !== 'all';

  const walk = (list: SceneNode[]): SceneNode[] => {
    const out: SceneNode[] = [];
    for (const node of list) {
      const filteredChildren = walk(node.children);
      const tagOk = nodeMatchesTag(node, tag);
      const fuzzy = hasQuery
        ? fuzzyMatch(node.name, query)
        : { matched: true, score: 0, indices: [] };

      // Also allow matching by `#id` (e.g. "#4") or component name when query doesn't match entity name.
      const idMatch =
        hasQuery &&
        !fuzzy.matched &&
        (`#${node.id}`.includes(query.trim()) ||
          node.components.some((c) => c.toLowerCase().includes(query.trim().toLowerCase())));

      const directMatch = tagOk && (fuzzy.matched || idMatch);
      if (directMatch) {
        directMatchIds.add(node.id);
        if (fuzzy.indices.length > 0) {
          matchIndicesById.set(node.id, fuzzy.indices);
        }
      }

      if (!hasFilter || directMatch || filteredChildren.length > 0) {
        out.push({ ...node, children: filteredChildren });
      }
    }
    return out;
  };

  const filtered = walk(nodes);
  return {
    nodes: filtered,
    directMatchIds,
    matchIndicesById,
    totalMatches: directMatchIds.size,
  };
}

export function flattenSceneIds(nodes: SceneNode[]): number[] {
  const ids: number[] = [];
  const walk = (list: SceneNode[]) => {
    for (const node of list) {
      ids.push(node.id);
      walk(node.children);
    }
  };
  walk(nodes);
  return ids;
}

export function collectExpandableIds(nodes: SceneNode[]): number[] {
  const ids: number[] = [];
  const walk = (list: SceneNode[]) => {
    for (const node of list) {
      if (node.children.length > 0) {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function findNodeById(nodes: SceneNode[], targetId: number): SceneNode | null {
  for (const node of nodes) {
    if (node.id === targetId) {
      return node;
    }
    const found = findNodeById(node.children, targetId);
    if (found) {
      return found;
    }
  }
  return null;
}

export function countSceneNodes(nodes: SceneNode[]): number {
  let count = 0;
  for (const node of nodes) {
    count += 1 + countSceneNodes(node.children);
  }
  return count;
}

export function computeTagCounts(nodes: SceneNode[]): Record<ComponentTagCategory, number> {
  const counts: Record<ComponentTagCategory, number> = {
    all: 0,
    mesh: 0,
    light: 0,
    camera: 0,
    atmosphere: 0,
    custom: 0,
  };

  const walk = (list: SceneNode[]) => {
    for (const node of list) {
      counts.all += 1;
      for (const cat of getNodeTagCategories(node)) {
        counts[cat] += 1;
      }
      walk(node.children);
    }
  };
  walk(nodes);
  return counts;
}
