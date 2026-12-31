import { describe, expect, it } from 'vitest';
import { compileMaterialGraph } from '@/material/compiler';
import { compileMaterialGraphToGlsl } from '@/material/glslCompiler';
import { createMaterialNode } from '@/material/nodeRegistry';
import type { MaterialGraph } from '@/material/types';

describe('custom_hlsl node codegen & diagnostics', () => {
  it('lowers single-expression and multi-line custom HLSL bodies deterministically into HLSL and GLSL', () => {
    const graph: MaterialGraph = {
      materialName: 'custom_node_mat',
      nodes: [
        createMaterialNode('param_color3', 'n_col', { x: 0, y: 0 }, {
          paramName: 'tint',
          color3: [0.4, 0.7, 1.0],
        }),
        createMaterialNode('param_scalar', 'n_gain', { x: 0, y: 120 }, {
          paramName: 'gain',
          scalar: 1.5,
        }),
        createMaterialNode('custom_hlsl', 'n_expr', { x: 260, y: 40 }, {
          customFnName: '123 Boost-Color!',
          customOutputType: 'float3',
          customInputs: [
            { id: 'a', name: 'Color In', type: 'float3' },
            { id: 'b', name: 'float', type: 'float' },
            { id: 'c', name: 'bias', type: 'float' },
            { id: 'd', name: 'extra', type: 'float' },
          ],
          customCode: 'color_in * float_param + float3(bias, bias, bias)',
        }),
        createMaterialNode('custom_hlsl', 'n_body', { x: 260, y: 260 }, {
          customFnName: 'compute_roughness',
          customOutputType: 'float',
          customInputs: [
            { id: 'a', name: 'base_val', type: 'float' },
            { id: 'b', name: 'scale', type: 'float' },
            { id: 'c', name: 'c', type: 'float' },
            { id: 'd', name: 'd', type: 'float' },
          ],
          customCode: 'float v = saturate(base_val * scale);\nreturn clamp(v, 0.08, 0.95);',
        }),
        createMaterialNode('pbr_output', 'n_out', { x: 560, y: 120 }),
      ],
      edges: [
        { id: 'e1', source: 'n_col', sourceHandle: 'out', target: 'n_expr', targetHandle: 'a' },
        { id: 'e2', source: 'n_gain', sourceHandle: 'out', target: 'n_expr', targetHandle: 'b' },
        { id: 'e3', source: 'n_expr', sourceHandle: 'out', target: 'n_out', targetHandle: 'albedo' },
        { id: 'e4', source: 'n_gain', sourceHandle: 'out', target: 'n_body', targetHandle: 'a' },
        { id: 'e5', source: 'n_body', sourceHandle: 'out', target: 'n_out', targetHandle: 'roughness' },
      ],
    };

    const hlsl = compileMaterialGraph(graph);
    expect(hlsl.ok).toBe(true);
    expect(hlsl.diagnostics).toHaveLength(0);

    // Sanitized function & parameter identifiers
    expect(hlsl.fullHlsli).toContain(
      'static float3 m_123_boost_color(float3 color_in, float float_param, float bias, float extra)',
    );
    expect(hlsl.fullHlsli).toContain(
      'return color_in * float_param + float3(bias, bias, bias);',
    );
    expect(hlsl.fullHlsli).toContain(
      'static float compute_roughness(float base_val, float scale, float c, float d)',
    );
    expect(hlsl.fullHlsli).toContain('return clamp(v, 0.08, 0.95);');

    // surfaceOnly includes self-contained helper definitions
    expect(hlsl.surfaceOnly).toContain('float3 m_123_boost_color(');
    expect(hlsl.surfaceOnly).toContain('float compute_roughness(');

    // GLSL fallback compiles cleanly with translated float3 -> vec3
    const glsl = compileMaterialGraphToGlsl(graph);
    expect(glsl.ok).toBe(true);
    expect(glsl.fragmentShader).toContain(
      'vec3 m_123_boost_color(vec3 color_in, float float_param, float bias, float extra)',
    );
    expect(glsl.fragmentShader).toContain('vec3(bias, bias, bias)');
    expect(glsl.fragmentShader).toContain('float compute_roughness(');
  });

  it('deduplicates colliding custom HLSL function names with warning', () => {
    const graph: MaterialGraph = {
      materialName: 'dup_custom_fn',
      nodes: [
        createMaterialNode('custom_hlsl', 'n_c1', { x: 0, y: 0 }, {
          customFnName: 'helper',
          customOutputType: 'float',
          customCode: '0.25',
        }),
        createMaterialNode('custom_hlsl', 'n_c2', { x: 0, y: 120 }, {
          customFnName: 'helper',
          customOutputType: 'float',
          customCode: '0.75',
        }),
        createMaterialNode('pbr_output', 'n_out', { x: 260, y: 40 }),
      ],
      edges: [
        { id: 'e1', source: 'n_c1', sourceHandle: 'out', target: 'n_out', targetHandle: 'roughness' },
        { id: 'e2', source: 'n_c2', sourceHandle: 'out', target: 'n_out', targetHandle: 'metallic' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'DUPLICATE_CUSTOM_FN_NAME')).toBe(true);
    expect(res.fullHlsli).toContain('static float helper(');
    expect(res.fullHlsli).toContain('static float helper_2(');
  });

  it('emits INVALID_CUSTOM_HLSL diagnostics for empty, unbalanced, preprocessor, missing-return, and duplicate-pin bodies', () => {
    const makeGraph = (overrides: Parameters<typeof createMaterialNode>[3]): MaterialGraph => ({
      materialName: 'invalid_custom',
      nodes: [
        createMaterialNode('custom_hlsl', 'n_bad', { x: 0, y: 0 }, overrides),
        createMaterialNode('pbr_output', 'n_out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'n_bad', sourceHandle: 'out', target: 'n_out', targetHandle: 'albedo' },
      ],
    });

    const emptyRes = compileMaterialGraph(makeGraph({ customCode: '   ' }));
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.diagnostics.some((d) => d.code === 'INVALID_CUSTOM_HLSL')).toBe(true);

    const unbalancedRes = compileMaterialGraph(makeGraph({ customCode: 'saturate(a * (b + 1.0)' }));
    expect(unbalancedRes.ok).toBe(false);
    expect(unbalancedRes.diagnostics.some((d) => d.code === 'INVALID_CUSTOM_HLSL')).toBe(true);

    const preprocRes = compileMaterialGraph(makeGraph({ customCode: '#define X 1\nreturn a;' }));
    expect(preprocRes.ok).toBe(false);
    expect(preprocRes.diagnostics.some((d) => d.code === 'INVALID_CUSTOM_HLSL')).toBe(true);

    const noReturnRes = compileMaterialGraph(
      makeGraph({ customCode: 'float k = b * 2.0; float3 v = a * k;' }),
    );
    expect(noReturnRes.ok).toBe(false);
    expect(noReturnRes.diagnostics.some((d) => d.code === 'INVALID_CUSTOM_HLSL')).toBe(true);

    const dupPinsRes = compileMaterialGraph(
      makeGraph({
        customCode: 'x',
        customInputs: [
          { id: 'a', name: 'x', type: 'float3' },
          { id: 'b', name: 'x', type: 'float' },
          { id: 'c', name: 'c', type: 'float' },
          { id: 'd', name: 'd', type: 'float' },
        ],
      }),
    );
    expect(dupPinsRes.ok).toBe(false);
    expect(dupPinsRes.diagnostics.some((d) => d.code === 'INVALID_CUSTOM_HLSL')).toBe(true);
  });

  it('prunes disconnected custom_hlsl nodes cleanly without emitting helpers or errors', () => {
    const graph: MaterialGraph = {
      materialName: 'pruned_custom',
      nodes: [
        createMaterialNode('custom_hlsl', 'n_dead', { x: 0, y: 0 }, {
          customFnName: 'never_used',
          customCode: '', // invalid, but unreachable so pruned
        }),
        createMaterialNode('pbr_output', 'n_out', { x: 200, y: 0 }),
      ],
      edges: [],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.prunedNodeIds).toEqual(['n_dead']);
    expect(res.fullHlsli).not.toContain('never_used');
  });
});
