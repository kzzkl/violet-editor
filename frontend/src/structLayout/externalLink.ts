import type { LayoutTarget, StructField } from './types';

export interface StructLayoutInspectPayload {
  structName: string;
  fields: StructField[];
  leftTarget?: LayoutTarget;
  rightTarget?: LayoutTarget;
}

type InspectListener = (payload: StructLayoutInspectPayload) => void;

const listeners = new Set<InspectListener>();
let pendingPayload: StructLayoutInspectPayload | null = null;

/**
 * Lightweight decoupling bridge allowing other panels (such as MaterialEditorPanel)
 * to push a material constant struct into an open or newly-mounted StructLayoutPanel.
 */
export function publishStructLayoutInspect(payload: StructLayoutInspectPayload): void {
  const cloned: StructLayoutInspectPayload = {
    ...payload,
    fields: payload.fields.map((field) => ({ ...field })),
  };
  pendingPayload = cloned;
  for (const listener of listeners) {
    listener(cloned);
  }
}

export function subscribeStructLayoutInspect(listener: InspectListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function consumePendingStructLayoutInspect(): StructLayoutInspectPayload | null {
  const payload = pendingPayload;
  pendingPayload = null;
  return payload;
}
