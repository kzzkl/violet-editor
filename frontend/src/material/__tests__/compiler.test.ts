import { describe, expect, it } from 'vitest';
import { castNumericExpression, compileMaterialGraph, sanitizeIdentifier } from '@/material/compiler';
import { createDefaultMaterialGraph } from '@/material/defaultGraph';
import { createMaterialNode } from '@/material/nodeRegistry';
import type { MaterialGraph } from '@/material/types';

describe('material graph compiler', () => {
  it('compiles the default PBR graph into Violet-native .hlsli and C++ companion header', () => {
    const graph = createDefaultMaterialGraph();
    const res = compileMaterialGraph(graph);

    expect(res.ok).toBe(true);
    expect(res.diagnostics).toHaveLength(0);
    expect(res.materialName).toBe('custom_pbr_material');

    // Violet Engine pbr_material.hlsli contract
    expect(res.fullHlsli).toContain('#ifndef CUSTOM_PBR_MATERIAL_HLSLI');
    expect(res.fullHlsli).toContain('#include "material.hlsli"');
    expect(res.fullHlsli).toContain('struct custom_pbr_material');
    expect(res.fullHlsli).toContain('struct varying');
    expect(res.fullHlsli).toContain('varying evaluate_varying(material_context context, mesh mesh)');
    expect(res.fullHlsli).toContain(
      'surface evaluate_surface(material_context context, varying varying)',
    );
    expect(res.fullHlsli).toContain('ResourceDescriptorHeap[albedo_texture]');
    expect(res.fullHlsli).toContain('context.sample_texture(');
    expect(res.fullHlsli).toContain('get_linear_repeat_sampler()');
    expect(res.fullHlsli).toContain('float3x3 tbn = transpose(float3x3(t, b, n));');

    // surface_only snippet omits struct wrapper
    expect(res.surfaceOnly).toContain('surface evaluate_surface(material_context context, varying varying)');
    expect(res.surfaceOnly).not.toContain('#ifndef');

    // C++ companion header matches violet::material_instance<Constant>
    expect(res.cppHeader).toContain('struct custom_pbr_material_constant');
    expect(res.cppHeader).toContain(
      'class custom_pbr_material : public material_instance<custom_pbr_material_constant>',
    );
    expect(res.cppHeader).toContain('void set_albedo_texture(texture_2d* texture)');
    expect(res.cppHeader).toContain('texture->get_srv()->get_bindless()');
    expect(res.cppHeader).toContain(`static_assert(sizeof(custom_pbr_material_constant) == ${res.stats.constantBytes});`);
    expect(res.stats.usesTangentNormal).toBe(true);
    expect(res.stats.prunedNodes).toBe(0);
  });

  it('produces byte-identical output regardless of node and edge array ordering', () => {
    const graphA = createDefaultMaterialGraph();
    const graphB: MaterialGraph = {
      materialName: graphA.materialName,
      nodes: [...graphA.nodes].reverse(),
      edges: [...graphA.edges].reverse(),
    };

    const resA = compileMaterialGraph(graphA);
    const resB = compileMaterialGraph(graphB);

    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    expect(resB.fullHlsli).toBe(resA.fullHlsli);
    expect(resB.surfaceOnly).toBe(resA.surfaceOnly);
    expect(resB.cppHeader).toBe(resA.cppHeader);
    expect(resB.constantLayout).toEqual(resA.constantLayout);
  });

  it('detects direct and multi-node cycles and fails cleanly', () => {
    const graph: MaterialGraph = {
      materialName: 'cyclic_mat',
      nodes: [
        createMaterialNode('math_add', 'a', { x: 0, y: 0 }),
        createMaterialNode('math_mul', 'b', { x: 100, y: 0 }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'a' },
        { id: 'e2', source: 'b', sourceHandle: 'out', target: 'a', targetHandle: 'a' },
        { id: 'e3', source: 'b', sourceHandle: 'out', target: 'out', targetHandle: 'roughness' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'CYCLE_DETECTED')).toBe(true);
  });

  it('rejects incompatible texture2d <-> numeric socket connections', () => {
    const graph: MaterialGraph = {
      materialName: 'bad_type_mat',
      nodes: [
        createMaterialNode('param_texture2d', 'tex', { x: 0, y: 0 }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'tex', sourceHandle: 'tex', target: 'out', targetHandle: 'albedo' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'TYPE_MISMATCH')).toBe(true);
  });

  it('automatically casts numeric scalars and vectors across dimensions', () => {
    expect(castNumericExpression('x', 'float', 'float3')).toBe('((float3)(x))');
    expect(castNumericExpression('v4', 'float4', 'float3')).toBe('v4.xyz');
    expect(castNumericExpression('v3', 'float3', 'float4')).toBe('float4(v3, 1.0)');
    expect(castNumericExpression('v2', 'float2', 'float3')).toBe('float3(v2, 0.0)');
    expect(castNumericExpression('v3', 'float3', 'float')).toBe('v3.x');

    const graph: MaterialGraph = {
      materialName: 'cast_mat',
      nodes: [
        createMaterialNode('param_scalar', 's', { x: 0, y: 0 }, { paramName: 'gray' }),
        createMaterialNode('param_vec2', 'v2', { x: 0, y: 80 }, { paramName: 'rg' }),
        createMaterialNode('param_color3', 'c3', { x: 0, y: 160 }, { paramName: 'tint' }),
        createMaterialNode('pbr_output', 'out', { x: 300, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 's', sourceHandle: 'out', target: 'out', targetHandle: 'albedo' },
        { id: 'e2', source: 'v2', sourceHandle: 'out', target: 'out', targetHandle: 'emissive' },
        { id: 'e3', source: 'c3', sourceHandle: 'out', target: 'out', targetHandle: 'roughness' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.surfaceOnly).toContain('surface.albedo = ((float3)(gray));');
    expect(res.surfaceOnly).toContain('surface.emissive = float3(rg, 0.0);');
    expect(res.surfaceOnly).toContain('surface.roughness = tint.x;');
  });

  it('prunes unreachable dead nodes and excludes their constants', () => {
    const graph: MaterialGraph = {
      materialName: 'pruned_mat',
      nodes: [
        createMaterialNode('param_color3', 'live_color', { x: 0, y: 0 }, { paramName: 'used_albedo' }),
        createMaterialNode('param_scalar', 'dead_scalar', { x: 0, y: 100 }, { paramName: 'unused_param' }),
        createMaterialNode('math_add', 'dead_math', { x: 100, y: 100 }),
        createMaterialNode('pbr_output', 'out', { x: 300, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'live_color', sourceHandle: 'out', target: 'out', targetHandle: 'albedo' },
        { id: 'e2', source: 'dead_scalar', sourceHandle: 'out', target: 'dead_math', targetHandle: 'a' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.prunedNodeIds).toEqual(['dead_math', 'dead_scalar']);
    expect(res.stats.prunedNodes).toBe(2);
    expect(res.stats.activeNodes).toBe(2);
    expect(res.fullHlsli).toContain('used_albedo');
    expect(res.fullHlsli).not.toContain('unused_param');
    expect(res.constantLayout.map((f) => f.name)).toEqual(['used_albedo']);
  });

  it('supports world_position_offset in evaluate_varying with mip-0 texture sampling and Time constant', () => {
    const graph: MaterialGraph = {
      materialName: 'wpo_wave',
      nodes: [
        createMaterialNode('param_texture2d', 'disp_tex', { x: 0, y: 0 }, { paramName: 'disp_map' }),
        createMaterialNode('input_time', 'time_in', { x: 0, y: 100 }),
        createMaterialNode('input_world_normal', 'wn', { x: 0, y: 200 }),
        createMaterialNode('math_mul', 'm1', { x: 150, y: 50 }),
        createMaterialNode('math_mul', 'm2', { x: 250, y: 120 }),
        createMaterialNode('pbr_output', 'out', { x: 400, y: 100 }),
      ],
      edges: [
        { id: 'e1', source: 'disp_tex', sourceHandle: 'a', target: 'm1', targetHandle: 'a' },
        { id: 'e2', source: 'time_in', sourceHandle: 'out', target: 'm1', targetHandle: 'b' },
        { id: 'e3', source: 'wn', sourceHandle: 'out', target: 'm2', targetHandle: 'a' },
        { id: 'e4', source: 'm1', sourceHandle: 'out', target: 'm2', targetHandle: 'b' },
        {
          id: 'e5',
          source: 'm2',
          sourceHandle: 'out',
          target: 'out',
          targetHandle: 'world_position_offset',
        },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.stats.usesWorldPositionOffset).toBe(true);
    expect(res.stats.usesTime).toBe(true);
    expect(res.fullHlsli).toContain('float time;');
    expect(res.fullHlsli).toContain('varying.position_ws += ');
    expect(res.fullHlsli).toContain('context.sample_texture(tex_sample_0_tex, linear_repeat_sampler, varying.uv, 0.0)');
    expect(res.cppHeader).toContain('void set_time(float value)');
  });

  it('supports texture2d socket wired into sample_texture2d without emitting redundant sample', () => {
    const graph: MaterialGraph = {
      materialName: 'shared_tex_mat',
      nodes: [
        createMaterialNode('param_texture2d', 'tex', { x: 0, y: 0 }, { paramName: 'detail_tex' }),
        createMaterialNode('input_uv', 'uv', { x: 0, y: 120 }),
        createMaterialNode('param_vec2', 'tile', { x: 0, y: 200 }, { paramName: 'tiling' }),
        createMaterialNode('math_mul', 'uv_mul', { x: 140, y: 150 }),
        createMaterialNode('sample_texture2d', 'sampler', { x: 280, y: 80 }, { sampler: 'linear_clamp' }),
        createMaterialNode('pbr_output', 'out', { x: 460, y: 80 }),
      ],
      edges: [
        { id: 'e1', source: 'uv', sourceHandle: 'out', target: 'uv_mul', targetHandle: 'a' },
        { id: 'e2', source: 'tile', sourceHandle: 'out', target: 'uv_mul', targetHandle: 'b' },
        { id: 'e3', source: 'tex', sourceHandle: 'tex', target: 'sampler', targetHandle: 'tex' },
        { id: 'e4', source: 'uv_mul', sourceHandle: 'out', target: 'sampler', targetHandle: 'uv' },
        { id: 'e5', source: 'sampler', sourceHandle: 'rgb', target: 'out', targetHandle: 'albedo' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    // Only one ResourceDescriptorHeap lookup should be emitted (on sample_texture2d, not param_texture2d)
    const heapMatches = res.surfaceOnly.match(/ResourceDescriptorHeap\[detail_tex\]/g) ?? [];
    expect(heapMatches).toHaveLength(1);
    expect(res.surfaceOnly).toContain('get_linear_clamp_sampler()');
  });

  it('computes accurate byte offsets and handles normal_ws / both normals warning', () => {
    const graph: MaterialGraph = {
      materialName: 'layout_check',
      nodes: [
        createMaterialNode('param_color3', 'a_albedo', { x: 0, y: 0 }, { paramName: 'albedo' }),
        createMaterialNode('param_texture2d', 'b_tex', { x: 0, y: 80 }, { paramName: 'albedo_texture' }),
        createMaterialNode('param_scalar', 'c_rough', { x: 0, y: 160 }, { paramName: 'roughness' }),
        createMaterialNode('param_vec3', 'd_nws', { x: 0, y: 240 }, { paramName: 'world_n' }),
        createMaterialNode('param_vec3', 'e_nts', { x: 0, y: 320 }, { paramName: 'tangent_n' }),
        createMaterialNode('math_mul', 'f_mul', { x: 180, y: 40 }),
        createMaterialNode('pbr_output', 'out', { x: 360, y: 100 }),
      ],
      edges: [
        { id: 'e1', source: 'a_albedo', sourceHandle: 'out', target: 'f_mul', targetHandle: 'a' },
        { id: 'e2', source: 'b_tex', sourceHandle: 'rgb', target: 'f_mul', targetHandle: 'b' },
        { id: 'e3', source: 'f_mul', sourceHandle: 'out', target: 'out', targetHandle: 'albedo' },
        { id: 'e4', source: 'c_rough', sourceHandle: 'out', target: 'out', targetHandle: 'roughness' },
        { id: 'e5', source: 'd_nws', sourceHandle: 'out', target: 'out', targetHandle: 'normal_ws' },
        { id: 'e6', source: 'e_nts', sourceHandle: 'out', target: 'out', targetHandle: 'normal_ts' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'BOTH_NORMALS_CONNECTED')).toBe(true);

    // a_albedo (12B @ 0), b_tex (4B @ 12), c_rough (4B @ 16), d_nws (12B @ 20), e_nts (12B @ 32) -> total 44B
    expect(res.constantLayout.map((f) => [f.name, f.offset, f.size])).toEqual([
      ['albedo', 0, 12],
      ['albedo_texture', 12, 4],
      ['roughness', 16, 4],
      ['world_n', 20, 12],
      ['tangent_n', 32, 12],
    ]);
    expect(res.stats.constantBytes).toBe(44);
  });

  it('compiles all core math and utility nodes cleanly', () => {
    const graph: MaterialGraph = {
      materialName: 'math_kitchen_sink',
      nodes: [
        createMaterialNode('input_world_pos', 'n01_wp', { x: 0, y: 0 }),
        createMaterialNode('input_view_dir', 'n02_vd', { x: 0, y: 60 }),
        createMaterialNode('math_dot', 'n03_dot', { x: 100, y: 30 }),
        createMaterialNode('math_saturate', 'n04_sat', { x: 200, y: 30 }),
        createMaterialNode('math_one_minus', 'n05_om', { x: 300, y: 30 }),
        createMaterialNode('math_power', 'n06_pow', { x: 400, y: 30 }, { power: 3.0 }),
        createMaterialNode('math_clamp', 'n07_clp', { x: 500, y: 30 }, { min: 0.1, max: 0.9 }),
        createMaterialNode('math_add', 'n08_add', { x: 600, y: 30 }, { b: 0.05 }),
        createMaterialNode('math_sub', 'n09_sub', { x: 700, y: 30 }, { b: 0.02 }),
        createMaterialNode('math_div', 'n10_div', { x: 800, y: 30 }, { b: 2.0 }),
        createMaterialNode('math_lerp', 'n11_lrp', { x: 900, y: 30 }, { a: 0.2, b: 0.8 }),
        createMaterialNode('math_normalize', 'n12_nrm', { x: 100, y: 180 }),
        createMaterialNode('util_split', 'n13_spl', { x: 200, y: 180 }, { swizzle: 'bgr' }),
        createMaterialNode('util_combine', 'n14_cmb', { x: 320, y: 180 }),
        createMaterialNode('pbr_output', 'n99_out', { x: 1050, y: 80 }),
      ],
      edges: [
        { id: 'e01', source: 'n01_wp', sourceHandle: 'out', target: 'n03_dot', targetHandle: 'a' },
        { id: 'e02', source: 'n02_vd', sourceHandle: 'out', target: 'n03_dot', targetHandle: 'b' },
        { id: 'e03', source: 'n03_dot', sourceHandle: 'out', target: 'n04_sat', targetHandle: 'x' },
        { id: 'e04', source: 'n04_sat', sourceHandle: 'out', target: 'n05_om', targetHandle: 'x' },
        { id: 'e05', source: 'n05_om', sourceHandle: 'out', target: 'n06_pow', targetHandle: 'base' },
        { id: 'e06', source: 'n06_pow', sourceHandle: 'out', target: 'n07_clp', targetHandle: 'x' },
        { id: 'e07', source: 'n07_clp', sourceHandle: 'out', target: 'n08_add', targetHandle: 'a' },
        { id: 'e08', source: 'n08_add', sourceHandle: 'out', target: 'n09_sub', targetHandle: 'a' },
        { id: 'e09', source: 'n09_sub', sourceHandle: 'out', target: 'n10_div', targetHandle: 'a' },
        { id: 'e10', source: 'n10_div', sourceHandle: 'out', target: 'n11_lrp', targetHandle: 't' },
        { id: 'e11', source: 'n11_lrp', sourceHandle: 'out', target: 'n99_out', targetHandle: 'roughness' },
        { id: 'e12', source: 'n01_wp', sourceHandle: 'out', target: 'n12_nrm', targetHandle: 'x' },
        { id: 'e13', source: 'n12_nrm', sourceHandle: 'out', target: 'n13_spl', targetHandle: 'in' },
        { id: 'e14', source: 'n13_spl', sourceHandle: 'x', target: 'n14_cmb', targetHandle: 'x' },
        { id: 'e15', source: 'n13_spl', sourceHandle: 'y', target: 'n14_cmb', targetHandle: 'y' },
        { id: 'e16', source: 'n13_spl', sourceHandle: 'z', target: 'n14_cmb', targetHandle: 'z' },
        { id: 'e17', source: 'n14_cmb', sourceHandle: 'xyz', target: 'n99_out', targetHandle: 'albedo' },
        { id: 'e18', source: 'n13_spl', sourceHandle: 'swizzle', target: 'n99_out', targetHandle: 'emissive' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toHaveLength(0);
    expect(res.surfaceOnly).toContain('dot(');
    expect(res.surfaceOnly).toContain('saturate(');
    expect(res.surfaceOnly).toContain('1.0 - ');
    expect(res.surfaceOnly).toContain('pow(max(');
    expect(res.surfaceOnly).toContain('clamp(');
    expect(res.surfaceOnly).toContain('lerp(');
    expect(res.surfaceOnly).toContain('normalize(');
    expect(res.surfaceOnly).toContain('.zyx');
  });

  it('reports missing/duplicate outputs and deduplicates/sanitizes identifiers', () => {
    expect(sanitizeIdentifier('123 My-Mat!', 'fallback')).toBe('m_123_my_mat');
    expect(sanitizeIdentifier('float', 'fallback')).toBe('float_param');

    const emptyRes = compileMaterialGraph({ materialName: '', nodes: [], edges: [] });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.diagnostics[0]?.code).toBe('MISSING_OUTPUT');

    const dupParamGraph: MaterialGraph = {
      materialName: 'Dup Mat',
      nodes: [
        createMaterialNode('param_scalar', 's1', { x: 0, y: 0 }, { paramName: 'factor' }),
        createMaterialNode('param_scalar', 's2', { x: 0, y: 80 }, { paramName: 'factor' }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 's1', sourceHandle: 'out', target: 'out', targetHandle: 'roughness' },
        { id: 'e2', source: 's2', sourceHandle: 'out', target: 'out', targetHandle: 'metallic' },
      ],
    };

    const dupRes = compileMaterialGraph(dupParamGraph);
    expect(dupRes.ok).toBe(true);
    expect(dupRes.materialName).toBe('dup_mat');
    expect(dupRes.diagnostics.some((d) => d.code === 'DUPLICATE_PARAM_NAME')).toBe(true);
    expect(dupRes.constantLayout.map((f) => f.name)).toEqual(['factor', 'factor_2']);
  });
});
