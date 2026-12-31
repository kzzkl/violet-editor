import { describe, expect, it } from 'vitest';
import { compileMaterialGraph } from '@/material/compiler';
import {
  castGlslExpression,
  compileMaterialGraphToGlsl,
  translateHlslBodyToGlsl,
} from '@/material/glslCompiler';
import { createMaterialNode } from '@/material/nodeRegistry';
import { MATERIAL_PRESETS, getMaterialPreset } from '@/material/presets';
import type { MaterialGraph } from '@/material/types';

describe('material presets & GLSL ES 3.00 preview compiler', () => {
  it('compiles all 4 built-in presets cleanly to Violet .hlsli and GLSL ES 3.00 with zero errors', () => {
    expect(MATERIAL_PRESETS).toHaveLength(4);

    for (const preset of MATERIAL_PRESETS) {
      const graph = preset.createGraph();

      // Violet HLSL compilation
      const hlsl = compileMaterialGraph(graph);
      expect(hlsl.ok, `HLSL compile failed for preset ${preset.id}`).toBe(true);
      expect(hlsl.diagnostics, `Unexpected diagnostics for ${preset.id}`).toHaveLength(0);
      expect(hlsl.fullHlsli).toContain('#include "material.hlsli"');
      expect(hlsl.fullHlsli).toContain(`struct ${hlsl.materialName}`);
      expect(hlsl.fullHlsli).toContain('evaluate_varying(material_context context, mesh mesh)');
      expect(hlsl.fullHlsli).toContain('evaluate_surface(material_context context, varying varying)');
      expect(hlsl.cppHeader).toContain(`class ${hlsl.materialName}`);

      // Determinism across reversed node/edge ordering
      const reversed: MaterialGraph = {
        materialName: graph.materialName,
        nodes: [...graph.nodes].reverse(),
        edges: [...graph.edges].reverse(),
      };
      const hlslReversed = compileMaterialGraph(reversed);
      expect(hlslReversed.fullHlsli).toBe(hlsl.fullHlsli);

      // GLSL ES 3.00 preview compilation
      const glsl = compileMaterialGraphToGlsl(graph);
      expect(glsl.ok, `GLSL compile failed for preset ${preset.id}`).toBe(true);
      expect(glsl.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
      expect(glsl.vertexShader.startsWith('#version 300 es')).toBe(true);
      expect(glsl.fragmentShader.startsWith('#version 300 es')).toBe(true);
      expect(glsl.fragmentShader).toContain('violet_dist_ggx');
      expect(glsl.fragmentShader).toContain('violet_aces_tonemap');
      expect(glsl.fragmentShader).toContain('out vec4 fragColor;');
      expect(glsl.uniforms.length).toBeGreaterThan(0);

      const glslReversed = compileMaterialGraphToGlsl(reversed);
      expect(glslReversed.fragmentShader).toBe(glsl.fragmentShader);
    }
  });

  it('wires preset-specific features accurately across HLSL and GLSL', () => {
    const standard = getMaterialPreset('standard_pbr').createGraph();
    const standardHlsl = compileMaterialGraph(standard);
    expect(standardHlsl.stats.usesTangentNormal).toBe(true);
    expect(standardHlsl.fullHlsli).toContain('ResourceDescriptorHeap[albedo_texture]');
    expect(standardHlsl.fullHlsli).toContain('ResourceDescriptorHeap[normal_texture]');

    const fresnel = getMaterialPreset('emissive_fresnel_rim').createGraph();
    const fresnelHlsl = compileMaterialGraph(fresnel);
    expect(fresnelHlsl.surfaceOnly).toContain('pow(1.0 - saturate(dot(');
    expect(fresnelHlsl.surfaceOnly).toContain('surface.emissive =');

    const dissolve = getMaterialPreset('alpha_cutoff_dissolve').createGraph();
    const dissolveHlsl = compileMaterialGraph(dissolve);
    const dissolveGlsl = compileMaterialGraphToGlsl(dissolve);
    expect(dissolveHlsl.fullHlsli).toContain('static float dissolve_opacity(');
    expect(dissolveHlsl.fullHlsli).toContain('static float dissolve_edge(');
    expect(dissolveGlsl.usesAlphaCutoff).toBe(true);
    expect(dissolveGlsl.fragmentShader).toContain('if (mat_opacity < 0.5) discard;');
    expect(dissolveGlsl.fragmentShader).toContain('violet_proc_noise(');

    const triplanar = getMaterialPreset('triplanar_detail').createGraph();
    const triplanarHlsl = compileMaterialGraph(triplanar);
    const triplanarGlsl = compileMaterialGraphToGlsl(triplanar);
    const heapLookups = triplanarHlsl.surfaceOnly.match(/ResourceDescriptorHeap\[detail_texture\]/g) ?? [];
    expect(heapLookups).toHaveLength(3);
    expect(triplanarHlsl.fullHlsli).toContain('static float3 triplanar_weights(');
    expect(triplanarGlsl.fragmentShader).toContain('vec3 triplanar_weights(');
    expect(triplanarGlsl.fragmentShader).not.toContain('float3(');
  });

  it('casts GLSL expressions and translates HLSL constructs accurately', () => {
    expect(castGlslExpression('x', 'float', 'float3')).toBe('vec3(x)');
    expect(castGlslExpression('v4', 'float4', 'float3')).toBe('v4.xyz');
    expect(castGlslExpression('v2', 'float2', 'float4')).toBe('vec4(v2, 0.0, 1.0)');
    expect(castGlslExpression('v3', 'float3', 'float')).toBe('v3.x');

    const translated = translateHlslBodyToGlsl(
      'float3 c = float3(atan2(a.y, a.x), fmod(b, 1.0), 0.0); return float4(c, 1.0);',
    );
    expect(translated).toContain('vec3 c = vec3(atan(a.y, a.x), mod(b, 1.0), 0.0);');
    expect(translated).toContain('return vec4(c, 1.0);');
  });

  it('reports cycles and missing output cleanly in GLSL compiler', () => {
    const emptyGlsl = compileMaterialGraphToGlsl({
      materialName: 'empty',
      nodes: [],
      edges: [],
    });
    expect(emptyGlsl.ok).toBe(false);
    expect(emptyGlsl.diagnostics[0]?.code).toBe('MISSING_OUTPUT');

    const cyclic: MaterialGraph = {
      materialName: 'cyclic',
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
    const cyclicGlsl = compileMaterialGraphToGlsl(cyclic);
    expect(cyclicGlsl.ok).toBe(false);
    expect(cyclicGlsl.diagnostics.some((d) => d.code === 'CYCLE_DETECTED')).toBe(true);
  });
});
