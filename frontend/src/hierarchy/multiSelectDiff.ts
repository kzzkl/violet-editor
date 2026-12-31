import {
  arePropertyValuesEqual,
  formatBitmaskHex,
  getActiveFlagNames,
  getTextureDisplayName,
} from '@/components/controls/controlHelpers';
import type {
  ComponentSchema,
  CurvePoint,
  PropertyDesc,
  PropertyKind,
  PropertyValue,
} from '@/protocol/types';

export interface InspectedEntityBundle {
  id: number;
  name: string;
  components: ComponentSchema[];
}

export interface EntityPropertySample {
  entityId: number;
  entityName: string;
  value: PropertyValue;
}

export interface SharedPropertyDiff {
  prop: PropertyDesc;
  isMixed: boolean;
  samples: EntityPropertySample[];
}

export interface SharedComponentDiff {
  component: string;
  label: string;
  properties: SharedPropertyDiff[];
  mixedCount: number;
}

export function computeMultiEntityDiff(
  entities: InspectedEntityBundle[],
): SharedComponentDiff[] {
  if (entities.length === 0) {
    return [];
  }

  const [first, ...rest] = entities;
  const sharedComponents: SharedComponentDiff[] = [];

  for (const firstComp of first.components) {
    const matchedPeers: Array<{ entity: InspectedEntityBundle; comp: ComponentSchema }> = [];
    let presentOnAll = true;

    for (const peer of rest) {
      const peerComp = peer.components.find((c) => c.component === firstComp.component);
      if (!peerComp) {
        presentOnAll = false;
        break;
      }
      matchedPeers.push({ entity: peer, comp: peerComp });
    }

    if (!presentOnAll) {
      continue;
    }

    const properties: SharedPropertyDiff[] = [];
    let mixedCount = 0;

    for (const firstProp of firstComp.properties) {
      const samples: EntityPropertySample[] = [
        {
          entityId: first.id,
          entityName: first.name,
          value: firstProp.value,
        },
      ];

      let allHaveProp = true;
      let isMixed = false;

      for (const { entity, comp } of matchedPeers) {
        const peerProp = comp.properties.find(
          (p) => p.key === firstProp.key && p.kind === firstProp.kind,
        );
        if (!peerProp) {
          allHaveProp = false;
          break;
        }
        samples.push({
          entityId: entity.id,
          entityName: entity.name,
          value: peerProp.value,
        });
        if (!arePropertyValuesEqual(firstProp.value, peerProp.value)) {
          isMixed = true;
        }
      }

      if (!allHaveProp) {
        continue;
      }

      if (isMixed) {
        mixedCount += 1;
      }

      properties.push({
        prop: firstProp,
        isMixed,
        samples,
      });
    }

    sharedComponents.push({
      component: firstComp.component,
      label: firstComp.label,
      properties,
      mixedCount,
    });
  }

  return sharedComponents;
}

export function formatPropertyValueSummary(
  kind: PropertyKind,
  value: PropertyValue,
  flags?: string[],
): string {
  switch (kind) {
    case 'bool':
      return value ? 'true' : 'false';
    case 'int':
      return String(Math.round(Number(value)));
    case 'float':
      return Number(value).toFixed(2);
    case 'vec3': {
      const [x, y, z] = value as [number, number, number];
      return `(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`;
    }
    case 'color3': {
      const [r, g, b] = value as [number, number, number];
      const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
      const hex =
        '#' +
        [toByte(r), toByte(g), toByte(b)]
          .map((c) => c.toString(16).padStart(2, '0'))
          .join('');
      return `${hex} (${r.toFixed(2)}, ${g.toFixed(2)}, ${b.toFixed(2)})`;
    }
    case 'enum':
    case 'string':
      return String(value) || '(empty)';
    case 'texture':
      return getTextureDisplayName(String(value));
    case 'bitmask': {
      const mask = Number(value);
      const hex = formatBitmaskHex(mask, flags?.length ?? 8);
      if (flags && flags.length > 0) {
        const active = getActiveFlagNames(mask, flags);
        return `${hex} [${active.length}/${flags.length}]`;
      }
      return hex;
    }
    case 'curve': {
      const pts = value as CurvePoint[];
      return `${pts.length} pts`;
    }
  }
}
