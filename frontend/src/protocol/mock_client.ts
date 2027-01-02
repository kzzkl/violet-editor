import type {
  ComponentSchema,
  EditorTransport,
  EntityTemplateKind,
  LogEntry,
  ProfilerFrame,
  PropertyDesc,
  PropertyValue,
  RdgGraphSnapshot,
  RendererKind,
  RendererState,
  SceneDeleteResult,
  SceneMutationResult,
  SceneNode,
} from './types';

function populateDefaultValues(props: PropertyDesc[]): PropertyDesc[] {
  return props.map((prop) => ({
    ...prop,
    defaultValue:
      prop.defaultValue !== undefined ? structuredClone(prop.defaultValue) : structuredClone(prop.value),
  }));
}

function withComponentDefaults(components: ComponentSchema[]): ComponentSchema[] {
  return components.map((comp) => ({
    ...comp,
    properties: populateDefaultValues(comp.properties),
  }));
}

function createTransformComponent(
  position: [number, number, number] = [0, 0, 0],
  rotation: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): ComponentSchema {
  return {
    component: 'transform_component',
    label: 'Transform',
    properties: populateDefaultValues([
      { key: 'position', label: 'Position', kind: 'vec3', value: position, step: 0.1 },
      { key: 'rotation', label: 'Rotation', kind: 'vec3', value: rotation, step: 0.5 },
      { key: 'scale', label: 'Scale', kind: 'vec3', value: scale, step: 0.05 },
    ]),
  };
}

function createMeshComponent(overrides?: {
  albedo?: [number, number, number];
  albedoMap?: string;
  normalMap?: string;
  metallic?: number;
  roughness?: number;
  renderLayers?: number;
}): ComponentSchema {
  return {
    component: 'mesh_component',
    label: 'Mesh & PBR Material',
    properties: populateDefaultValues([
      { key: 'static', label: 'Static Mesh', kind: 'bool', value: true },
      { key: 'clustered', label: 'Cluster LOD', kind: 'bool', value: true, readOnly: true },
      {
        key: 'albedo',
        label: 'Albedo',
        kind: 'color3',
        value: overrides?.albedo ?? [0.85, 0.82, 0.78],
      },
      {
        key: 'albedo_map',
        label: 'Albedo Map',
        kind: 'texture',
        value: overrides?.albedoMap ?? 'assets/textures/sponza_arch_albedo.ktx2',
      },
      {
        key: 'normal_map',
        label: 'Normal Map',
        kind: 'texture',
        value: overrides?.normalMap ?? 'assets/textures/sponza_arch_normal.ktx2',
      },
      {
        key: 'metallic',
        label: 'Metallic',
        kind: 'float',
        value: overrides?.metallic ?? 0.1,
        min: 0,
        max: 1,
        step: 0.01,
      },
      {
        key: 'roughness',
        label: 'Roughness',
        kind: 'float',
        value: overrides?.roughness ?? 0.65,
        min: 0,
        max: 1,
        step: 0.01,
      },
      {
        key: 'render_layers',
        label: 'Render Layers',
        kind: 'bitmask',
        flags: ['MainPass', 'ShadowCaster', 'Reflection', 'GI', 'Outline'],
        value: overrides?.renderLayers ?? 0b01111,
      },
    ]),
  };
}

