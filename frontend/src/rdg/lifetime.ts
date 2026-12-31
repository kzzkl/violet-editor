import type { RdgGraphSnapshot, RdgPassNode } from '@/protocol/types';
import { computeRdgLayout } from './layout';

export type RdgResourceKind = 'transient' | 'external_input' | 'external_output';

export interface RdgResourceLifetime {
  name: string;
  kind: RdgResourceKind;
  firstPassIndex: number;
  lastPassIndex: number;
  spanLength: number;
  writePassIndices: number[];
  readPassIndices: number[];
  producerPassIds: string[];
  consumerPassIds: string[];
  isReadBeforeWrite: boolean;
  /** Zero-based transient aliasing lane index, or null for non-aliased external resources. */
  aliasingLane: number | null;
}

export interface RdgAliasingLane {
  laneIndex: number;
  resources: RdgResourceLifetime[];
}

export interface RdgLifetimeSummary {
  orderedPasses: RdgPassNode[];
  resources: RdgResourceLifetime[];
  byName: Record<string, RdgResourceLifetime>;
  aliasingLanes: RdgAliasingLane[];
  transientCount: number;
  externalCount: number;
  peakConcurrentTransients: number;
  aliasedSlotSavings: number;
}

interface MutableResourceRecord {
  writeIndices: Set<number>;
  readIndices: Set<number>;
}

function getOrCreateRecord(
  map: Map<string, MutableResourceRecord>,
  name: string,
): MutableResourceRecord {
  let rec = map.get(name);
  if (!rec) {
    rec = {
      writeIndices: new Set<number>(),
      readIndices: new Set<number>(),
    };
    map.set(name, rec);
  }
  return rec;
}

