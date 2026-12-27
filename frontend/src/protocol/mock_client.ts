import type {
  ComponentSchema,
  EditorTransport,
  LogEntry,
  ProfilerFrame,
  PropertyValue,
  RdgGraphSnapshot,
  RendererKind,
  RendererState,
  SceneNode,
} from './types';

function createInitialScene(): SceneNode[] {
  return [
    {
      id: 1,
      name: 'Main Camera',
      parentId: null,
      components: ['transform_component', 'camera_component', 'first_person_control_component'],
      children: [],
    },
    {
      id: 2,
      name: 'Sky & Sun',
      parentId: null,
      components: ['transform_component', 'light_component', 'atmosphere_component'],
      children: [],
    },
    {
      id: 3,
      name: 'Scene Root (Sponza)',
      parentId: null,
      components: ['transform_component', 'scene_component'],
      children: [
        {
          id: 4,
          name: 'Atrium Arches',
          parentId: 3,
          components: ['transform_component', 'mesh_component'],
          children: [],
        },
        {
          id: 5,
          name: 'Lion Head Fountains',
          parentId: 3,
          components: ['transform_component', 'mesh_component'],
          children: [],
        },
        {
          id: 6,
          name: 'Hanging Banners',
          parentId: 3,
          components: ['transform_component', 'mesh_component'],
          children: [],
        },
      ],
    },
    {
      id: 7,
      name: 'Ground Plane',
      parentId: null,
      components: ['transform_component', 'mesh_component'],
      children: [],
    },
  ];
}

function createInitialComponents(): Record<number, ComponentSchema[]> {
  return {
    1: [
      {
        component: 'transform_component',
        label: 'Transform',
        properties: [
          { key: 'position', label: 'Position', kind: 'vec3', value: [0, 2.4, -10.0], step: 0.1 },
          { key: 'rotation', label: 'Rotation', kind: 'vec3', value: [-8.0, 0.0, 0.0], step: 0.5 },
          { key: 'scale', label: 'Scale', kind: 'vec3', value: [1, 1, 1], step: 0.05 },
        ],
      },
      {
        component: 'camera_component',
        label: 'Camera',
        properties: [
          {
            key: 'type',
            label: 'Projection',
            kind: 'enum',
            options: ['Perspective', 'Orthographic'],
            value: 'Perspective',
          },
          { key: 'fov', label: 'FOV (deg)', kind: 'float', value: 50, min: 15, max: 120, step: 0.5 },
          { key: 'near_z', label: 'Near Z', kind: 'float', value: 0.1, min: 0.01, max: 10, step: 0.01 },
          {
            key: 'background',
            label: 'Background',
            kind: 'enum',
            options: ['Atmosphere', 'Skybox'],
            value: 'Atmosphere',
          },
        ],
      },
      {
        component: 'first_person_control_component',
        label: 'First Person Controller',
        properties: [
          { key: 'move_speed', label: 'Move Speed', kind: 'float', value: 12.0, min: 0.5, max: 500, step: 0.5 },
        ],
      },
    ],
    2: [
      {
        component: 'transform_component',
        label: 'Transform',
        properties: [
          { key: 'position', label: 'Position', kind: 'vec3', value: [0, 50, 0], step: 0.5 },
          { key: 'rotation', label: 'Rotation', kind: 'vec3', value: [145, 145, 0], step: 1.0 },
        ],
      },
      {
        component: 'light_component',
        label: 'Directional Light',
        properties: [
          {
            key: 'type',
            label: 'Type',
            kind: 'enum',
            options: ['Directional', 'Point', 'Spot'],
            value: 'Directional',
          },
          { key: 'color', label: 'Color', kind: 'color3', hdr: true, value: [1.0, 0.96, 0.88] },
          { key: 'intensity', label: 'Intensity', kind: 'float', value: 10.0, min: 0, max: 30, step: 0.1 },
          { key: 'cast_shadow', label: 'Cast Shadow', kind: 'bool', value: true },
        ],
      },
      {
        component: 'atmosphere_component',
        label: 'Atmosphere',
        properties: [
          { key: 'ground_color', label: 'Ground Albedo', kind: 'color3', value: [0.3, 0.3, 0.3] },
        ],
      },
    ],
    4: [
      {
        component: 'transform_component',
        label: 'Transform',
        properties: [
          { key: 'position', label: 'Position', kind: 'vec3', value: [0, 0, 0], step: 0.1 },
          { key: 'rotation', label: 'Rotation', kind: 'vec3', value: [0, 0, 0], step: 0.5 },
          { key: 'scale', label: 'Scale', kind: 'vec3', value: [1, 1, 1], step: 0.05 },
        ],
      },
      {
        component: 'mesh_component',
        label: 'Mesh & PBR Material',
        properties: [
          { key: 'static', label: 'Static Mesh', kind: 'bool', value: true },
          { key: 'clustered', label: 'Cluster LOD', kind: 'bool', value: true, readOnly: true },
          { key: 'albedo', label: 'Albedo', kind: 'color3', value: [0.85, 0.82, 0.78] },
          { key: 'metallic', label: 'Metallic', kind: 'float', value: 0.1, min: 0, max: 1, step: 0.01 },
          { key: 'roughness', label: 'Roughness', kind: 'float', value: 0.65, min: 0, max: 1, step: 0.01 },
        ],
      },
    ],
  };
}