function createLightComponent(overrides?: {
  type?: string;
  color?: [number, number, number];
  intensity?: number;
  castShadow?: boolean;
}): ComponentSchema {
  return {
    component: 'light_component',
    label: 'Directional Light',
    properties: populateDefaultValues([
      {
        key: 'type',
        label: 'Type',
        kind: 'enum',
        options: ['Directional', 'Point', 'Spot'],
        value: overrides?.type ?? 'Directional',
      },
      {
        key: 'color',
        label: 'Color',
        kind: 'color3',
        hdr: true,
        value: overrides?.color ?? [1.0, 0.96, 0.88],
      },
      {
        key: 'intensity',
        label: 'Intensity',
        kind: 'float',
        value: overrides?.intensity ?? 10.0,
        min: 0,
        max: 30,
        step: 0.1,
      },
      {
        key: 'cast_shadow',
        label: 'Cast Shadow',
        kind: 'bool',
        value: overrides?.castShadow ?? true,
      },
      {
        key: 'light_layers',
        label: 'Light Layers',
        kind: 'bitmask',
        flags: ['Default', 'Characters', 'Environment', 'Foliage'],
        value: 0b1111,
      },
      {
        key: 'falloff_curve',
        label: 'Falloff Curve',
        kind: 'curve',
        value: [
          [0, 1],
          [0.35, 0.72],
          [0.75, 0.2],
          [1, 0],
        ],
      },
    ]),
  };
}

function createCameraComponent(): ComponentSchema {
  return {
    component: 'camera_component',
    label: 'Camera',
    properties: populateDefaultValues([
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
      {
        key: 'culling_mask',
        label: 'Culling Mask',
        kind: 'bitmask',
        flags: ['Opaque', 'Transparent', 'Shadow', 'UI', 'Gizmo', 'Sky'],
        value: 0b101111,
      },
    ]),
  };
}

function createTemplateBlueprint(template: EntityTemplateKind): {
  defaultName: string;
  components: ComponentSchema[];
} {
  switch (template) {
    case 'mesh':
      return {
        defaultName: 'New Mesh',
        components: [createTransformComponent(), createMeshComponent({ albedoMap: '', normalMap: '' })],
      };
    case 'light':
      return {
        defaultName: 'New Light',
        components: [
          createTransformComponent([0, 6, 0], [-45, 30, 0]),
          createLightComponent({ type: 'Point', intensity: 5.0 }),
        ],
      };
    case 'camera':
      return {
        defaultName: 'New Camera',
        components: [createTransformComponent([0, 2, -6]), createCameraComponent()],
      };
    case 'empty':
    default:
      return {
        defaultName: 'New Entity',
        components: [createTransformComponent()],
      };
  }
}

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
      createTransformComponent([0, 2.4, -10.0], [-8.0, 0.0, 0.0], [1, 1, 1]),
      createCameraComponent(),
      ...withComponentDefaults([
        {
          component: 'first_person_control_component',
          label: 'First Person Controller',
          properties: [
            {
              key: 'move_speed',
              label: 'Move Speed',
              kind: 'float',
              value: 12.0,
              min: 0.5,
              max: 500,
              step: 0.5,
            },
          ],
        },
      ]),
    ],
    2: [
      ...withComponentDefaults([
        {
          component: 'transform_component',
          label: 'Transform',
          properties: [
            { key: 'position', label: 'Position', kind: 'vec3', value: [0, 50, 0], step: 0.5 },
            { key: 'rotation', label: 'Rotation', kind: 'vec3', value: [145, 145, 0], step: 1.0 },
          ],
        },
      ]),
      createLightComponent(),
      ...withComponentDefaults([
        {
          component: 'atmosphere_component',
          label: 'Atmosphere',
          properties: [
            { key: 'ground_color', label: 'Ground Albedo', kind: 'color3', value: [0.3, 0.3, 0.3] },
            {
              key: 'sky_lut',
              label: 'Sky LUT',
              kind: 'texture',
              value: 'assets/textures/sky_transmittance_lut.ktx2',
            },
          ],
        },
      ]),
    ],
    3: [
      createTransformComponent([0, 0, 0], [0, 0, 0], [1, 1, 1]),
      ...withComponentDefaults([
        {
          component: 'scene_component',
          label: 'Scene Asset',
          properties: [
            {
              key: 'source_asset',
              label: 'Source Asset',
              kind: 'string',
              value: 'assets/scenes/sponza.gltf',
              readOnly: true,
            },
            {
              key: 'streaming_enabled',
              label: 'Cluster Streaming',
              kind: 'bool',
              value: true,
            },
          ],
        },
      ]),
    ],
    4: [createTransformComponent(), createMeshComponent()],
    5: [
      createTransformComponent([4.2, 0, 1.5], [0, 90, 0], [1, 1, 1]),
      createMeshComponent({
        albedo: [0.72, 0.68, 0.61],
        albedoMap: 'assets/textures/sponza_lion_albedo.ktx2',
        normalMap: 'assets/textures/sponza_lion_normal.ktx2',
        metallic: 0.25,
        roughness: 0.48,
        renderLayers: 0b01111,
      }),
    ],
    6: [
      createTransformComponent([-2.5, 4.8, 0], [0, 0, 0], [1, 1, 1]),
      createMeshComponent({
        albedo: [0.65, 0.14, 0.16],
        albedoMap: 'assets/textures/sponza_fabric_albedo.ktx2',
        normalMap: '',
        metallic: 0.0,
        roughness: 0.88,
        renderLayers: 0b01011,
      }),
    ],
    7: [
      createTransformComponent([0, -0.05, 0], [0, 0, 0], [20, 1, 20]),
      createMeshComponent({
        albedo: [0.42, 0.41, 0.39],
        albedoMap: 'assets/textures/sponza_floor_albedo.ktx2',
        normalMap: 'assets/textures/sponza_floor_normal.ktx2',
        metallic: 0.05,
        roughness: 0.78,
        renderLayers: 0b01111,
      }),
    ],
  };
}

