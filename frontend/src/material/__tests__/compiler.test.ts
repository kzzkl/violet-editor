import { describe, expect, it } from 'vitest';
import { castNumericExpression, compileMaterialGraph, sanitizeIdentifier } from '@/material/compiler';
import { createDefaultMaterialGraph } from '@/material/defaultGraph';
import { createDefaultConstantField, createMaterialNode } from '@/material/nodeRegistry';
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
    expect(res.cppHeader).toContain(
      `static_assert(sizeof(custom_pbr_material_constant) == ${res.stats.constantBytes});`,
    );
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

  it('rejects incompatible texture2d / uint <-> float socket connections while allowing uint -> Sample Texture2D directly', () => {
    // 1. texture2d cannot connect directly to float3 albedo
    const badTexGraph: MaterialGraph = {
      materialName: 'bad_type_mat',
      nodes: [
        createMaterialNode('bindless_texture2d', 'tex', { x: 0, y: 0 }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'tex', sourceHandle: 'tex', target: 'out', targetHandle: 'albedo' },
      ],
    };

    const badTexRes = compileMaterialGraph(badTexGraph);
    expect(badTexRes.ok).toBe(false);
    expect(badTexRes.diagnostics.some((d) => d.code === 'TYPE_MISMATCH')).toBe(true);

    // 2. uint cannot connect directly to float3 albedo
    const badUintToFloat: MaterialGraph = {
      materialName: 'bad_uint_to_float',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [createDefaultConstantField('f_tex', 'albedo_texture', 'uint')],
        }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f_tex', target: 'out', targetHandle: 'albedo' },
      ],
    };
    const badUintRes = compileMaterialGraph(badUintToFloat);
    expect(badUintRes.ok).toBe(false);
    expect(badUintRes.diagnostics.some((d) => d.code === 'TYPE_MISMATCH')).toBe(true);

    // 3. Material Constant `uint` CAN connect directly to Sample Texture2D.tex
    const directUintToSample: MaterialGraph = {
      materialName: 'direct_uint_sample',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [createDefaultConstantField('f_tex', 'albedo_texture', 'uint')],
        }),
        createMaterialNode('sample_texture2d', 'samp', { x: 200, y: 0 }),
        createMaterialNode('pbr_output', 'out', { x: 400, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f_tex', target: 'samp', targetHandle: 'tex' },
        { id: 'e2', source: 'samp', sourceHandle: 'rgb', target: 'out', targetHandle: 'albedo' },
      ],
    };
    const directRes = compileMaterialGraph(directUintToSample);
    expect(directRes.ok).toBe(true);
    expect(directRes.fullHlsli).toContain('ResourceDescriptorHeap[albedo_texture]');
    expect(directRes.cppHeader).toContain('void set_albedo_texture(texture_2d* texture)');
  });

  it('embeds standalone value nodes as inline shader constants and only puts Material Constant fields in struct', () => {
    const graph: MaterialGraph = {
      materialName: 'inline_vs_constant',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f_albedo', 'exposed_albedo', 'color3', {
              color3: [0.9, 0.8, 0.7],
            }),
          ],
        }),
        createMaterialNode('param_scalar', 's', { x: 0, y: 120 }, {
          paramName: 'inline_rough',
          scalar: 0.42,
        }),
        createMaterialNode('param_vec2', 'v2', { x: 0, y: 200 }, {
          paramName: 'inline_uv',
          vec2: [2.0, 3.0],
        }),
        createMaterialNode('param_color3', 'c3', { x: 0, y: 280 }, {
          paramName: 'inline_emissive',
          color3: [0.1, 0.2, 0.3],
        }),
        createMaterialNode('pbr_output', 'out', { x: 320, y: 40 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f_albedo', target: 'out', targetHandle: 'albedo' },
        { id: 'e2', source: 's', sourceHandle: 'out', target: 'out', targetHandle: 'roughness' },
        { id: 'e3', source: 'c3', sourceHandle: 'out', target: 'out', targetHandle: 'emissive' },
        { id: 'e4', source: 'v2', sourceHandle: 'out', target: 'out', targetHandle: 'metallic' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);

    // ONLY Material Constant fields appear in constantLayout & C++ constant struct
    expect(res.constantLayout.map((f) => f.name)).toEqual(['exposed_albedo']);
    expect(res.stats.constantBytes).toBe(12);
    expect(res.cppHeader).not.toContain('inline_rough');
    expect(res.cppHeader).not.toContain('inline_emissive');
    expect(res.cppHeader).not.toContain('inline_uv');

    // Standalone value nodes are emitted as inline `const` values inside evaluate_surface
    expect(res.surfaceOnly).toContain('const float inline_rough_');
    expect(res.surfaceOnly).toContain('0.42;');
    expect(res.surfaceOnly).toContain('const float3 inline_emissive_');
    expect(res.surfaceOnly).toContain('float3(0.1, 0.2, 0.3);');
    expect(res.surfaceOnly).toContain('const float2 inline_uv_');
    expect(res.surfaceOnly).toContain('float2(2.0, 3.0);');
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
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f_s', 'gray', 'float'),
            createDefaultConstantField('f_v2', 'rg', 'float2'),
            createDefaultConstantField('f_c3', 'tint', 'color3'),
          ],
        }),
        createMaterialNode('pbr_output', 'out', { x: 300, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f_s', target: 'out', targetHandle: 'albedo' },
        { id: 'e2', source: 'mc', sourceHandle: 'f_v2', target: 'out', targetHandle: 'emissive' },
        { id: 'e3', source: 'mc', sourceHandle: 'f_c3', target: 'out', targetHandle: 'roughness' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.surfaceOnly).toContain('surface.albedo = ((float3)(gray));');
    expect(res.surfaceOnly).toContain('surface.emissive = float3(rg, 0.0);');
    expect(res.surfaceOnly).toContain('surface.roughness = tint.x;');
  });

  it('prunes unreachable dead nodes and unconnected Material Constant fields', () => {
    const graph: MaterialGraph = {
      materialName: 'pruned_mat',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f_live', 'used_albedo', 'color3'),
            createDefaultConstantField('f_dead', 'unused_const_field', 'float'),
          ],
        }),
        createMaterialNode('param_scalar', 'dead_scalar', { x: 0, y: 100 }, { paramName: 'unused_param' }),
        createMaterialNode('math_add', 'dead_math', { x: 100, y: 100 }),
        createMaterialNode('pbr_output', 'out', { x: 300, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f_live', target: 'out', targetHandle: 'albedo' },
        { id: 'e2', source: 'dead_scalar', sourceHandle: 'out', target: 'dead_math', targetHandle: 'a' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.prunedNodeIds).toEqual(['dead_math', 'dead_scalar']);
    expect(res.stats.prunedNodes).toBe(2);
    expect(res.stats.activeNodes).toBe(2);
    expect(res.fullHlsli).toContain('used_albedo');
    expect(res.fullHlsli).not.toContain('unused_const_field');
    expect(res.fullHlsli).not.toContain('unused_param');
    expect(res.constantLayout.map((f) => f.name)).toEqual(['used_albedo']);
  });

  it('supports world_position_offset in evaluate_varying with mip-0 bindless texture sampling and Time constant', () => {
    const graph: MaterialGraph = {
      materialName: 'wpo_wave',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [createDefaultConstantField('f_disp', 'disp_map', 'uint')],
        }),
        createMaterialNode('bindless_texture2d', 'disp_obj', { x: 120, y: 0 }),
        createMaterialNode('sample_texture2d', 'disp_sample', { x: 240, y: 0 }),
        createMaterialNode('input_time', 'time_in', { x: 0, y: 100 }),
        createMaterialNode('input_world_normal', 'wn', { x: 0, y: 200 }),
        createMaterialNode('math_mul', 'm1', { x: 360, y: 50 }),
        createMaterialNode('math_mul', 'm2', { x: 480, y: 120 }),
        createMaterialNode('pbr_output', 'out', { x: 640, y: 100 }),
      ],
      edges: [
        { id: 'e0a', source: 'mc', sourceHandle: 'f_disp', target: 'disp_obj', targetHandle: 'index' },
        { id: 'e0b', source: 'disp_obj', sourceHandle: 'tex', target: 'disp_sample', targetHandle: 'tex' },
        { id: 'e1', source: 'disp_sample', sourceHandle: 'a', target: 'm1', targetHandle: 'a' },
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
    expect(res.fullHlsli).toContain('uint disp_map;');
    expect(res.fullHlsli).toContain('float time;');
    expect(res.fullHlsli).toContain('varying.position_ws += ');
    expect(res.fullHlsli).toContain(
      'context.sample_texture(tex_sample_0_tex, linear_repeat_sampler, varying.uv, 0.0)',
    );
    expect(res.cppHeader).toContain('void set_disp_map(texture_2d* texture)');
    expect(res.cppHeader).toContain('void set_time(float value)');
  });

  it('converts Material Constant uint via Bindless Texture2D into Sample Texture2D with custom UV', () => {
    const graph: MaterialGraph = {
      materialName: 'shared_tex_mat',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f_tex', 'detail_tex', 'uint'),
            createDefaultConstantField('f_tile', 'tiling', 'float2'),
          ],
        }),
        createMaterialNode('bindless_texture2d', 'tex_obj', { x: 140, y: 0 }),
        createMaterialNode('input_uv', 'uv', { x: 0, y: 120 }),
        createMaterialNode('math_mul', 'uv_mul', { x: 140, y: 150 }),
        createMaterialNode('sample_texture2d', 'sampler', { x: 300, y: 80 }, { sampler: 'linear_clamp' }),
        createMaterialNode('pbr_output', 'out', { x: 480, y: 80 }),
      ],
      edges: [
        { id: 'e0', source: 'mc', sourceHandle: 'f_tex', target: 'tex_obj', targetHandle: 'index' },
        { id: 'e1', source: 'uv', sourceHandle: 'out', target: 'uv_mul', targetHandle: 'a' },
        { id: 'e2', source: 'mc', sourceHandle: 'f_tile', target: 'uv_mul', targetHandle: 'b' },
        { id: 'e3', source: 'tex_obj', sourceHandle: 'tex', target: 'sampler', targetHandle: 'tex' },
        { id: 'e4', source: 'uv_mul', sourceHandle: 'out', target: 'sampler', targetHandle: 'uv' },
        { id: 'e5', source: 'sampler', sourceHandle: 'rgb', target: 'out', targetHandle: 'albedo' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    const heapMatches = res.surfaceOnly.match(/ResourceDescriptorHeap\[detail_tex\]/g) ?? [];
    expect(heapMatches).toHaveLength(1);
    expect(res.surfaceOnly).toContain('get_linear_clamp_sampler()');
  });

  it('computes accurate byte offsets and handles normal_ws / both normals warning', () => {
    const graph: MaterialGraph = {
      materialName: 'layout_check',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f_albedo', 'albedo', 'color3'),
            createDefaultConstantField('f_tex', 'albedo_texture', 'uint'),
            createDefaultConstantField('f_rough', 'roughness', 'float'),
            createDefaultConstantField('f_nws', 'world_n', 'float3'),
            createDefaultConstantField('f_nts', 'tangent_n', 'float3'),
          ],
        }),
        createMaterialNode('bindless_texture2d', 'tex_obj', { x: 140, y: 40 }),
        createMaterialNode('sample_texture2d', 'samp', { x: 260, y: 40 }),
        createMaterialNode('math_mul', 'f_mul', { x: 380, y: 40 }),
        createMaterialNode('pbr_output', 'out', { x: 540, y: 100 }),
      ],
      edges: [
        { id: 'e0a', source: 'mc', sourceHandle: 'f_tex', target: 'tex_obj', targetHandle: 'index' },
        { id: 'e0b', source: 'tex_obj', sourceHandle: 'tex', target: 'samp', targetHandle: 'tex' },
        { id: 'e1', source: 'mc', sourceHandle: 'f_albedo', target: 'f_mul', targetHandle: 'a' },
        { id: 'e2', source: 'samp', sourceHandle: 'rgb', target: 'f_mul', targetHandle: 'b' },
        { id: 'e3', source: 'f_mul', sourceHandle: 'out', target: 'out', targetHandle: 'albedo' },
        { id: 'e4', source: 'mc', sourceHandle: 'f_rough', target: 'out', targetHandle: 'roughness' },
        { id: 'e5', source: 'mc', sourceHandle: 'f_nws', target: 'out', targetHandle: 'normal_ws' },
        { id: 'e6', source: 'mc', sourceHandle: 'f_nts', target: 'out', targetHandle: 'normal_ts' },
      ],
    };

    const res = compileMaterialGraph(graph);
    expect(res.ok).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'BOTH_NORMALS_CONNECTED')).toBe(true);

    // albedo (12B @ 0), albedo_texture (4B @ 12), roughness (4B @ 16), world_n (12B @ 20), tangent_n (12B @ 32) -> total 44B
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

  it('reports missing/duplicate outputs and deduplicates/sanitizes Material Constant identifiers', () => {
    expect(sanitizeIdentifier('123 My-Mat!', 'fallback')).toBe('m_123_my_mat');
    expect(sanitizeIdentifier('float', 'fallback')).toBe('float_param');

    const emptyRes = compileMaterialGraph({ materialName: '', nodes: [], edges: [] });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.diagnostics[0]?.code).toBe('MISSING_OUTPUT');

    const dupParamGraph: MaterialGraph = {
      materialName: 'Dup Mat',
      nodes: [
        createMaterialNode('material_constant', 'mc', { x: 0, y: 0 }, {
          constantFields: [
            createDefaultConstantField('f1', 'factor', 'float'),
            createDefaultConstantField('f2', 'factor', 'float'),
          ],
        }),
        createMaterialNode('pbr_output', 'out', { x: 200, y: 0 }),
      ],
      edges: [
        { id: 'e1', source: 'mc', sourceHandle: 'f1', target: 'out', targetHandle: 'roughness' },
        { id: 'e2', source: 'mc', sourceHandle: 'f2', target: 'out', targetHandle: 'metallic' },
      ],
    };

    const dupRes = compileMaterialGraph(dupParamGraph);
    expect(dupRes.ok).toBe(true);
    expect(dupRes.materialName).toBe('dup_mat');
    expect(dupRes.diagnostics.some((d) => d.code === 'DUPLICATE_PARAM_NAME')).toBe(true);
    expect(dupRes.constantLayout.map((f) => f.name)).toEqual(['factor', 'factor_2']);
  });
});
