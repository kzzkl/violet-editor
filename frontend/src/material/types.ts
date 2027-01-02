export type SocketType = 'float' | 'float2' | 'float3' | 'float4' | 'uint' | 'texture2d';

export type NumericSocketType = Exclude<SocketType, 'texture2d' | 'uint'>;

export type NodeCategory = 'output' | 'parameter' | 'input' | 'math' | 'utility';

export type MaterialNodeKind =
  | 'material_constant'
  | 'pbr_output'
  | 'param_scalar'
  | 'param_vec2'
  | 'param_vec3'
  | 'param_color3'
  | 'param_uint'
  | 'param_texture2d'
  | 'bindless_texture2d'
  | 'sample_texture2d'
  | 'input_uv'
  | 'input_world_pos'
  | 'input_world_normal'
  | 'input_view_dir'
  | 'input_time'
  | 'math_add'
  | 'math_sub'
  | 'math_mul'
  | 'math_div'
  | 'math_lerp'
  | 'math_clamp'
  | 'math_saturate'
  | 'math_one_minus'
  | 'math_power'
  | 'math_dot'
  | 'math_normalize'
  | 'util_split'
  | 'util_combine'
  | 'util_fresnel'
  | 'util_normal_unpack'
  | 'custom_hlsl';

export type CustomHlslPinId = 'a' | 'b' | 'c' | 'd';

export interface CustomHlslInputDef {
  id: CustomHlslPinId;
  name: string;
  type: NumericSocketType;
}

export type MaterialConstantFieldType =
  | 'float'
  | 'float2'
  | 'float3'
  | 'float4'
  | 'color3'
  | 'uint';

export interface MaterialConstantField {
  id: string;
  name: string;
  type: MaterialConstantFieldType;
  scalar?: number;
  uintValue?: number;
  vec2?: [number, number];
  vec3?: [number, number, number];
  vec4?: [number, number, number, number];
  color3?: [number, number, number];
  fallbackColor?: [number, number, number, number];
}

export type SamplerPreset =
  | 'linear_repeat'
  | 'linear_clamp'
  | 'point_repeat'
  | 'point_clamp';

export type CodegenMode = 'full_hlsli' | 'surface_only' | 'cpp_header';

export interface SocketDef {
  id: string;
  label: string;
  type: SocketType;
  /**
   * When true, numeric sockets adapt dynamically to connected upstream types
   * (e.g. Add/Mul/Lerp propagate the widest numeric vector dimension).
   */
  polymorphic?: boolean;
  defaultValue?: number | [number, number] | [number, number, number] | [number, number, number, number];
}

export interface MaterialNodeParams {
  /** Exposed constant name in HLSL/C++ for parameter nodes. */
  paramName?: string;
  scalar?: number;
  uintValue?: number;
  vec2?: [number, number];
  vec3?: [number, number, number];
  color3?: [number, number, number];
  sampler?: SamplerPreset;
  /** Fallback RGBA when a bindless texture index is 0. */
  fallbackColor?: [number, number, number, number];
  /** Optional default scalar inputs when sockets are unconnected. */
  a?: number;
  b?: number;
  t?: number;
  min?: number;
  max?: number;
  power?: number;
  strength?: number;
  swizzle?: string;
  /** Custom HLSL expression node configuration. */
  customFnName?: string;
  customCode?: string;
  customGlslCode?: string;
  customOutputType?: NumericSocketType;
  customInputs?: CustomHlslInputDef[];
  /** Unified Material Constant node field definitions (ComfyUI-style struct inputs). */
  constantFields?: MaterialConstantField[];
}

export interface MaterialNode {
  id: string;
  kind: MaterialNodeKind;
  position: { x: number; y: number };
  label?: string;
  params: MaterialNodeParams;
}

export interface MaterialEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface MaterialGraph {
  materialName: string;
  nodes: MaterialNode[];
  edges: MaterialEdge[];
}

export interface CompileDiagnostic {
  severity: 'error' | 'warning';
  code:
    | 'MISSING_OUTPUT'
    | 'MULTIPLE_OUTPUTS'
    | 'CYCLE_DETECTED'
    | 'TYPE_MISMATCH'
    | 'INVALID_EDGE'
    | 'DUPLICATE_PARAM_NAME'
    | 'BOTH_NORMALS_CONNECTED'
    | 'INVALID_SWIZZLE'
    | 'INVALID_CUSTOM_HLSL'
    | 'DUPLICATE_CUSTOM_FN_NAME';
  message: string;
  nodeIds?: string[];
  edgeId?: string;
}

export interface ConstantFieldLayout {
  name: string;
  nodeId: string;
  hlslType: 'float' | 'float2' | 'float3' | 'float4' | 'uint';
  cppType: 'float' | 'vec2f' | 'vec3f' | 'vec4f' | 'std::uint32_t';
  isTexture: boolean;
  offset: number;
  size: number;
  alignment: number;
  crosses16ByteBoundary: boolean;
  defaultLiteralCpp: string;
}

export interface CompileStats {
  totalNodes: number;
  activeNodes: number;
  prunedNodes: number;
  constantCount: number;
  constantBytes: number;
  usesTangentNormal: boolean;
  usesWorldPositionOffset: boolean;
  usesTime: boolean;
}

export interface CompileResult {
  ok: boolean;
  materialName: string;
  fullHlsli: string;
  surfaceOnly: string;
  cppHeader: string;
  diagnostics: CompileDiagnostic[];
  constantLayout: ConstantFieldLayout[];
  activeNodeIds: string[];
  prunedNodeIds: string[];
  stats: CompileStats;
}
