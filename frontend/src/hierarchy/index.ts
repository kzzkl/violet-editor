export {
  COMPONENT_TAG_FILTERS,
  collectExpandableIds,
  computeTagCounts,
  countSceneNodes,
  filterSceneTree,
  findNodeById,
  flattenSceneIds,
  fuzzyMatch,
  getNodeTagCategories,
  nodeMatchesTag,
} from './treeUtils';
export type { ComponentTagCategory, FilteredTreeResult, FuzzyMatchResult } from './treeUtils';

export { computeMultiEntityDiff, formatPropertyValueSummary } from './multiSelectDiff';
export type {
  EntityPropertySample,
  InspectedEntityBundle,
  SharedComponentDiff,
  SharedPropertyDiff,
} from './multiSelectDiff';

export {
  SCENE_SNAPSHOT_FORMAT,
  SCENE_SNAPSHOT_VERSION,
  buildSceneSnapshot,
  parseSceneSnapshotJson,
  serializeSceneSnapshot,
  validateSceneSnapshot,
} from './sceneSnapshot';
export type { SceneSnapshot, SceneSnapshotValidationResult } from './sceneSnapshot';