function createInitialRendererState(): RendererState {
  const state: RendererState = {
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
          {
            key: 'response_curve',
            label: 'Response Curve',
            kind: 'curve',
            value: [
              [0, 0],
              [0.4, 0.15],
              [0.75, 0.65],
              [1, 1],
            ],
          },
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
          {
            key: 'toe_shoulder_curve',
            label: 'Tone Curve',
            kind: 'curve',
            value: [
              [0, 0],
              [0.25, 0.18],
              [0.7, 0.85],
              [1, 1],
            ],
          },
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

  for (const feat of state.features) {
    feat.properties = populateDefaultValues(feat.properties);
  }
  return state;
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

function findNode(nodes: SceneNode[], targetId: number): SceneNode | null {
  for (const node of nodes) {
    if (node.id === targetId) return node;
    const found = findNode(node.children, targetId);
    if (found) return found;
  }
  return null;
}

function findNodeLocation(
  nodes: SceneNode[],
  targetId: number,
  parentId: number | null = null,
): { siblings: SceneNode[]; index: number; node: SceneNode; parentId: number | null } | null {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].id === targetId) {
      return { siblings: nodes, index: i, node: nodes[i], parentId };
    }
    const nested = findNodeLocation(nodes[i].children, targetId, nodes[i].id);
    if (nested) return nested;
  }
  return null;
}