export function computeResourceLifetimes(
  snapshot: RdgGraphSnapshot,
  topologicalOrder?: readonly string[],
): RdgLifetimeSummary {
  if (snapshot.passes.length === 0) {
    return {
      orderedPasses: [],
      resources: [],
      byName: {},
      aliasingLanes: [],
      transientCount: 0,
      externalCount: 0,
      peakConcurrentTransients: 0,
      aliasedSlotSavings: 0,
    };
  }

  const passMap = new Map<string, RdgPassNode>();
  for (const pass of snapshot.passes) {
    passMap.set(pass.id, pass);
  }

  const order = topologicalOrder ?? computeRdgLayout(snapshot).topologicalOrder;
  const orderedPasses: RdgPassNode[] = [];
  const seenPass = new Set<string>();

  for (const id of order) {
    const pass = passMap.get(id);
    if (pass && !seenPass.has(id)) {
      orderedPasses.push(pass);
      seenPass.add(id);
    }
  }
  for (const pass of snapshot.passes) {
    if (!seenPass.has(pass.id)) {
      orderedPasses.push(pass);
      seenPass.add(pass.id);
    }
  }

  const passIndexMap = new Map<string, number>();
  orderedPasses.forEach((pass, idx) => {
    passIndexMap.set(pass.id, idx);
  });

  const records = new Map<string, MutableResourceRecord>();

  orderedPasses.forEach((pass, idx) => {
    for (const res of pass.writes) {
      if (res.trim().length > 0) {
        getOrCreateRecord(records, res).writeIndices.add(idx);
      }
    }
    for (const res of pass.reads) {
      if (res.trim().length > 0) {
        getOrCreateRecord(records, res).readIndices.add(idx);
      }
    }
  });

  // Fallback for minimal snapshots whose edges specify a resource name without listing it in pass reads/writes.
  for (const edge of snapshot.edges) {
    const label = edge.resource.trim();
    if (label.length === 0 || label.includes('+') || label.includes(',')) {
      continue;
    }
    const srcIdx = passIndexMap.get(edge.source);
    const dstIdx = passIndexMap.get(edge.target);
    if (srcIdx === undefined || dstIdx === undefined) {
      continue;
    }
    if (!records.has(label)) {
      const srcPass = orderedPasses[srcIdx];
      const dstPass = orderedPasses[dstIdx];
      const hasSharedDeclared = srcPass.writes.some((w) => dstPass.reads.includes(w));
      if (!hasSharedDeclared) {
        const rec = getOrCreateRecord(records, label);
        rec.writeIndices.add(srcIdx);
        rec.readIndices.add(dstIdx);
      }
    }
  }

  const resources: RdgResourceLifetime[] = [];
  for (const [name, rec] of records.entries()) {
    const writePassIndices = Array.from(rec.writeIndices).sort((a, b) => a - b);
    const readPassIndices = Array.from(rec.readIndices).sort((a, b) => a - b);
    const allIndices = Array.from(new Set([...writePassIndices, ...readPassIndices])).sort(
      (a, b) => a - b,
    );
    if (allIndices.length === 0) continue;

    const firstPassIndex = allIndices[0];
    const lastPassIndex = allIndices[allIndices.length - 1];
    const spanLength = lastPassIndex - firstPassIndex + 1;

    const hasWrites = writePassIndices.length > 0;
    const hasReads = readPassIndices.length > 0;
    const isReadBeforeWrite =
      hasWrites && hasReads && readPassIndices[0] < writePassIndices[0];

    let kind: RdgResourceKind;
    if (hasWrites && hasReads) {
      kind = 'transient';
    } else if (hasReads) {
      kind = 'external_input';
    } else {
      kind = 'external_output';
    }

    resources.push({
      name,
      kind,
      firstPassIndex,
      lastPassIndex,
      spanLength,
      writePassIndices,
      readPassIndices,
      producerPassIds: writePassIndices.map((idx) => orderedPasses[idx].id),
      consumerPassIds: readPassIndices.map((idx) => orderedPasses[idx].id),
      isReadBeforeWrite,
      aliasingLane: null,
    });
  }

  // Deterministic order: earliest start, then shortest/earliest end, then lexicographic name.
  resources.sort((a, b) => {
    if (a.firstPassIndex !== b.firstPassIndex) return a.firstPassIndex - b.firstPassIndex;
    if (a.lastPassIndex !== b.lastPassIndex) return a.lastPassIndex - b.lastPassIndex;
    return a.name.localeCompare(b.name);
  });

  // Greedy interval-graph coloring for transient resources (optimal lane count for interval graphs).
  // Resources whose execution spans do not overlap (next.firstPassIndex > lane.lastEnd) share a lane.
  const laneTrackers: Array<{ lastEnd: number; resources: RdgResourceLifetime[] }> = [];
  let transientCount = 0;

  for (const res of resources) {
    if (res.kind !== 'transient' || res.isReadBeforeWrite) {
      continue;
    }
    transientCount++;

    let assignedLane = -1;
    for (let i = 0; i < laneTrackers.length; i++) {
      if (laneTrackers[i].lastEnd < res.firstPassIndex) {
        assignedLane = i;
        laneTrackers[i].lastEnd = res.lastPassIndex;
        laneTrackers[i].resources.push(res);
        break;
      }
    }

    if (assignedLane === -1) {
      assignedLane = laneTrackers.length;
      laneTrackers.push({
        lastEnd: res.lastPassIndex,
        resources: [res],
      });
    }

    res.aliasingLane = assignedLane;
  }

  const aliasingLanes: RdgAliasingLane[] = laneTrackers.map((tracker, laneIndex) => ({
    laneIndex,
    resources: tracker.resources,
  }));

  // Compute peak concurrent aliased transients across all pass steps.
  let peakConcurrentTransients = 0;
  for (let passIdx = 0; passIdx < orderedPasses.length; passIdx++) {
    let active = 0;
    for (const res of resources) {
      if (
        res.aliasingLane !== null &&
        res.firstPassIndex <= passIdx &&
        passIdx <= res.lastPassIndex
      ) {
        active++;
      }
    }
    if (active > peakConcurrentTransients) {
      peakConcurrentTransients = active;
    }
  }

  const byName: Record<string, RdgResourceLifetime> = {};
  for (const res of resources) {
    byName[res.name] = res;
  }

  const externalCount = resources.length - transientCount;
  const aliasedSlotSavings = Math.max(0, transientCount - aliasingLanes.length);

  return {
    orderedPasses,
    resources,
    byName,
    aliasingLanes,
    transientCount,
    externalCount,
    peakConcurrentTransients,
    aliasedSlotSavings,
  };
}
