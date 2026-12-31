import type {
  CustomHlslInputDef,
  MaterialNode,
  MaterialNodeKind,
  MaterialNodeParams,
  NodeCategory,
  NumericSocketType,
  SocketDef,
  SocketType,
} from './types';

export const DEFAULT_CUSTOM_HLSL_INPUTS: ReadonlyArray<CustomHlslInputDef> = [
  { id: 'a', name: 'a', type: 'float3' },
  { id: 'b', name: 'b', type: 'float' },
  { id: 'c', name: 'c', type: 'float' },
  { id: 'd', name: 'd', type: 'float' },
];

function defaultNumericValue(type: NumericSocketType): SocketDef['defaultValue'] {
  switch (type) {
    case 'float':
      return 0;
    case 'float2':
      return [0, 0];
    case 'float3':
      return [0, 0, 0];
    case 'float4':
      return [0, 0, 0, 1];
  }
}

export interface NodeDefinition {
  kind: MaterialNodeKind;
  title: string;
  category: NodeCategory;
  description: string;
  inputs: SocketDef[];
  outputs: SocketDef[];
  defaultParams: () => MaterialNodeParams;
}

export const SOCKET_COLORS: Record<SocketType, string> = {
  float: '#94a3b8',
  float2: '#38bdf8',
  float3: '#34d399',
  float4: '#c084fc',
  texture2d: '#f59e0b',
};

export const CATEGORY_META: Record<NodeCategory, { label: string; accent: string }> = {
  output: { label: 'Master Output', accent: '#8b5cf6' },
  parameter: { label: 'Parameters', accent: '#f59e0b' },
  input: { label: 'Geometry & Scene', accent: '#38bdf8' },
  math: { label: 'Math', accent: '#34d399' },
  utility: { label: 'Utility', accent: '#ec4899' },
};

export function isNumericSocket(type: SocketType): type is NumericSocketType {
  return type !== 'texture2d';
}

export function numericDimension(type: NumericSocketType): 1 | 2 | 3 | 4 {
  switch (type) {
    case 'float':
      return 1;
    case 'float2':
      return 2;
    case 'float3':
      return 3;
    case 'float4':
      return 4;
  }
}

export function dimensionToNumericType(dim: 1 | 2 | 3 | 4): NumericSocketType {
  switch (dim) {
    case 1:
      return 'float';
    case 2:
      return 'float2';
    case 3:
      return 'float3';
    case 4:
      return 'float4';
  }
}

/**
 * Checks whether a source socket type can legally connect to a target socket type.
 * Numeric sockets can be implicitly broadcast/truncated by the compiler;
 * `texture2d` sockets only connect to `texture2d` sockets.
 */
export function canConnectSocketTypes(source: SocketType, target: SocketType): boolean {
  if (source === target) return true;
  return isNumericSocket(source) && isNumericSocket(target);
}

