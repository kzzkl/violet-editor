import { createContext, useContext } from 'react';
import type { MaterialNodeParams } from '@/material/types';

export interface MaterialNodeContextValue {
  prunedNodeIds: ReadonlySet<string>;
  errorNodeIds: ReadonlySet<string>;
  onUpdateParams: (nodeId: string, patch: Partial<MaterialNodeParams>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDisconnectInput: (nodeId: string, handleId: string) => void;
}

const DEFAULT_CONTEXT: MaterialNodeContextValue = {
  prunedNodeIds: new Set<string>(),
  errorNodeIds: new Set<string>(),
  onUpdateParams: () => undefined,
  onDeleteNode: () => undefined,
  onDisconnectInput: () => undefined,
};

export const MaterialNodeContext = createContext<MaterialNodeContextValue>(DEFAULT_CONTEXT);

export function useMaterialNodeContext(): MaterialNodeContextValue {
  return useContext(MaterialNodeContext);
}
