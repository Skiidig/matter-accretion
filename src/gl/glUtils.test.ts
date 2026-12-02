import { describe, expect, it } from 'vitest';
import { buildProgram } from './glUtils';

interface ShaderRecord {
  id: number;
  type: number;
  source: string;
  compiled: boolean;
}

function fakeGl(options: {
  vertexCompiles?: boolean;
  fragmentCompiles?: boolean;
  programAvailable?: boolean;
  linkSucceeds?: boolean;
  linkThrows?: boolean;
} = {}) {
  const state = {
    shaders: [] as ShaderRecord[],
    deletedShaders: [] as number[],
    createdPrograms: 0,
    deletedPrograms: 0,
    linkCalls: 0,
  };
  let nextShader = 0;

  const gl = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    createShader(type: number) {
      const shader: ShaderRecord = { id: (nextShader += 1), type, source: '', compiled: false };
      state.shaders.push(shader);
      return shader as unknown as WebGLShader;
    },
    shaderSource(shader: WebGLShader, source: string) {
      (shader as unknown as ShaderRecord).source = source;
    },
    compileShader(shader: WebGLShader) {
      const record = shader as unknown as ShaderRecord;
      record.compiled = record.type === gl.VERTEX_SHADER
        ? (options.vertexCompiles ?? true)
        : (options.fragmentCompiles ?? true);
    },
    getShaderParameter(shader: WebGLShader) {
      return (shader as unknown as ShaderRecord).compiled;
    },
    getShaderInfoLog() {
      return 'fragment exploded';
    },
    deleteShader(shader: WebGLShader) {
      state.deletedShaders.push((shader as unknown as ShaderRecord).id);
    },
    createProgram() {
      state.createdPrograms += 1;
      return options.programAvailable === false ? null : ({ id: 100 } as unknown as WebGLProgram);
    },
    attachShader() {},
    linkProgram() {
      state.linkCalls += 1;
      if (options.linkThrows) throw new Error('link crashed');
    },
    getProgramParameter() {
      return options.linkSucceeds ?? true;
    },
    getProgramInfoLog() {
      return 'link failed';
    },
    deleteProgram() {
      state.deletedPrograms += 1;
    },
    getUniformLocation() {
      return null;
    },
  };

  return { gl: gl as unknown as WebGL2RenderingContext, state };
}

describe('buildProgram shader cleanup', () => {
  it('deletes both shaders and keeps a linked program on success', () => {
    const { gl, state } = fakeGl();
    const result = buildProgram(gl, 'vertex', 'fragment', 'test', ['uA']);
    expect(result.program).toBeTruthy();
    expect(state.deletedShaders).toEqual([1, 2]);
    expect(state.deletedPrograms).toBe(0);
    expect(state.linkCalls).toBe(1);
  });

  it('deletes the already-compiled vertex shader when fragment compilation fails', () => {
    const { gl, state } = fakeGl({ fragmentCompiles: false });
    expect(() => buildProgram(gl, 'vertex', 'fragment', 'test', [])).toThrow(/fragment shader failed to compile/);
    // 1 is the vertex shader released by buildProgram, 2 the failed fragment.
    expect(state.deletedShaders.sort()).toEqual([1, 2]);
    expect(state.createdPrograms).toBe(0);
  });

  it('deletes the failed vertex shader and never creates a fragment shader', () => {
    const { gl, state } = fakeGl({ vertexCompiles: false });
    expect(() => buildProgram(gl, 'vertex', 'fragment', 'test', [])).toThrow(/vertex shader failed to compile/);
    expect(state.deletedShaders).toEqual([1]);
    expect(state.createdPrograms).toBe(0);
  });

  it('deletes both shaders when the program cannot be created', () => {
    const { gl, state } = fakeGl({ programAvailable: false });
    expect(() => buildProgram(gl, 'vertex', 'fragment', 'test', [])).toThrow(/Could not create test program/);
    expect(state.deletedShaders).toEqual([1, 2]);
    expect(state.createdPrograms).toBe(1);
  });

  it('deletes both shaders and the program when linking fails', () => {
    const { gl, state } = fakeGl({ linkSucceeds: false });
    expect(() => buildProgram(gl, 'vertex', 'fragment', 'test', [])).toThrow(/failed to link/);
    expect(state.deletedShaders).toEqual([1, 2]);
    expect(state.deletedPrograms).toBe(1);
  });

  it('deletes both shaders and the program when linking throws', () => {
    const { gl, state } = fakeGl({ linkThrows: true });
    expect(() => buildProgram(gl, 'vertex', 'fragment', 'test', [])).toThrow(/link crashed/);
    expect(state.deletedShaders).toEqual([1, 2]);
    expect(state.deletedPrograms).toBe(1);
  });
});
