import type { ComponentSchema, PropertyKind, SceneNode } from '@/protocol/types';

export const SCENE_SNAPSHOT_FORMAT = 'violet-scene-snapshot' as const;
export const SCENE_SNAPSHOT_VERSION = 1;

const VALID_PROPERTY_KINDS: ReadonlySet<string> = new Set<PropertyKind>([
  'bool',
  'int',
  'float',
  'vec3',
  'color3',
  'enum',
  'string',
  'texture',
  'bitmask',
  'curve',
]);

export interface SceneSnapshot {
  format: typeof SCENE_SNAPSHOT_FORMAT;
  version: number;
  exportedAt: string;
  scene: SceneNode[];
  componentsByEntityId: Record<string, ComponentSchema[]>;
  hiddenEntityIds?: number[];
}

export type SceneSnapshotValidationResult =
  | { ok: true; snapshot: SceneSnapshot }
  | { ok: false; errors: string[] };

export function buildSceneSnapshot(
  scene: SceneNode[],
  componentsByEntityId: Record<number, ComponentSchema[]>,
  hiddenEntityIds: number[] = [],
  exportedAt: string = new Date().toISOString(),
): SceneSnapshot {
  const stringKeyedComponents: Record<string, ComponentSchema[]> = {};
  const sortedIds = Object.keys(componentsByEntityId)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  for (const id of sortedIds) {
    stringKeyedComponents[String(id)] = structuredClone(componentsByEntityId[id]);
  }

  return {
    format: SCENE_SNAPSHOT_FORMAT,
    version: SCENE_SNAPSHOT_VERSION,
    exportedAt,
    scene: structuredClone(scene),
    componentsByEntityId: stringKeyedComponents,
    ...(hiddenEntityIds.length > 0 ? { hiddenEntityIds: [...hiddenEntityIds].sort((a, b) => a - b) } : {}),
  };
}

export function serializeSceneSnapshot(snapshot: SceneSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateSceneNodeList(
  rawList: unknown,
  path: string,
  seenIds: Set<number>,
  errors: string[],
): SceneNode[] {
  if (!Array.isArray(rawList)) {
    errors.push(`${path} must be an array.`);
    return [];
  }

  const out: SceneNode[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const itemPath = `${path}[${i}]`;
    if (!isRecord(item)) {
      errors.push(`${itemPath} must be an object.`);
      continue;
    }

    const id = item.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0) {
      errors.push(`${itemPath}.id must be a non-negative integer.`);
      continue;
    }
    if (seenIds.has(id)) {
      errors.push(`Duplicate entity id ${id} found at ${itemPath}.`);
      continue;
    }
    seenIds.add(id);

    if (typeof item.name !== 'string' || item.name.trim().length === 0) {
      errors.push(`${itemPath}.name must be a non-empty string.`);
      continue;
    }

    const parentId = item.parentId;
    if (parentId !== null && (typeof parentId !== 'number' || !Number.isInteger(parentId))) {
      errors.push(`${itemPath}.parentId must be an integer or null.`);
      continue;
    }

    if (
      !Array.isArray(item.components) ||
      !item.components.every((c) => typeof c === 'string')
    ) {
      errors.push(`${itemPath}.components must be an array of strings.`);
      continue;
    }

    const children = validateSceneNodeList(
      item.children,
      `${itemPath}.children`,
      seenIds,
      errors,
    );

    out.push({
      id,
      name: item.name,
      parentId,
      components: [...item.components],
      children,
    });
  }
  return out;
}

function validateComponentList(
  rawList: unknown,
  path: string,
  errors: string[],
): ComponentSchema[] {
  if (!Array.isArray(rawList)) {
    errors.push(`${path} must be an array of component schemas.`);
    return [];
  }

  const out: ComponentSchema[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const comp = rawList[i];
    const compPath = `${path}[${i}]`;
    if (!isRecord(comp)) {
      errors.push(`${compPath} must be an object.`);
      continue;
    }
    if (typeof comp.component !== 'string' || typeof comp.label !== 'string') {
      errors.push(`${compPath} requires string 'component' and 'label' fields.`);
      continue;
    }
    if (!Array.isArray(comp.properties)) {
      errors.push(`${compPath}.properties must be an array.`);
      continue;
    }

    let propsValid = true;
    for (let j = 0; j < comp.properties.length; j++) {
      const prop = comp.properties[j];
      if (
        !isRecord(prop) ||
        typeof prop.key !== 'string' ||
        typeof prop.label !== 'string' ||
        typeof prop.kind !== 'string' ||
        !VALID_PROPERTY_KINDS.has(prop.kind) ||
        !('value' in prop)
      ) {
        errors.push(`${compPath}.properties[${j}] has an invalid PropertyDesc shape.`);
        propsValid = false;
      }
    }

    if (propsValid) {
      out.push(structuredClone(comp as unknown as ComponentSchema));
    }
  }
  return out;
}

export function validateSceneSnapshot(raw: unknown): SceneSnapshotValidationResult {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ['Scene snapshot root must be a JSON object.'] };
  }

  if (raw.format !== SCENE_SNAPSHOT_FORMAT) {
    errors.push(
      `Unsupported snapshot format: expected '${SCENE_SNAPSHOT_FORMAT}', got '${String(raw.format)}'.`,
    );
  }
  if (raw.version !== SCENE_SNAPSHOT_VERSION) {
    errors.push(
      `Unsupported snapshot version: expected ${SCENE_SNAPSHOT_VERSION}, got ${String(raw.version)}.`,
    );
  }
  if (typeof raw.exportedAt !== 'string' || raw.exportedAt.trim().length === 0) {
    errors.push('exportedAt must be a non-empty ISO timestamp string.');
  }

  const seenIds = new Set<number>();
  const scene = validateSceneNodeList(raw.scene, 'scene', seenIds, errors);

  const componentsByEntityId: Record<string, ComponentSchema[]> = {};
  if (!isRecord(raw.componentsByEntityId)) {
    errors.push('componentsByEntityId must be an object mapping entity IDs to component arrays.');
  } else {
    for (const [key, value] of Object.entries(raw.componentsByEntityId)) {
      if (!/^\d+$/.test(key)) {
        errors.push(`componentsByEntityId key '${key}' must be a numeric entity ID string.`);
        continue;
      }
      componentsByEntityId[key] = validateComponentList(
        value,
        `componentsByEntityId.${key}`,
        errors,
      );
    }
  }

  let hiddenEntityIds: number[] | undefined;
  if (raw.hiddenEntityIds !== undefined) {
    if (
      !Array.isArray(raw.hiddenEntityIds) ||
      !raw.hiddenEntityIds.every((id) => typeof id === 'number' && Number.isInteger(id))
    ) {
      errors.push('hiddenEntityIds must be an array of integer entity IDs.');
    } else {
      hiddenEntityIds = [...raw.hiddenEntityIds];
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    snapshot: {
      format: SCENE_SNAPSHOT_FORMAT,
      version: SCENE_SNAPSHOT_VERSION,
      exportedAt: String(raw.exportedAt),
      scene,
      componentsByEntityId,
      ...(hiddenEntityIds ? { hiddenEntityIds } : {}),
    },
  };
}

export function parseSceneSnapshotJson(jsonText: string): SceneSnapshotValidationResult {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    return validateSceneSnapshot(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [`Invalid JSON: ${message}`] };
  }
}
