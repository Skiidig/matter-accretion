import { describe, expect, it } from 'vitest';
import { acquireCaptureTarget, createResourceLedger, requireResource, withCaptureTarget } from './resources';

function fakeCaptureGl({ framebufferAvailable = true } = {}) {
  const calls = { textures: 0, framebuffers: 0, deletedTextures: 0, deletedFramebuffers: 0 };
  return {
    calls,
    createTexture(): WebGLTexture | null {
      calls.textures += 1;
      return { kind: 'texture' } as unknown as WebGLTexture;
    },
    deleteTexture() { calls.deletedTextures += 1; },
    createFramebuffer() {
      calls.framebuffers += 1;
      return framebufferAvailable ? ({ kind: 'framebuffer' } as unknown as WebGLFramebuffer) : null;
    },
    deleteFramebuffer() { calls.deletedFramebuffers += 1; },
  };
}

describe('createResourceLedger', () => {
  it('releases every tracked resource in reverse order', () => {
    const ledger = createResourceLedger();
    const released: string[] = [];
    ledger.track('a', (value) => released.push(value));
    ledger.track('b', (value) => released.push(value));
    ledger.track('c', (value) => released.push(value));
    ledger.releaseAll();
    expect(released).toEqual(['c', 'b', 'a']);
  });

  it('releases earlier resources when a later allocation fails', () => {
    const ledger = createResourceLedger();
    const released: string[] = [];
    let failure: unknown;
    try {
      ledger.track('texture', (value) => released.push(value));
      ledger.track('program', (value) => released.push(value));
      requireResource(null);
    } catch (error) {
      failure = error;
      ledger.releaseAll();
    }
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/allocation failed/i);
    expect(released).toEqual(['program', 'texture']);
  });

  it('is idempotent and skips forgotten resources', () => {
    const ledger = createResourceLedger();
    const released: string[] = [];
    ledger.track('pack', (value) => released.push(value));
    ledger.forget('pack');
    ledger.track('kept', (value) => released.push(value));
    ledger.releaseAll();
    ledger.releaseAll();
    expect(released).toEqual(['kept']);
  });

  it('does not let a throwing release block the remaining cleanup', () => {
    const ledger = createResourceLedger();
    const released: string[] = [];
    ledger.track('bad', () => { throw new Error('driver refused'); });
    ledger.track('good', (value) => released.push(value));
    expect(() => ledger.releaseAll()).not.toThrow();
    expect(released).toEqual(['good']);
  });

  it('releases a resource tracked after the ledger closed', () => {
    const ledger = createResourceLedger();
    const released: string[] = [];
    ledger.releaseAll();
    ledger.track('late', (value) => released.push(value));
    expect(released).toEqual(['late']);
  });
});

describe('requireResource', () => {
  it('passes through a real allocation', () => {
    const value = { id: 1 };
    expect(requireResource(value)).toBe(value);
  });

  it('throws on a null allocation', () => {
    expect(() => requireResource(null)).toThrow(/allocation failed/i);
  });
});

describe('acquireCaptureTarget', () => {
  it('allocates both resources and releases them exactly once', () => {
    const gl = fakeCaptureGl();
    const target = acquireCaptureTarget(gl);
    expect(target.texture).toBeTruthy();
    expect(target.framebuffer).toBeTruthy();
    target.release();
    target.release();
    expect(gl.calls).toMatchObject({ textures: 1, framebuffers: 1, deletedTextures: 1, deletedFramebuffers: 1 });
  });

  it('releases the texture when framebuffer creation fails', () => {
    const gl = fakeCaptureGl({ framebufferAvailable: false });
    expect(() => acquireCaptureTarget(gl)).toThrow(/allocation failed/i);
    expect(gl.calls).toMatchObject({ textures: 1, framebuffers: 1, deletedTextures: 1, deletedFramebuffers: 0 });
  });

  it('does not attempt a texture release when texture creation failed', () => {
    const gl = fakeCaptureGl();
    gl.createTexture = () => null;
    expect(() => acquireCaptureTarget(gl)).toThrow(/allocation failed/i);
    expect(gl.calls).toMatchObject({ deletedTextures: 0, deletedFramebuffers: 0, framebuffers: 0 });
  });
});