export const NODE_REGISTRY: Record<MaterialNodeKind, NodeDefinition> = {
  pbr_output: {
    kind: 'pbr_output',
    title: 'PBR Surface Output',
    category: 'output',
    description: 'Violet Engine PBR material master output (evaluate_surface / evaluate_varying).',
    inputs: [
      { id: 'albedo', label: 'Albedo', type: 'float3', defaultValue: [1, 1, 1] },
      { id: 'roughness', label: 'Roughness', type: 'float', defaultValue: 0.5 },
      { id: 'metallic', label: 'Metallic', type: 'float', defaultValue: 0.0 },
      { id: 'normal_ts', label: 'Normal (TS)', type: 'float3' },
      { id: 'normal_ws', label: 'Normal (WS)', type: 'float3' },
      { id: 'emissive', label: 'Emissive', type: 'float3', defaultValue: [0, 0, 0] },
      { id: 'opacity', label: 'Opacity', type: 'float', defaultValue: 1.0 },
      { id: 'world_position_offset', label: 'World Pos Offset', type: 'float3', defaultValue: [0, 0, 0] },
    ],
    outputs: [],
    defaultParams: () => ({}),
  },

  param_scalar: {
    kind: 'param_scalar',
    title: 'Scalar',
    category: 'parameter',
    description: 'Exposed float material constant parameter.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Value', type: 'float' }],
    defaultParams: () => ({ paramName: 'scalar_param', scalar: 0.5 }),
  },

  param_vec2: {
    kind: 'param_vec2',
    title: 'Vec2',
    category: 'parameter',
    description: 'Exposed float2 material constant parameter.',
    inputs: [],
    outputs: [{ id: 'out', label: 'XY', type: 'float2' }],
    defaultParams: () => ({ paramName: 'uv_tiling', vec2: [1.0, 1.0] }),
  },

  param_vec3: {
    kind: 'param_vec3',
    title: 'Vec3',
    category: 'parameter',
    description: 'Exposed float3 material constant parameter.',
    inputs: [],
    outputs: [{ id: 'out', label: 'XYZ', type: 'float3' }],
    defaultParams: () => ({ paramName: 'vec3_param', vec3: [0.0, 0.0, 0.0] }),
  },

  param_color3: {
    kind: 'param_color3',
    title: 'Color3',
    category: 'parameter',
    description: 'Exposed RGB color material constant parameter.',
    inputs: [],
    outputs: [{ id: 'out', label: 'RGB', type: 'float3' }],
    defaultParams: () => ({ paramName: 'base_color', color3: [0.85, 0.85, 0.88] }),
  },

  param_texture2d: {
    kind: 'param_texture2d',
    title: 'Texture2D',
    category: 'parameter',
    description: 'Bindless uint texture descriptor sampled via ResourceDescriptorHeap & context.sample_texture.',
    inputs: [{ id: 'uv', label: 'UV', type: 'float2' }],
    outputs: [
      { id: 'rgb', label: 'RGB', type: 'float3' },
      { id: 'rgba', label: 'RGBA', type: 'float4' },
      { id: 'a', label: 'A', type: 'float' },
      { id: 'tex', label: 'Tex', type: 'texture2d' },
    ],
    defaultParams: () => ({
      paramName: 'albedo_texture',
      sampler: 'linear_repeat',
      fallbackColor: [1.0, 1.0, 1.0, 1.0],
    }),
  },

  sample_texture2d: {
    kind: 'sample_texture2d',
    title: 'Sample Texture2D',
    category: 'utility',
    description: 'Samples a texture2d socket at a custom UV coordinate.',
    inputs: [
      { id: 'tex', label: 'Tex', type: 'texture2d' },
      { id: 'uv', label: 'UV', type: 'float2' },
    ],
    outputs: [
      { id: 'rgb', label: 'RGB', type: 'float3' },
      { id: 'rgba', label: 'RGBA', type: 'float4' },
      { id: 'a', label: 'A', type: 'float' },
    ],
    defaultParams: () => ({
      sampler: 'linear_repeat',
      fallbackColor: [1.0, 1.0, 1.0, 1.0],
    }),
  },

  input_uv: {
    kind: 'input_uv',
    title: 'UV',
    category: 'input',
    description: 'Interpolated mesh texture coordinates (varying.uv).',
    inputs: [],
    outputs: [{ id: 'out', label: 'UV', type: 'float2' }],
    defaultParams: () => ({}),
  },

  input_world_pos: {
    kind: 'input_world_pos',
    title: 'World Position',
    category: 'input',
    description: 'World-space surface position (varying.position_ws).',
    inputs: [],
    outputs: [{ id: 'out', label: 'XYZ', type: 'float3' }],
    defaultParams: () => ({}),
  },

  input_world_normal: {
    kind: 'input_world_normal',
    title: 'World Normal',
    category: 'input',
    description: 'Normalized world-space vertex normal (normalize(varying.normal_ws)).',
    inputs: [],
    outputs: [{ id: 'out', label: 'XYZ', type: 'float3' }],
    defaultParams: () => ({}),
  },

  input_view_dir: {
    kind: 'input_view_dir',
    title: 'View Dir',
    category: 'input',
    description: 'Normalized vector from surface toward camera (context.camera.position - varying.position_ws).',
    inputs: [],
    outputs: [{ id: 'out', label: 'XYZ', type: 'float3' }],
    defaultParams: () => ({}),
  },

  input_time: {
    kind: 'input_time',
    title: 'Time',
    category: 'input',
    description: 'Elapsed time in seconds (auto-exposes float time constant on the material struct).',
    inputs: [],
    outputs: [{ id: 'out', label: 'Seconds', type: 'float' }],
    defaultParams: () => ({}),
  },

  math_add: {
    kind: 'math_add',
    title: 'Add',
    category: 'math',
    description: 'Component-wise addition (A + B).',
    inputs: [
      { id: 'a', label: 'A', type: 'float', polymorphic: true, defaultValue: 0 },
      { id: 'b', label: 'B', type: 'float', polymorphic: true, defaultValue: 0 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ a: 0.0, b: 0.0 }),
  },

  math_sub: {
    kind: 'math_sub',
    title: 'Subtract',
    category: 'math',
    description: 'Component-wise subtraction (A - B).',
    inputs: [
      { id: 'a', label: 'A', type: 'float', polymorphic: true, defaultValue: 0 },
      { id: 'b', label: 'B', type: 'float', polymorphic: true, defaultValue: 0 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ a: 0.0, b: 0.0 }),
  },

  math_mul: {
    kind: 'math_mul',
    title: 'Multiply',
    category: 'math',
    description: 'Component-wise multiplication (A * B).',
    inputs: [
      { id: 'a', label: 'A', type: 'float', polymorphic: true, defaultValue: 1 },
      { id: 'b', label: 'B', type: 'float', polymorphic: true, defaultValue: 1 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ a: 1.0, b: 1.0 }),
  },

  math_div: {
    kind: 'math_div',
    title: 'Divide',
    category: 'math',
    description: 'Component-wise division (A / B).',
    inputs: [
      { id: 'a', label: 'A', type: 'float', polymorphic: true, defaultValue: 1 },
      { id: 'b', label: 'B', type: 'float', polymorphic: true, defaultValue: 1 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ a: 1.0, b: 1.0 }),
  },

  math_lerp: {
    kind: 'math_lerp',
    title: 'Lerp',
    category: 'math',
    description: 'Linear interpolation lerp(A, B, T).',
    inputs: [
      { id: 'a', label: 'A', type: 'float', polymorphic: true, defaultValue: 0 },
      { id: 'b', label: 'B', type: 'float', polymorphic: true, defaultValue: 1 },
      { id: 't', label: 'T', type: 'float', polymorphic: true, defaultValue: 0.5 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ a: 0.0, b: 1.0, t: 0.5 }),
  },

  math_clamp: {
    kind: 'math_clamp',
    title: 'Clamp',
    category: 'math',
    description: 'Clamps X between Min and Max.',
    inputs: [
      { id: 'x', label: 'X', type: 'float', polymorphic: true, defaultValue: 0 },
      { id: 'min', label: 'Min', type: 'float', polymorphic: true, defaultValue: 0 },
      { id: 'max', label: 'Max', type: 'float', polymorphic: true, defaultValue: 1 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ min: 0.0, max: 1.0 }),
  },

  math_saturate: {
    kind: 'math_saturate',
    title: 'Saturate',
    category: 'math',
    description: 'Clamps X to [0, 1].',
    inputs: [{ id: 'x', label: 'X', type: 'float', polymorphic: true, defaultValue: 0 }],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({}),
  },

  math_one_minus: {
    kind: 'math_one_minus',
    title: 'One Minus',
    category: 'math',
    description: 'Computes 1.0 - X.',
    inputs: [{ id: 'x', label: 'X', type: 'float', polymorphic: true, defaultValue: 0 }],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({}),
  },

  math_power: {
    kind: 'math_power',
    title: 'Power',
    category: 'math',
    description: 'Safe power pow(max(Base, 1e-5), Exp).',
    inputs: [
      { id: 'base', label: 'Base', type: 'float', polymorphic: true, defaultValue: 1 },
      { id: 'exp', label: 'Exp', type: 'float', polymorphic: true, defaultValue: 2 },
    ],
    outputs: [{ id: 'out', label: 'Out', type: 'float', polymorphic: true }],
    defaultParams: () => ({ power: 2.0 }),
  },

  math_dot: {
    kind: 'math_dot',
    title: 'Dot',
    category: 'math',
    description: 'Dot product dot(A, B) returning float.',
    inputs: [
      { id: 'a', label: 'A', type: 'float3', polymorphic: true, defaultValue: [0, 0, 1] },
      { id: 'b', label: 'B', type: 'float3', polymorphic: true, defaultValue: [0, 0, 1] },
    ],
    outputs: [{ id: 'out', label: 'Dot', type: 'float' }],
    defaultParams: () => ({}),
  },

  math_normalize: {
    kind: 'math_normalize',
    title: 'Normalize',
    category: 'math',
    description: 'Unit-length vector normalize(X).',
    inputs: [{ id: 'x', label: 'X', type: 'float3', polymorphic: true, defaultValue: [0, 1, 0] }],
    outputs: [{ id: 'out', label: 'Out', type: 'float3', polymorphic: true }],
    defaultParams: () => ({}),
  },

  util_split: {
    kind: 'util_split',
    title: 'Split / Swizzle',
    category: 'utility',
    description: 'Extracts vector channels (X, Y, Z, W, XY, XYZ, or custom swizzle).',
    inputs: [{ id: 'in', label: 'In', type: 'float4', polymorphic: true, defaultValue: [0, 0, 0, 1] }],
    outputs: [
      { id: 'x', label: 'X', type: 'float' },
      { id: 'y', label: 'Y', type: 'float' },
      { id: 'z', label: 'Z', type: 'float' },
      { id: 'w', label: 'W', type: 'float' },
      { id: 'xy', label: 'XY', type: 'float2' },
      { id: 'xyz', label: 'XYZ', type: 'float3' },
      { id: 'swizzle', label: 'Swizzle', type: 'float3', polymorphic: true },
    ],
    defaultParams: () => ({ swizzle: 'xyz' }),
  },

  util_combine: {
    kind: 'util_combine',
    title: 'Combine',
    category: 'utility',
    description: 'Combines scalar channels into float2, float3, or float4.',
    inputs: [
      { id: 'x', label: 'X', type: 'float', defaultValue: 0 },
      { id: 'y', label: 'Y', type: 'float', defaultValue: 0 },
      { id: 'z', label: 'Z', type: 'float', defaultValue: 0 },
      { id: 'w', label: 'W', type: 'float', defaultValue: 1 },
    ],
    outputs: [
      { id: 'xy', label: 'XY', type: 'float2' },
      { id: 'xyz', label: 'XYZ', type: 'float3' },
      { id: 'xyzw', label: 'XYZW', type: 'float4' },
    ],
    defaultParams: () => ({}),
  },

  util_fresnel: {
    kind: 'util_fresnel',
    title: 'Fresnel',
    category: 'utility',
    description: 'Schlick-style grazing angle term pow(1 - saturate(dot(N, V)), Power).',
    inputs: [
      { id: 'normal', label: 'Normal (WS)', type: 'float3' },
      { id: 'view_dir', label: 'View Dir', type: 'float3' },
      { id: 'power', label: 'Power', type: 'float', defaultValue: 5.0 },
    ],
    outputs: [{ id: 'out', label: 'Factor', type: 'float' }],
    defaultParams: () => ({ power: 5.0 }),
  },

  util_normal_unpack: {
    kind: 'util_normal_unpack',
    title: 'Normal Unpack',
    category: 'utility',
    description: 'Unpacks [0,1] tangent-space normal map with adjustable strength.',
    inputs: [
      { id: 'packed', label: 'Packed RGB', type: 'float3', defaultValue: [0.5, 0.5, 1.0] },
      { id: 'strength', label: 'Strength', type: 'float', defaultValue: 1.0 },
    ],
    outputs: [{ id: 'out', label: 'Normal (TS)', type: 'float3' }],
    defaultParams: () => ({ strength: 1.0 }),
  },

  custom_hlsl: {
    kind: 'custom_hlsl',
    title: 'Custom HLSL',
    category: 'utility',
    description:
      'Inline custom HLSL expression or function body with configurable input pins (a, b, c, d) and output type.',
    inputs: DEFAULT_CUSTOM_HLSL_INPUTS.map((pin) => ({
      id: pin.id,
      label: pin.name,
      type: pin.type,
      defaultValue: defaultNumericValue(pin.type),
    })),
    outputs: [{ id: 'out', label: 'Out', type: 'float3' }],
    defaultParams: () => ({
      customFnName: 'custom_expr',
      customOutputType: 'float3',
      customInputs: DEFAULT_CUSTOM_HLSL_INPUTS.map((pin) => ({ ...pin })),
      customCode: 'a * b',
    }),
  },
};

