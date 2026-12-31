import { describe, expect, it } from 'vitest';
import {
  collectExpandableIds,
  computeTagCounts,
  countSceneNodes,
  filterSceneTree,
  findNodeById,
  flattenSceneIds,
  fuzzyMatch,
  getNodeTagCategories,
  nodeMatchesTag,
} from '@/hierarchy/treeUtils';
import type { SceneNode } from '@/protocol/types';

const SAMPLE_SCENE: SceneNode[] = [
  {
    id: 1,
    name: 'Main Camera',
    parentId: null,
    components: ['transform_component', 'camera_component', 'first_person_control_component'],
    children: [],
  },
  {
    id: 2,
    name: 'Sky & Sun',
    parentId: null,
    components: ['transform_component', 'light_component', 'atmosphere_component'],
    children: [],
  },
  {
    id: 3,
    name: 'Scene Root (Sponza)',
    parentId: null,
    components: ['transform_component', 'scene_component'],
    children: [
      {
        id: 4,
        name: 'Atrium Arches',
        parentId: 3,
        components: ['transform_component', 'mesh_component'],
        children: [],
      },
      {
        id: 5,
        name: 'Lion Head Fountains',
        parentId: 3,
        components: ['transform_component', 'mesh_component'],
        children: [],
      },
    ],
  },
  {
    id: 6,
    name: 'Empty Pivot',
    parentId: null,
    components: ['transform_component'],
    children: [],
  },
];

describe('hierarchy treeUtils', () => {
  it('matches fuzzy subsequences with accurate indices and higher score for contiguous matches', () => {
    const empty = fuzzyMatch('Atrium Arches', '   ');
    expect(empty).toEqual({ matched: true, score: 0, indices: [] });

    const subseq = fuzzyMatch('Lion Head Fountains', 'lhf');
    expect(subseq.matched).toBe(true);
    expect(subseq.indices).toEqual([0, 5, 10]);

    const exact = fuzzyMatch('Atrium Arches', 'atrium');
    const spread = fuzzyMatch('Atrium Arches', 'aum');
    expect(exact.matched).toBe(true);
    expect(exact.indices).toEqual([0, 1, 2, 3, 4, 5]);
    expect(spread.matched).toBe(true);
    expect(exact.score).toBeGreaterThan(spread.score);

    const miss = fuzzyMatch('Main Camera', 'xyz');
    expect(miss.matched).toBe(false);
    expect(miss.indices).toEqual([]);
  });

  it('classifies component tag categories including custom and transform-only entities', () => {
    expect(getNodeTagCategories(SAMPLE_SCENE[0])).toEqual(['camera', 'custom']);
    expect(getNodeTagCategories(SAMPLE_SCENE[1])).toEqual(['light', 'atmosphere']);
    expect(getNodeTagCategories(SAMPLE_SCENE[2])).toEqual(['custom']);
    expect(getNodeTagCategories(SAMPLE_SCENE[2].children[0])).toEqual(['mesh']);
    expect(getNodeTagCategories(SAMPLE_SCENE[3])).toEqual(['custom']);

    expect(nodeMatchesTag(SAMPLE_SCENE[1], 'all')).toBe(true);
    expect(nodeMatchesTag(SAMPLE_SCENE[1], 'atmosphere')).toBe(true);
    expect(nodeMatchesTag(SAMPLE_SCENE[1], 'mesh')).toBe(false);
  });

  it('filters scene tree by combined fuzzy query and component tag while keeping context ancestors', () => {
    const meshOnly = filterSceneTree(SAMPLE_SCENE, '', 'mesh');
    expect(meshOnly.nodes).toHaveLength(1);
    expect(meshOnly.nodes[0].id).toBe(3); // Scene Root kept as context ancestor
    expect(meshOnly.directMatchIds.has(3)).toBe(false);
    expect(meshOnly.directMatchIds.has(4)).toBe(true);
    expect(meshOnly.directMatchIds.has(5)).toBe(true);
    expect(meshOnly.totalMatches).toBe(2);

    const fuzzyMesh = filterSceneTree(SAMPLE_SCENE, 'lhf', 'mesh');
    expect(fuzzyMesh.nodes).toHaveLength(1);
    expect(fuzzyMesh.nodes[0].children.map((c) => c.id)).toEqual([5]);
    expect(fuzzyMesh.matchIndicesById.get(5)).toEqual([0, 5, 10]);
    expect(fuzzyMesh.totalMatches).toBe(1);

    const byId = filterSceneTree(SAMPLE_SCENE, '#2', 'all');
    expect(byId.nodes.map((n) => n.id)).toEqual([2]);
    expect(byId.directMatchIds.has(2)).toBe(true);
  });

  it('computes tag counts, flattened IDs, expandable IDs, lookup, and node count', () => {
    expect(countSceneNodes(SAMPLE_SCENE)).toBe(6);
    expect(flattenSceneIds(SAMPLE_SCENE)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(collectExpandableIds(SAMPLE_SCENE)).toEqual([3]);
    expect(findNodeById(SAMPLE_SCENE, 5)?.name).toBe('Lion Head Fountains');
    expect(findNodeById(SAMPLE_SCENE, 999)).toBeNull();

    expect(computeTagCounts(SAMPLE_SCENE)).toEqual({
      all: 6,
      mesh: 2,
      light: 1,
      camera: 1,
      atmosphere: 1,
      custom: 3,
    });
  });
});