function collectSubtreeIds(node: SceneNode, out: number[] = []): number[] {
  out.push(node.id);
  for (const child of node.children) {
    collectSubtreeIds(child, out);
  }
  return out;
}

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
  private nextEntityId = 8;
  private frameIndex = 1;
  private profilerEnabled = true;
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

      case 'scene.createEntity': {
        const rawTemplate = typeof params.template === 'string' ? params.template : 'empty';
        const template: EntityTemplateKind =
          rawTemplate === 'mesh' || rawTemplate === 'light' || rawTemplate === 'camera'
            ? rawTemplate
            : 'empty';
        const blueprint = createTemplateBlueprint(template);
        const requestedParentId =
          typeof params.parentId === 'number' ? params.parentId : null;
        const parentNode =
          requestedParentId !== null ? findNode(this.scene, requestedParentId) : null;
        const actualParentId = parentNode ? parentNode.id : null;
        const id = this.nextEntityId++;
        const customName =
          typeof params.name === 'string' && params.name.trim().length > 0
            ? params.name.trim()
            : `${blueprint.defaultName} #${id}`;

        const entity: SceneNode = {
          id,
          name: customName,
          parentId: actualParentId,
          components: blueprint.components.map((c) => c.component),
          children: [],
        };

        this.components[id] = blueprint.components;
        if (parentNode) {
          parentNode.children.push(entity);
        } else {
          this.scene.push(entity);
        }

        const snapshot = structuredClone(this.scene);
        this.emit('scene.changed', snapshot);
        this.pushLog('info', 'ecs', `Created entity #${id} '${customName}' (${template}).`);
        const result: SceneMutationResult = {
          entity: structuredClone(entity),
          scene: snapshot,
        };
        return result as TResult;
      }

      case 'scene.duplicateEntity': {
        const entityId = Number(params.entityId);
        const loc = findNodeLocation(this.scene, entityId);
        if (!loc) {
          throw new Error(`Cannot duplicate unknown entity #${entityId}`);
        }

        const cloneSubtree = (
          source: SceneNode,
          newParentId: number | null,
          isRootClone: boolean,
        ): SceneNode => {
          const newId = this.nextEntityId++;
          const sourceComps = this.components[source.id] ?? [createTransformComponent()];
          this.components[newId] = structuredClone(sourceComps);
          const cloned: SceneNode = {
            id: newId,
            name: isRootClone ? `${source.name} (Copy)` : source.name,
            parentId: newParentId,
            components: [...source.components],
            children: [],
          };
          cloned.children = source.children.map((child) => cloneSubtree(child, newId, false));
          return cloned;
        };

        const duplicated = cloneSubtree(loc.node, loc.parentId, true);
        loc.siblings.splice(loc.index + 1, 0, duplicated);

        const snapshot = structuredClone(this.scene);
        this.emit('scene.changed', snapshot);
        this.pushLog('info', 'ecs', `Duplicated entity #${entityId} -> #${duplicated.id} '${duplicated.name}'.`);
        const result: SceneMutationResult = {
          entity: structuredClone(duplicated),
          scene: snapshot,
        };
        return result as TResult;
      }

      case 'scene.deleteEntity': {
        const entityId = Number(params.entityId);
        const loc = findNodeLocation(this.scene, entityId);
        if (!loc) {
          throw new Error(`Cannot delete unknown entity #${entityId}`);
        }

        const deletedIds = collectSubtreeIds(loc.node);
        loc.siblings.splice(loc.index, 1);
        for (const id of deletedIds) {
          delete this.components[id];
        }

        const snapshot = structuredClone(this.scene);
        this.emit('scene.changed', snapshot);
        this.pushLog(
          'info',
          'ecs',
          `Deleted entity #${entityId} '${loc.node.name}' (${deletedIds.length} node${deletedIds.length === 1 ? '' : 's'}).`,
        );
        const result: SceneDeleteResult = {
          deletedIds,
          scene: snapshot,
        };
        return result as TResult;
      }

      case 'entity.inspect': {
        const entityId = Number(params.entityId);
        const fallback: ComponentSchema[] = [createTransformComponent()];
        return structuredClone(this.components[entityId] ?? fallback) as TResult;
      }

      case 'entity.setProperty': {
        const entityId = Number(params.entityId);
        const componentName = String(params.component);
        const key = String(params.key);
        const value = params.value as PropertyValue;
        if (!this.components[entityId]) {
          this.components[entityId] = [createTransformComponent()];
        }
        const list = this.components[entityId];
        const comp = list?.find((c) => c.component === componentName);
        const prop = comp?.properties.find((p) => p.key === key);
        if (prop) {
          prop.value = structuredClone(value);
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
          prop.value = structuredClone(value);
        }
        return structuredClone(this.rendererState) as TResult;
      }

      case 'renderer.getRdgGraph':
        return structuredClone(MOCK_RDG) as TResult;

      case 'profiler.subscribe': {
        if (typeof params.enabled === 'boolean') {
          this.profilerEnabled = params.enabled;
        } else {
          this.profilerEnabled = true;
        }
        return { ok: true, enabled: this.profilerEnabled } as TResult;
      }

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
      if (!this.profilerEnabled) {
        return;
      }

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
