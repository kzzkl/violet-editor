export type PropertyKind =
  | 'bool'
  | 'int'
  | 'float'
  | 'vec3'
  | 'color3'
  | 'enum'
  | 'string'
  | 'texture'
  | 'bitmask'
  | 'curve';

export type CurvePoint = [number, number];

export type PropertyValue =
  | boolean
  | number
  | string
  | [number, number, number]
  | CurvePoint[];

export interface PropertyDesc {
  key: string;
  label: string;
  kind: PropertyKind;
  value: PropertyValue;
  defaultValue?: PropertyValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  flags?: string[];
  hdr?: boolean;
  readOnly?: boolean;
}

export interface ComponentSchema {
  component: string;
  label: string;
  properties: PropertyDesc[];
}

export type EntityTemplateKind = 'empty' | 'mesh' | 'light' | 'camera';

export interface SceneNode {
  id: number;
  name: string;
  parentId: number | null;
  components: string[];
  children: SceneNode[];
}

export interface SceneMutationResult {
  entity: SceneNode;
  scene: SceneNode[];
}

export interface SceneDeleteResult {
  deletedIds: number[];
  scene: SceneNode[];
}

export type ViewportDebugMode =
  | 'final'
  | 'albedo'
  | 'normal'
  | 'roughness'
  | 'visibility'
  | 'vsm_pages'
  | 'gtao'
  | 'wireframe';

export interface ViewportRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export type RendererKind = 'deferred' | 'path_tracing';

export interface RenderFeatureSchema {
  id: string;
  label: string;
  category: 'shared' | 'rasterizer' | 'path_tracing';
  enabled: boolean;
  available: boolean;
  unavailableReason?: string;
  properties: PropertyDesc[];
}

export interface RendererState {
  activeRenderer: RendererKind;
  pathTracingAvailable: boolean;
  pathTracingUnavailableReason?: string;
  visibilityRendering: boolean;
  features: RenderFeatureSchema[];
}

export interface ProfilerNode {
  name: string;
  timeMs: number;
  children: ProfilerNode[];
}

export interface ProfilerFrame {
  frameIndex: number;
  frameTimeMs: number;
  fps: number;
  root: ProfilerNode;
}

export interface RdgPassNode {
  id: string;
  name: string;
  queue: 'graphics' | 'compute' | 'transfer';
  timeMs: number;
  reads: string[];
  writes: string[];
}

export interface RdgEdge {
  id: string;
  source: string;
  target: string;
  resource: string;
}

export interface RdgGraphSnapshot {
  passes: RdgPassNode[];
  edges: RdgEdge[];
}

export type LogLevel = 'trace' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  timestamp: string;
  level: LogLevel;
  tag: string;
  message: string;
}

export interface EditorTransport {
  readonly mode: 'live' | 'mock';
  connect(): Promise<void>;
  disconnect(): void;
  onStatusChange(cb: (connected: boolean) => void): () => void;
  onNotification(method: string, cb: (params: unknown) => void): () => void;
  request<TResult = unknown>(method: string, params?: Record<string, unknown>): Promise<TResult>;
}