function fakeBindingGl({ framebufferAvailable = true } = {}) {
  const calls: string[] = [];
  const beforeFramebuffer = { name: 'before-fbo' } as unknown as WebGLFramebuffer;
  const beforeTexture = { name: 'before-tex' } as unknown as WebGLTexture;
  const beforeUnit = 33985;
  const label = (resource: unknown) => (resource as { name?: string } | null)?.name ?? 'null';

  const gl = {
    FRAMEBUFFER: 36160,
    FRAMEBUFFER_BINDING: 36006,
    ACTIVE_TEXTURE: 34016,
    TEXTURE_BINDING_2D: 32873,
    TEXTURE_2D: 3553,
    currentFramebuffer: beforeFramebuffer as WebGLFramebuffer | null,
    currentTexture: beforeTexture as WebGLTexture | null,
    currentUnit: beforeUnit,
    getParameter(pname: number) {
      if (pname === 36006) return gl.currentFramebuffer;
      if (pname === 34016) return gl.currentUnit;
      if (pname === 32873) return gl.currentTexture;
      return null;
    },
    bindFramebuffer(_target: number, framebuffer: WebGLFramebuffer | null) {
      gl.currentFramebuffer = framebuffer;
      calls.push('bindFramebuffer:' + label(framebuffer));
    },
    activeTexture(unit: number) {
      gl.currentUnit = unit;
      calls.push('activeTexture:' + unit);
    },
    bindTexture(_target: number, texture: WebGLTexture | null) {
      gl.currentTexture = texture;
      calls.push('bindTexture:' + label(texture));
    },
    createTexture() {
      return { name: 'capture-tex' } as unknown as WebGLTexture;
    },
    deleteTexture(texture: WebGLTexture | null) {
      calls.push('deleteTexture:' + label(texture));
    },
    createFramebuffer() {
      return framebufferAvailable ? ({ name: 'capture-fbo' } as unknown as WebGLFramebuffer) : null;
    },
    deleteFramebuffer(framebuffer: WebGLFramebuffer | null) {
      calls.push('deleteFramebuffer:' + label(framebuffer));
    },
  };

  return {
    gl: gl as unknown as WebGL2RenderingContext,
    calls,
    beforeFramebuffer,
    beforeTexture,
    beforeUnit,
  };
}

describe('withCaptureTarget', () => {
  it('restores framebuffer, active unit and 2D binding, then releases the pair', () => {
    const fake = fakeBindingGl();
    const result = withCaptureTarget(fake.gl, (target) => {
      expect(target.texture).toBeTruthy();
      expect(target.framebuffer).toBeTruthy();
      return 'captured';
    });
    expect(result).toBe('captured');
    expect(fake.gl.getParameter(36006)).toBe(fake.beforeFramebuffer);
    expect(fake.gl.getParameter(34016)).toBe(fake.beforeUnit);
    expect(fake.gl.getParameter(32873)).toBe(fake.beforeTexture);
    expect(fake.calls).toContain('deleteFramebuffer:capture-fbo');
    expect(fake.calls).toContain('deleteTexture:capture-tex');
    const restoreAt = fake.calls.findIndex((call) => call === 'bindFramebuffer:before-fbo');
    const releaseAt = fake.calls.findIndex((call) => call === 'deleteFramebuffer:capture-fbo');
    expect(restoreAt).toBeGreaterThanOrEqual(0);
    expect(releaseAt).toBeGreaterThan(restoreAt);
  });

  it('restores bindings and releases the pair when the CPU readback allocation fails', () => {
    const fake = fakeBindingGl();
    expect(() => withCaptureTarget(fake.gl, () => {
      // Mirrors `new Uint8Array(width * height * 4)` throwing before readback.
      throw new RangeError('Invalid typed array length');
    })).toThrow(RangeError);
    expect(fake.gl.getParameter(36006)).toBe(fake.beforeFramebuffer);
    expect(fake.gl.getParameter(34016)).toBe(fake.beforeUnit);
    expect(fake.gl.getParameter(32873)).toBe(fake.beforeTexture);
    expect(fake.calls).toContain('deleteFramebuffer:capture-fbo');
    expect(fake.calls).toContain('deleteTexture:capture-tex');
  });

  it('does not bind or restore anything when the framebuffer allocation fails', () => {
    const fake = fakeBindingGl({ framebufferAvailable: false });
    expect(() => withCaptureTarget(fake.gl, () => 'unreachable')).toThrow(/allocation failed/i);
    expect(fake.calls).toEqual(['deleteTexture:capture-tex']);
    expect(fake.gl.getParameter(36006)).toBe(fake.beforeFramebuffer);
  });
});