export const NODE_CATALOG: NodeDefinition[] = Object.values(NODE_REGISTRY);

export function getNodeDefinition(kind: MaterialNodeKind): NodeDefinition {
  return NODE_REGISTRY[kind];
}

export function getEffectiveCustomInputs(params: MaterialNodeParams): CustomHlslInputDef[] {
  if (params.customInputs && params.customInputs.length > 0) {
    return params.customInputs;
  }
  return DEFAULT_CUSTOM_HLSL_INPUTS.map((pin) => ({ ...pin }));
}

export function getNodeInputs(node: Pick<MaterialNode, 'kind' | 'params'>): SocketDef[] {
  if (node.kind !== 'custom_hlsl') {
    return NODE_REGISTRY[node.kind].inputs;
  }
  return getEffectiveCustomInputs(node.params).map((pin) => ({
    id: pin.id,
    label: pin.name.trim() || pin.id,
    type: pin.type,
    defaultValue: defaultNumericValue(pin.type),
  }));
}

export function getNodeOutputs(node: Pick<MaterialNode, 'kind' | 'params'>): SocketDef[] {
  if (node.kind !== 'custom_hlsl') {
    return NODE_REGISTRY[node.kind].outputs;
  }
  const outType: NumericSocketType = node.params.customOutputType ?? 'float3';
  return [{ id: 'out', label: 'Out', type: outType }];
}

export function createMaterialNode(
  kind: MaterialNodeKind,
  id: string,
  position: { x: number; y: number },
  paramOverrides?: Partial<MaterialNodeParams>,
): MaterialNode {
  const def = NODE_REGISTRY[kind];
  const baseParams = def.defaultParams();
  return {
    id,
    kind,
    position,
    params: {
      ...baseParams,
      ...paramOverrides,
      ...(paramOverrides?.customInputs
        ? { customInputs: paramOverrides.customInputs.map((pin) => ({ ...pin })) }
        : {}),
    },
  };
}