function createInitialRendererState(): RendererState {
  return {
    activeRenderer: 'deferred',
    pathTracingAvailable: true,
    visibilityRendering: true,
    features: [
      {
        id: 'atmosphere',
        label: 'Atmosphere',
        category: 'shared',
        enabled: true,
        available: true,
        properties: [
          { key: 'enable_multi_scattering', label: 'Multi Scattering', kind: 'bool', value: true },
          { key: 'enable_shadow', label: 'Atmosphere Shadow', kind: 'bool', value: true },
        ],
      },
      {
        id: 'eye_adaptation',
        label: 'Eye Adaptation',
        category: 'shared',
        enabled: true,
        available: true,
        properties: [
          { key: 'exposure_bias', label: 'Exposure Bias', kind: 'float', value: 1.0, min: 0, max: 2, step: 0.05 },
          { key: 'min_ev', label: 'Min EV', kind: 'float', value: -4.0, min: -10, max: 0, step: 0.1 },
          { key: 'max_ev', label: 'Max EV', kind: 'float', value: 4.0, min: 0, max: 10, step: 0.1 },
        ],
      },
      {
        id: 'bloom',
        label: 'Bloom',
        category: 'shared',
        enabled: true,
        available: true,
        properties: [
          { key: 'threshold', label: 'Threshold', kind: 'float', value: 1.0, min: 0, max: 2, step: 0.05 },
          { key: 'intensity', label: 'Intensity', kind: 'float', value: 0.35, min: 0, max: 2, step: 0.02 },
          { key: 'radius', label: 'Radius', kind: 'float', value: 0.65, min: 0.2, max: 1, step: 0.02 },
        ],
      },
      {
        id: 'tone_mapping',
        label: 'Tone Mapping',
        category: 'shared',
        enabled: true,
        available: true,
        properties: [
          {
            key: 'mode',
            label: 'Operator',
            kind: 'enum',
            options: ['AgX', 'AgX Punchy', 'ACES', 'Khronos PBR Neutral'],
            value: 'AgX',
          },
          { key: 'dithering', label: 'Dithering', kind: 'bool', value: true },
        ],
      },
      {
        id: 'shadow',
        label: 'Virtual Shadow Maps (VSM)',
        category: 'rasterizer',
        enabled: true,
        available: true,
        properties: [
          { key: 'sample_mode', label: 'Sample Mode', kind: 'enum', options: ['None', 'PCF'], value: 'PCF' },
          { key: 'sample_radius', label: 'Sample Radius', kind: 'float', value: 0.45, min: 0, max: 1, step: 0.02 },
          { key: 'render_page_budget', label: 'Page Budget', kind: 'int', value: 24, min: 0, max: 64, step: 1 },
          { key: 'render_coarse_page', label: 'Render Coarse Page', kind: 'bool', value: true },
        ],
      },
      {
        id: 'gtao',
        label: 'GTAO',
        category: 'rasterizer',
        enabled: true,
        available: true,
        properties: [
          { key: 'slice_count', label: 'Slice Count', kind: 'int', value: 3, min: 1, max: 5, step: 1 },
          { key: 'step_count', label: 'Step Count', kind: 'int', value: 3, min: 1, max: 5, step: 1 },
          { key: 'radius', label: 'Radius', kind: 'float', value: 1.5, min: 0, max: 10, step: 0.1 },
          { key: 'falloff', label: 'Falloff', kind: 'float', value: 0.6, min: 0.1, max: 1, step: 0.05 },
        ],
      },
      {
        id: 'ssgi',
        label: 'SSGI',
        category: 'rasterizer',
        enabled: false,
        available: true,
        properties: [
          { key: 'sample_count', label: 'Samples', kind: 'int', value: 4, min: 1, max: 16, step: 1 },
          { key: 'thickness', label: 'Thickness', kind: 'float', value: 0.25, min: 0, max: 1, step: 0.02 },
          { key: 'bilateral_denoise', label: 'Bilateral Denoise', kind: 'bool', value: true },
        ],
      },
      {
        id: 'taa',
        label: 'Temporal AA (TAA)',
        category: 'rasterizer',
        enabled: true,
        available: true,
        properties: [],
      },
    ],
  };
}

