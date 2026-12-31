import { createContext, useContext } from 'react';
import type { RdgColorMode, RdgHighlightState } from '@/rdg/analysis';
import type { RdgLayoutResult } from '@/rdg/layout';

export interface RdgGraphContextValue {
  colorMode: RdgColorMode;
  layout: RdgLayoutResult;
  highlight: RdgHighlightState;
  criticalPathSet: ReadonlySet<string>;
}

const EMPTY_LAYOUT: RdgLayoutResult = {
  nodes: {},
  layers: [],
  topologicalOrder: [],
  layerCount: 0,
  totalTimeMs: 0,
  maxPassTimeMs: 0,
  criticalPathPassIds: [],
  criticalPathEdgeIds: [],
  criticalPathTimeMs: 0,
  hasCycles: false,
  brokenEdgeIds: [],
};

const EMPTY_HIGHLIGHT: RdgHighlightState = {
  active: false,
  highlightedPassIds: new Set<string>(),
  upstreamPassIds: new Set<string>(),
  downstreamPassIds: new Set<string>(),
  producerPassIds: new Set<string>(),
  consumerPassIds: new Set<string>(),
  highlightedEdgeIds: new Set<string>(),
  selectedPassId: null,
  selectedEdgeId: null,
  selectedResource: null,
  matchedResources: [],
};

export const RdgGraphContext = createContext<RdgGraphContextValue>({
  colorMode: 'queue',
  layout: EMPTY_LAYOUT,
  highlight: EMPTY_HIGHLIGHT,
  criticalPathSet: new Set<string>(),
});

export function useRdgGraphContext(): RdgGraphContextValue {
  return useContext(RdgGraphContext);
}
