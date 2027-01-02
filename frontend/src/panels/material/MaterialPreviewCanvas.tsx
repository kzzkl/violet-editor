import React, { useEffect, useRef, useState } from 'react';
import { Box, Circle, Pause, Play, RotateCcw } from 'lucide-react';
import type { GlslCompileResult, GlslUniformBinding } from '@/material/glslCompiler';

export type PreviewMeshKind = 'sphere' | 'cube';

interface PreviewMeshData {
  positions: Float32Array;
  normals: Float32Array;
  tangents: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
}

interface GpuMeshBuffers {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  indexCount: number;
}

interface MaterialPreviewCanvasProps {
  glslResult: GlslCompileResult;
  canvasHeight?: number;
  /** When true, stretches to fill its flex parent (used in standalone Preview tab). */
  fillHeight?: boolean;
}

function createSphereMesh(latSegments = 36, lonSegments = 52): PreviewMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const tangents: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let lat = 0; lat <= latSegments; lat += 1) {
    const v = lat / latSegments;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let lon = 0; lon <= lonSegments; lon += 1) {
      const u = lon / lonSegments;
      const phi = u * Math.PI * 2;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const nx = sinT * cosP;
      const ny = cosT;
      const nz = sinT * sinP;

      positions.push(nx, ny, nz);
      normals.push(nx, ny, nz);
      // Tangent along +phi
      tangents.push(-sinP, 0, cosP, 1.0);
      uvs.push(u, 1.0 - v);
    }
  }

  const stride = lonSegments + 1;
  for (let lat = 0; lat < latSegments; lat += 1) {
    for (let lon = 0; lon < lonSegments; lon += 1) {
      const a = lat * stride + lon;
      const b = a + stride;
      indices.push(a, b, a + 1);
      indices.push(a + 1, b, b + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    tangents: new Float32Array(tangents),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function createCubeMesh(): PreviewMeshData {
  const s = 0.78;
  const faces: Array<{
    normal: [number, number, number];
    tangent: [number, number, number, number];
    corners: Array<[number, number, number]>;
  }> = [
    // +Z
    {
      normal: [0, 0, 1],
      tangent: [1, 0, 0, 1],
      corners: [
        [-s, -s, s],
        [s, -s, s],
        [s, s, s],
        [-s, s, s],
      ],
    },
    // -Z
    {
      normal: [0, 0, -1],
      tangent: [-1, 0, 0, 1],
      corners: [
        [s, -s, -s],
        [-s, -s, -s],
        [-s, s, -s],
        [s, s, -s],
      ],
    },
    // +X
    {
      normal: [1, 0, 0],
      tangent: [0, 0, -1, 1],
      corners: [
        [s, -s, s],
        [s, -s, -s],
        [s, s, -s],
        [s, s, s],
      ],
    },
    // -X
    {
      normal: [-1, 0, 0],
      tangent: [0, 0, 1, 1],
      corners: [
        [-s, -s, -s],
        [-s, -s, s],
        [-s, s, s],
        [-s, s, -s],
      ],
    },
    // +Y
    {
      normal: [0, 1, 0],
      tangent: [1, 0, 0, 1],
      corners: [
        [-s, s, s],
        [s, s, s],
        [s, s, -s],
        [-s, s, -s],
      ],
    },
    // -Y
    {
      normal: [0, -1, 0],
      tangent: [1, 0, 0, 1],
      corners: [
        [-s, -s, -s],
        [s, -s, -s],
        [s, -s, s],
        [-s, -s, s],
      ],
    },
  ];

  const positions: number[] = [];
  const normals: number[] = [];
  const tangents: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const faceUvs: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];

  faces.forEach((face, fi) => {
    const base = fi * 4;
    face.corners.forEach((c, ci) => {
      positions.push(c[0], c[1], c[2]);
      normals.push(face.normal[0], face.normal[1], face.normal[2]);
      tangents.push(face.tangent[0], face.tangent[1], face.tangent[2], face.tangent[3]);
      uvs.push(faceUvs[ci][0], faceUvs[ci][1]);
    });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    tangents: new Float32Array(tangents),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function createIdentityMat4(): Float32Array {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function perspectiveMat4(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ]);
}

function lookAtMat4(
  eye: [number, number, number],
  target: [number, number, number],
  up: [number, number, number],
): Float32Array {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen;
  xy /= xLen;
  xz /= xLen;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx,
    yx,
    zx,
    0,
    xy,
    yy,
    zy,
    0,
    xz,
    yz,
    zz,
    0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function uploadMesh(gl: WebGL2RenderingContext, data: PreviewMeshData): GpuMeshBuffers | null {
  const vao = gl.createVertexArray();
  if (!vao) return null;
  gl.bindVertexArray(vao);

  const buffers: WebGLBuffer[] = [];
  const bindAttrib = (loc: number, arr: Float32Array, size: number): boolean => {
    const buf = gl.createBuffer();
    if (!buf) return false;
    buffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return true;
  };

  if (
    !bindAttrib(0, data.positions, 3) ||
    !bindAttrib(1, data.normals, 3) ||
    !bindAttrib(2, data.tangents, 4) ||
    !bindAttrib(3, data.uvs, 2)
  ) {
    gl.bindVertexArray(null);
    return null;
  }

  const indexBuf = gl.createBuffer();
  if (!indexBuf) {
    gl.bindVertexArray(null);
    return null;
  }
  buffers.push(indexBuf);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, buffers, indexCount: data.indices.length };
}

function disposeMesh(gl: WebGL2RenderingContext, mesh: GpuMeshBuffers | null): void {
  if (!mesh) return;
  for (const buf of mesh.buffers) {
    gl.deleteBuffer(buf);
  }
  gl.deleteVertexArray(mesh.vao);
}

function compileProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): { program: WebGLProgram | null; error: string | null } {
  const compileShader = (type: number, src: string): { shader: WebGLShader | null; error: string | null } => {
    const shader = gl.createShader(type);
    if (!shader) return { shader: null, error: 'Failed to allocate WebGL shader.' };
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? 'Shader compilation error';
      gl.deleteShader(shader);
      return { shader: null, error: log.trim() };
    }
    return { shader, error: null };
  };

  const vert = compileShader(gl.VERTEX_SHADER, vertSrc);
  if (!vert.shader) return { program: null, error: vert.error };
  const frag = compileShader(gl.FRAGMENT_SHADER, fragSrc);
  if (!frag.shader) {
    gl.deleteShader(vert.shader);
    return { program: null, error: frag.error };
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert.shader);
    gl.deleteShader(frag.shader);
    return { program: null, error: 'Failed to allocate WebGL program.' };
  }
  gl.attachShader(program, vert.shader);
  gl.attachShader(program, frag.shader);
  gl.linkProgram(program);
  gl.deleteShader(vert.shader);
  gl.deleteShader(frag.shader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Program link error';
    gl.deleteProgram(program);
    return { program: null, error: log.trim() };
  }

  return { program, error: null };
}

export const MaterialPreviewCanvas: React.FC<MaterialPreviewCanvasProps> = ({
  glslResult,
  canvasHeight = 192,
  fillHeight = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const compiledFragSourceRef = useRef<string>('');
  const meshesRef = useRef<{ sphere: GpuMeshBuffers | null; cube: GpuMeshBuffers | null }>({
    sphere: null,
    cube: null,
  });

  // Keep per-frame camera/uniform state in refs (zero React re-renders during 60fps orbit/animation).
  const orbitRef = useRef({
    yaw: 0.65,
    pitch: 0.25,
    distance: 2.85,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  const uniformsRef = useRef<GlslUniformBinding[]>(glslResult.uniforms);
  const usesAlphaCutoffRef = useRef<boolean>(glslResult.usesAlphaCutoff);
  const meshKindRef = useRef<PreviewMeshKind>('sphere');
  const autoRotateRef = useRef<boolean>(true);

  const [meshKind, setMeshKind] = useState<PreviewMeshKind>('sphere');
  const [autoRotate, setAutoRotate] = useState(true);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [shaderError, setShaderError] = useState<string | null>(null);

  useEffect(() => {
    uniformsRef.current = glslResult.uniforms;
    usesAlphaCutoffRef.current = glslResult.usesAlphaCutoff;
  }, [glslResult.uniforms, glslResult.usesAlphaCutoff]);

  useEffect(() => {
    meshKindRef.current = meshKind;
  }, [meshKind]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  // Initialize WebGL2 context, meshes, and RAF loop once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    } catch {
      gl = null;
    }

    if (!gl) {
      setWebglUnavailable(true);
      return;
    }

    glRef.current = gl;
    meshesRef.current = {
      sphere: uploadMesh(gl, createSphereMesh()),
      cube: uploadMesh(gl, createCubeMesh()),
    };

    const modelMat = createIdentityMat4();
    let rafId = 0;
    let lastTs = performance.now();
    const startTs = lastTs;

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      const dt = Math.min((now - lastTs) * 0.001, 0.1);
      lastTs = now;

      const ctx = glRef.current;
      const program = programRef.current;
      if (!ctx || !program) return;

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(rect.width * dpr);
      const targetH = Math.floor(rect.height * dpr);
      if (targetW <= 0 || targetH <= 0) return;

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      if (autoRotateRef.current && !orbitRef.current.dragging) {
        orbitRef.current.yaw += dt * 0.45;
      }

      const { yaw, pitch, distance } = orbitRef.current;
      const cosPitch = Math.cos(pitch);
      const eye: [number, number, number] = [
        distance * cosPitch * Math.sin(yaw),
        distance * Math.sin(pitch),
        distance * cosPitch * Math.cos(yaw),
      ];

      const proj = perspectiveMat4((42 * Math.PI) / 180, targetW / targetH, 0.1, 40.0);
      const view = lookAtMat4(eye, [0, 0, 0], [0, 1, 0]);
      const viewProj = multiplyMat4(proj, view);

      ctx.viewport(0, 0, targetW, targetH);
      ctx.clearColor(0.065, 0.065, 0.088, 1.0);
      ctx.clear(ctx.COLOR_BUFFER_BIT | ctx.DEPTH_BUFFER_BIT);
      ctx.enable(ctx.DEPTH_TEST);
      if (usesAlphaCutoffRef.current) {
        ctx.disable(ctx.CULL_FACE);
      } else {
        ctx.enable(ctx.CULL_FACE);
        ctx.cullFace(ctx.BACK);
      }

      ctx.useProgram(program);

      const uModel = ctx.getUniformLocation(program, 'uModel');
      const uViewProj = ctx.getUniformLocation(program, 'uViewProj');
      const uCameraPos = ctx.getUniformLocation(program, 'uCameraPos');
      const uTime = ctx.getUniformLocation(program, 'uTime');

      if (uModel) ctx.uniformMatrix4fv(uModel, false, modelMat);
      if (uViewProj) ctx.uniformMatrix4fv(uViewProj, false, viewProj);
      if (uCameraPos) ctx.uniform3f(uCameraPos, eye[0], eye[1], eye[2]);
      if (uTime) ctx.uniform1f(uTime, (now - startTs) * 0.001);

      for (const binding of uniformsRef.current) {
        const loc = ctx.getUniformLocation(program, binding.uniformName);
        if (!loc) continue;
        if (binding.type === 'float') {
          ctx.uniform1f(loc, binding.value);
        } else if (binding.type === 'vec2') {
          ctx.uniform2f(loc, binding.value[0], binding.value[1]);
        } else if (binding.type === 'vec3') {
          ctx.uniform3f(loc, binding.value[0], binding.value[1], binding.value[2]);
        } else {
          ctx.uniform4f(loc, binding.value[0], binding.value[1], binding.value[2], binding.value[3]);
        }
      }

      const activeMesh =
        meshKindRef.current === 'cube' ? meshesRef.current.cube : meshesRef.current.sphere;
      if (activeMesh) {
        ctx.bindVertexArray(activeMesh.vao);
        ctx.drawElements(ctx.TRIANGLES, activeMesh.indexCount, ctx.UNSIGNED_SHORT, 0);
        ctx.bindVertexArray(null);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (programRef.current) {
        gl.deleteProgram(programRef.current);
        programRef.current = null;
      }
      disposeMesh(gl, meshesRef.current.sphere);
      disposeMesh(gl, meshesRef.current.cube);
      meshesRef.current = { sphere: null, cube: null };
      glRef.current = null;
      compiledFragSourceRef.current = '';
    };
  }, []);

  // Recompile WebGL2 shader only when generated GLSL source actually changes.
  useEffect(() => {
    const gl = glRef.current;
    if (!gl) return;

    if (!glslResult.ok) {
      setShaderError(
        glslResult.diagnostics.find((d) => d.severity === 'error')?.message ??
          'Graph has compilation errors.',
      );
      return;
    }

    if (glslResult.fragmentShader === compiledFragSourceRef.current && programRef.current) {
      setShaderError(null);
      return;
    }

    const { program, error } = compileProgram(
      gl,
      glslResult.vertexShader,
      glslResult.fragmentShader,
    );
    if (!program) {
      setShaderError(error ?? 'WebGL2 shader compile failed.');
      return;
    }

    if (programRef.current) {
      gl.deleteProgram(programRef.current);
    }
    programRef.current = program;
    compiledFragSourceRef.current = glslResult.fragmentShader;
    setShaderError(null);
  }, [glslResult.ok, glslResult.vertexShader, glslResult.fragmentShader, glslResult.diagnostics]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    orbitRef.current.dragging = true;
    orbitRef.current.lastX = e.clientX;
    orbitRef.current.lastY = e.clientY;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!orbitRef.current.dragging) return;
    const dx = e.clientX - orbitRef.current.lastX;
    const dy = e.clientY - orbitRef.current.lastY;
    orbitRef.current.lastX = e.clientX;
    orbitRef.current.lastY = e.clientY;
    orbitRef.current.yaw -= dx * 0.01;
    orbitRef.current.pitch = Math.max(
      -1.35,
      Math.min(1.35, orbitRef.current.pitch + dy * 0.01),
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    orbitRef.current.dragging = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    orbitRef.current.distance = Math.max(
      1.7,
      Math.min(6.0, orbitRef.current.distance + e.deltaY * 0.0025),
    );
  };

  const handleResetView = () => {
    orbitRef.current.yaw = 0.65;
    orbitRef.current.pitch = 0.25;
    orbitRef.current.distance = 2.85;
  };

  return (
    <div
      className={`flex flex-col bg-[#111117] ${
        fillHeight ? 'flex-1 min-h-0' : 'border-b border-zinc-800 shrink-0'
      }`}
    >
      <div className="flex items-center justify-between px-2 py-1 border-b border-zinc-800/80 bg-[#18181f]">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-300">
          WebGL2 PBR Preview
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Sphere preview mesh"
            onClick={() => setMeshKind('sphere')}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
              meshKind === 'sphere'
                ? 'bg-violet-600/30 text-violet-200 border border-violet-500/40'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            <Circle className="w-3 h-3" />
            Sphere
          </button>

          <button
            type="button"
            title="Cube preview mesh"
            onClick={() => setMeshKind('cube')}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
              meshKind === 'cube'
                ? 'bg-violet-600/30 text-violet-200 border border-violet-500/40'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            <Box className="w-3 h-3" />
            Cube
          </button>

          <button
            type="button"
            title={autoRotate ? 'Pause auto-rotate' : 'Resume auto-rotate'}
            onClick={() => setAutoRotate((v) => !v)}
            className={`p-1 rounded cursor-pointer ${
              autoRotate
                ? 'bg-zinc-800 text-violet-300'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          </button>

          <button
            type="button"
            title="Reset orbit camera"
            onClick={handleResetView}
            className="p-1 rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div
        className={`relative w-full bg-[#101016] overflow-hidden ${fillHeight ? 'flex-1 min-h-0' : ''}`}
        style={fillHeight ? undefined : { height: canvasHeight }}
      >
        {webglUnavailable ? (
          <div className="flex flex-col items-center justify-center h-full px-4 text-center text-[11px] text-zinc-400">
            <span className="font-medium text-zinc-300">WebGL2 Preview Unavailable</span>
            <span className="text-[10px] text-zinc-500 mt-1">
              WebGL2 context could not be initialized in this environment. HLSL codegen continues
              normally.
            </span>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              className="block w-full h-full cursor-grab active:cursor-grabbing"
            />
            {shaderError && (
              <div className="absolute inset-x-2 bottom-2 max-h-20 overflow-y-auto px-2 py-1 rounded bg-rose-950/90 border border-rose-500/40 text-[10px] font-mono text-rose-200">
                {shaderError}
              </div>
            )}
            <div className="pointer-events-none absolute left-2 bottom-1.5 text-[9px] font-mono text-zinc-500">
              Drag to orbit · Scroll to zoom
            </div>
          </>
        )}
      </div>
    </div>
  );
};