const MOCK_RDG: RdgGraphSnapshot = {
  passes: [
    { id: 'cull', name: 'GPU Instance & Cluster Cull', queue: 'compute', timeMs: 0.42, reads: ['SceneBuffer', 'HiZPrev'], writes: ['VisibleClusters'] },
    { id: 'vis', name: 'Visibility Buffer Pass', queue: 'graphics', timeMs: 1.18, reads: ['VisibleClusters'], writes: ['VisibilityTex', 'Depth'] },
    { id: 'hzb', name: 'HZB Build', queue: 'compute', timeMs: 0.28, reads: ['Depth'], writes: ['HiZ'] },
    { id: 'vsm', name: 'VSM Page Render', queue: 'graphics', timeMs: 1.45, reads: ['Depth', 'VisibleClusters'], writes: ['VsmPhysicalPages'] },
    { id: 'gtao', name: 'GTAO Compute', queue: 'compute', timeMs: 0.64, reads: ['Depth', 'VisibilityTex'], writes: ['AoTex'] },
    { id: 'shading', name: 'Deferred Material Shading', queue: 'compute', timeMs: 1.32, reads: ['VisibilityTex', 'VsmPhysicalPages', 'AoTex'], writes: ['HdrColor'] },
    { id: 'taa', name: 'TAA Resolve', queue: 'compute', timeMs: 0.51, reads: ['HdrColor', 'Depth'], writes: ['ResolvedHdr'] },
    { id: 'post', name: 'Bloom + Eye Adaptation + AgX', queue: 'compute', timeMs: 0.48, reads: ['ResolvedHdr'], writes: ['ViewportFinal'] },
    { id: 'comp', name: 'Editor CEF Composite', queue: 'graphics', timeMs: 0.14, reads: ['ViewportFinal', 'CefUiTexture'], writes: ['Swapchain'] },
  ],
  edges: [
    { id: 'e1', source: 'cull', target: 'vis', resource: 'VisibleClusters' },
    { id: 'e2', source: 'vis', target: 'hzb', resource: 'Depth' },
    { id: 'e3', source: 'vis', target: 'vsm', resource: 'Depth' },
    { id: 'e4', source: 'vis', target: 'gtao', resource: 'Depth + Vis' },
    { id: 'e5', source: 'vsm', target: 'shading', resource: 'VsmPhysicalPages' },
    { id: 'e6', source: 'gtao', target: 'shading', resource: 'AoTex' },
    { id: 'e7', source: 'vis', target: 'shading', resource: 'VisibilityTex' },
    { id: 'e8', source: 'shading', target: 'taa', resource: 'HdrColor' },
    { id: 'e9', source: 'taa', target: 'post', resource: 'ResolvedHdr' },
    { id: 'e10', source: 'post', target: 'comp', resource: 'ViewportFinal' },
  ],
};

export class MockTransport implements EditorTransport {
  readonly mode = 'mock' as const;

