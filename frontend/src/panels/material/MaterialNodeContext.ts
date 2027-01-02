import { createContext, useContext } from 'react';
import type {
  MaterialConstantField,
  MaterialConstantFieldType,
  MaterialNodeParams,
} from '@/material/types';

export interface MaterialNodeContextValue {
  prunedNodeIds: ReadonlySet<string>;
  errorNodeIds: ReadonlySet<string>;
  connectedOutputKeys: ReadonlySet<string>;
  onUpdateParams: (nodeId: string, patch: Partial<MaterialNodeParams>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDisconnectInput: (nodeId: string, handleId: string) => void;
  onAddConstantField: (nodeId: string, fieldType?: MaterialConstantFieldType) => void;
  onUpdateConstantField: (
    nodeId: string,
    fieldId: string,
    patch: Partial<MaterialConstantField>,
  ) => void;
  onRemoveConstantField: (nodeId: string, fieldId: string) => void;
  onReorderConstantField: (nodeId: string, fromIndex: number, toIndex: number) => void;
}

const DEFAULT_CONTEXT: MaterialNodeContextValue = {
  prunedNodeIds: new Set<string>(),
  errorNodeIds: new Set<string>(),
  connectedOutputKeys: new Set<string>(),
  onUpdateParams: () => undefined,
  onDeleteNode: () => undefined,
  onDisconnectInput: () => undefined,
  onAddConstantField: () => undefined,
  onUpdateConstantField: () => undefined,
  onRemoveConstantField: () => undefined,
  onReorderConstantField: () => undefined,
};

export const MaterialNodeContext = createContext<MaterialNodeContextValue>(DEFAULT_CONTEXT);

export function useMaterialNodeContext(): MaterialNodeContextValue {
  return useContext(MaterialNodeContext);
}
