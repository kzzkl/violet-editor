import type { RdgEdge, RdgGraphSnapshot, RdgPassNode } from '@/protocol/types';

export const VALID_RDG_QUEUES = ['graphics', 'compute', 'transfer'] as const;
const VALID_QUEUE_SET = new Set<string>(VALID_RDG_QUEUES);
const MAX_REPORTED_ERRORS = 20;

export interface RdgValidationError {
  path: string;
  message: string;
}

export type RdgSnapshotParseResult =
  | { ok: true; snapshot: RdgGraphSnapshot }
  | { ok: false; errors: RdgValidationError[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRdgQueue(value: unknown): value is RdgPassNode['queue'] {
  return typeof value === 'string' && VALID_QUEUE_SET.has(value);
}

function validateStringArray(
  value: unknown,
  path: string,
  errors: RdgValidationError[],
): string[] | null {
  if (!Array.isArray(value)) {
    errors.push({ path, message: 'Expected an array of strings.' });
    return null;
  }

  const result: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item !== 'string' || item.trim().length === 0) {
      errors.push({
        path: `${path}[${i}]`,
        message: 'Expected a non-empty string.',
      });
    } else {
      result.push(item);
    }
  }
  return result;
}

export function validateRdgSnapshot(input: unknown): RdgSnapshotParseResult {
  const errors: RdgValidationError[] = [];

  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: [{ path: '$', message: 'Root value must be a JSON object with `passes` and `edges`.' }],
    };
  }

  if (!Array.isArray(input.passes)) {
    errors.push({ path: 'passes', message: 'Field `passes` must be an array.' });
  }
  if (!Array.isArray(input.edges)) {
    errors.push({ path: 'edges', message: 'Field `edges` must be an array.' });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const rawPasses = input.passes as unknown[];
  const rawEdges = input.edges as unknown[];
  const passes: RdgPassNode[] = [];
  const passIds = new Set<string>();

  for (let i = 0; i < rawPasses.length; i++) {
    if (errors.length >= MAX_REPORTED_ERRORS) break;
    const item = rawPasses[i];
    const basePath = `passes[${i}]`;

    if (!isPlainObject(item)) {
      errors.push({ path: basePath, message: 'Each pass must be an object.' });
      continue;
    }

    let validPass = true;

    let id = '';
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      errors.push({ path: `${basePath}.id`, message: 'Pass `id` must be a non-empty string.' });
      validPass = false;
    } else if (passIds.has(item.id)) {
      errors.push({
        path: `${basePath}.id`,
        message: `Duplicate pass id "${item.id}". Pass IDs must be unique.`,
      });
      validPass = false;
    } else {
      id = item.id;
      passIds.add(id);
    }

    let name = '';
    if (typeof item.name !== 'string' || item.name.trim().length === 0) {
      errors.push({ path: `${basePath}.name`, message: 'Pass `name` must be a non-empty string.' });
      validPass = false;
    } else {
      name = item.name;
    }

    let queue: RdgPassNode['queue'] = 'graphics';
    if (!isRdgQueue(item.queue)) {
      errors.push({
        path: `${basePath}.queue`,
        message: `Invalid queue ${JSON.stringify(item.queue)}. Expected one of: ${VALID_RDG_QUEUES.join(', ')}.`,
      });
      validPass = false;
    } else {
      queue = item.queue;
    }

    let timeMs = 0;
    if (typeof item.timeMs !== 'number' || !Number.isFinite(item.timeMs) || item.timeMs < 0) {
      errors.push({
        path: `${basePath}.timeMs`,
        message: 'Pass `timeMs` must be a finite non-negative number.',
      });
      validPass = false;
    } else {
      timeMs = item.timeMs;
    }

    const reads = validateStringArray(item.reads, `${basePath}.reads`, errors);
    const writes = validateStringArray(item.writes, `${basePath}.writes`, errors);

    if (validPass && reads !== null && writes !== null) {
      passes.push({ id, name, queue, timeMs, reads, writes });
    }
  }

  const edges: RdgEdge[] = [];
  const edgeIds = new Set<string>();

  for (let i = 0; i < rawEdges.length; i++) {
    if (errors.length >= MAX_REPORTED_ERRORS) break;
    const item = rawEdges[i];
    const basePath = `edges[${i}]`;

    if (!isPlainObject(item)) {
      errors.push({ path: basePath, message: 'Each edge must be an object.' });
      continue;
    }

    let validEdge = true;

    let id = '';
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      errors.push({ path: `${basePath}.id`, message: 'Edge `id` must be a non-empty string.' });
      validEdge = false;
    } else if (edgeIds.has(item.id)) {
      errors.push({
        path: `${basePath}.id`,
        message: `Duplicate edge id "${item.id}". Edge IDs must be unique.`,
      });
      validEdge = false;
    } else {
      id = item.id;
      edgeIds.add(id);
    }

    let source = '';
    if (typeof item.source !== 'string' || item.source.trim().length === 0) {
      errors.push({
        path: `${basePath}.source`,
        message: 'Edge `source` must be a non-empty pass ID.',
      });
      validEdge = false;
    } else if (!passIds.has(item.source)) {
      errors.push({
        path: `${basePath}.source`,
        message: `Edge source "${item.source}" does not reference a valid pass ID.`,
      });
      validEdge = false;
    } else {
      source = item.source;
    }

    let target = '';
    if (typeof item.target !== 'string' || item.target.trim().length === 0) {
      errors.push({
        path: `${basePath}.target`,
        message: 'Edge `target` must be a non-empty pass ID.',
      });
      validEdge = false;
    } else if (!passIds.has(item.target)) {
      errors.push({
        path: `${basePath}.target`,
        message: `Edge target "${item.target}" does not reference a valid pass ID.`,
      });
      validEdge = false;
    } else {
      target = item.target;
    }

    let resource = '';
    if (typeof item.resource !== 'string' || item.resource.trim().length === 0) {
      errors.push({
        path: `${basePath}.resource`,
        message: 'Edge `resource` must be a non-empty string.',
      });
      validEdge = false;
    } else {
      resource = item.resource;
    }

    if (validEdge) {
      edges.push({ id, source, target, resource });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    snapshot: { passes, edges },
  };
}

export function parseRdgSnapshotJson(rawJson: string): RdgSnapshotParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unable to parse JSON.';
    return {
      ok: false,
      errors: [{ path: '$', message: `Invalid JSON syntax: ${detail}` }],
    };
  }

  return validateRdgSnapshot(parsed);
}

export function serializeRdgSnapshot(snapshot: RdgGraphSnapshot): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

export function formatRdgExportFilename(baseName = 'violet-rdg-snapshot'): string {
  const sanitized = baseName
    .replace(/\.rdg\.json$/i, '')
    .replace(/\.json$/i, '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-');
  const stem = sanitized.length > 0 ? sanitized : 'violet-rdg-snapshot';
  return `${stem}.rdg.json`;
}

export function downloadRdgSnapshot(
  snapshot: RdgGraphSnapshot,
  baseName = 'violet-rdg-snapshot',
): void {
  const content = serializeRdgSnapshot(snapshot);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = formatRdgExportFilename(baseName);
  anchor.click();
  URL.revokeObjectURL(url);
}