  private scene = createInitialScene();
  private components = createInitialComponents();
  private rendererState = createInitialRendererState();
  private logs: LogEntry[] = [
    { id: 1, timestamp: '12:00:01.102', level: 'info', tag: 'engine', message: 'Violet Engine initialized (Vulkan 1.3, Bindless + Mesh/Cluster Pipeline).' },
    { id: 2, timestamp: '12:00:01.384', level: 'info', tag: 'editor/cef', message: 'Running in Mock Mode — connect to native ws://127.0.0.1:9420 for live Vulkan engine.' },
    { id: 3, timestamp: '12:00:01.640', level: 'info', tag: 'rhi', message: 'Created offscreen viewport texture main (1280x720, R16G16B16A16_FLOAT).' },
    { id: 4, timestamp: '12:00:02.011', level: 'warn', tag: 'vsm', message: 'Virtual Shadow Map page cache pressure at 72% (24 pages rendered this frame).' },
  ];
  private nextLogId = 5;
  private frameIndex = 1;
  private profilerTimer: number | null = null;
  private statusListeners = new Set<(connected: boolean) => void>();
  private notificationListeners = new Map<string, Set<(params: unknown) => void>>();

  async connect(): Promise<void> {
    this.statusListeners.forEach((cb) => cb(true));
    this.startProfilerSimulation();
  }

  disconnect(): void {
    if (this.profilerTimer !== null) {
      window.clearInterval(this.profilerTimer);
      this.profilerTimer = null;
    }
    this.statusListeners.forEach((cb) => cb(false));
  }

  onStatusChange(cb: (connected: boolean) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  onNotification(method: string, cb: (params: unknown) => void): () => void {
    let set = this.notificationListeners.get(method);
    if (!set) {
      set = new Set();
      this.notificationListeners.set(method, set);
    }
    set.add(cb);
    return () => set?.delete(cb);
  }

  async request<TResult = unknown>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<TResult> {
    switch (method) {
      case 'scene.getHierarchy':
        return structuredClone(this.scene) as TResult;

      case 'entity.inspect': {
        const entityId = Number(params.entityId);
        const fallback: ComponentSchema[] = [
          {
            component: 'transform_component',
            label: 'Transform',
            properties: [
              { key: 'position', label: 'Position', kind: 'vec3', value: [0, 0, 0], step: 0.1 },
              { key: 'rotation', label: 'Rotation', kind: 'vec3', value: [0, 0, 0], step: 0.5 },
              { key: 'scale', label: 'Scale', kind: 'vec3', value: [1, 1, 1], step: 0.05 },
            ],
          },
        ];
        return structuredClone(this.components[entityId] ?? fallback) as TResult;
      }

      case 'entity.setProperty': {
        const entityId = Number(params.entityId);
        const componentName = String(params.component);
        const key = String(params.key);
        const value = params.value as PropertyValue;
        const list = this.components[entityId];
        const comp = list?.find((c) => c.component === componentName);
        const prop = comp?.properties.find((p) => p.key === key);
        if (prop) {
          prop.value = value;
          this.pushLog('trace', 'ecs', `Entity #${entityId}.${componentName}.${key} = ${JSON.stringify(value)}`);
        }
        return { ok: true } as TResult;
      }

      case 'renderer.getState':
        return structuredClone(this.rendererState) as TResult;

      case 'renderer.setActiveRenderer': {
        const renderer = String(params.renderer) as RendererKind;
        this.rendererState.activeRenderer = renderer;
        this.pushLog('info', 'renderer', `Switched active renderer to ${renderer}.`);
        return structuredClone(this.rendererState) as TResult;
      }

      case 'renderer.setVisibilityRendering': {
        this.rendererState.visibilityRendering = Boolean(params.enabled);
        return structuredClone(this.rendererState) as TResult;
      }

      case 'renderer.setFeatureEnabled': {
        const id = String(params.featureId);
        const enabled = Boolean(params.enabled);
        const feat = this.rendererState.features.find((f) => f.id === id);
        if (feat) {
          feat.enabled = enabled;
          this.pushLog('info', 'renderer', `Feature '${feat.label}' ${enabled ? 'enabled' : 'disabled'}.`);
        }
        return structuredClone(this.rendererState) as TResult;
      }

      case 'renderer.setFeatureParam': {
        const id = String(params.featureId);
        const key = String(params.key);
        const value = params.value as PropertyValue;
        const feat = this.rendererState.features.find((f) => f.id === id);
        const prop = feat?.properties.find((p) => p.key === key);
        if (prop) {
          prop.value = value;
        }
        return structuredClone(this.rendererState) as TResult;
      }

      case 'renderer.getRdgGraph':
        return structuredClone(MOCK_RDG) as TResult;

      case 'log.subscribe':
        return structuredClone(this.logs) as TResult;

      case 'viewport.syncRects':
      case 'viewport.setDebugMode':
      case 'entity.select':
      case 'editor.undo':
      case 'editor.redo':
      case 'editor.setUiPointerCapture':
        return { ok: true } as TResult;

      default:
        return { ok: false } as TResult;
    }
  }

  private pushLog(level: LogEntry['level'], tag: string, message: string): void {
    const now = new Date();
    const timestamp = now.toTimeString().slice(0, 8) + '.' + String(now.getMilliseconds()).padStart(3, '0');
    const entry: LogEntry = { id: this.nextLogId++, timestamp, level, tag, message };
    this.logs.push(entry);
    this.emit('log.batch', [entry]);
  }

  private startProfilerSimulation(): void {
    if (this.profilerTimer !== null) {
      return;
    }

    this.profilerTimer = window.setInterval(() => {
      const jitter = (base: number, amp = 0.08) =>
        Number((base * (1 + (Math.random() - 0.5) * amp)).toFixed(2));

      const isPt = this.rendererState.activeRenderer === 'path_tracing';
      const cull = jitter(0.42);
      const vis = jitter(1.18);
      const hzb = jitter(0.28);
      const vsm = this.rendererState.features.find((f) => f.id === 'shadow')?.enabled ? jitter(1.45) : 0.02;
      const gtao = this.rendererState.features.find((f) => f.id === 'gtao')?.enabled ? jitter(0.64) : 0.0;
      const ssgi = this.rendererState.features.find((f) => f.id === 'ssgi')?.enabled ? jitter(1.85) : 0.0;
      const shading = jitter(isPt ? 6.8 : 1.32);
      const taa = this.rendererState.features.find((f) => f.id === 'taa')?.enabled ? jitter(0.51) : 0.0;
      const post = jitter(0.48);
      const composite = jitter(0.14);

      const children = isPt
        ? [
            { name: 'TLAS Update', timeMs: jitter(0.35), children: [] },
            { name: 'Path Tracing Dispatch', timeMs: shading, children: [] },
            { name: 'Post Process (Bloom + AgX)', timeMs: post, children: [] },
            { name: 'Editor CEF Composite', timeMs: composite, children: [] },
          ]
        : [
            {
              name: 'Geometry & Culling',
              timeMs: Number((cull + vis + hzb).toFixed(2)),
              children: [
                { name: 'Instance & Cluster Cull', timeMs: cull, children: [] },
                { name: 'Visibility Buffer', timeMs: vis, children: [] },
                { name: 'HZB Build', timeMs: hzb, children: [] },
              ],
            },
            { name: 'Virtual Shadow Maps', timeMs: vsm, children: [] },
            {
              name: 'Lighting & GI',
              timeMs: Number((gtao + ssgi + shading).toFixed(2)),
              children: [
                { name: 'GTAO', timeMs: gtao, children: [] },
                { name: 'SSGI', timeMs: ssgi, children: [] },
                { name: 'Deferred Material Shading', timeMs: shading, children: [] },
              ],
            },
            { name: 'TAA Resolve', timeMs: taa, children: [] },
            { name: 'Post Process (Bloom + AgX)', timeMs: post, children: [] },
            { name: 'Editor CEF Composite', timeMs: composite, children: [] },
          ];

      const total = Number(children.reduce((acc, c) => acc + c.timeMs, 0).toFixed(2));
      const frame: ProfilerFrame = {
        frameIndex: this.frameIndex++,
        frameTimeMs: total,
        fps: Number((1000 / Math.max(total, 0.1)).toFixed(1)),
        root: {
          name: 'GPU Frame',
          timeMs: total,
          children,
        },
      };

      this.emit('profiler.frame', frame);
    }, 100);
  }

  private emit(method: string, params: unknown): void {
    this.notificationListeners.get(method)?.forEach((cb) => cb(params));
  }
}
