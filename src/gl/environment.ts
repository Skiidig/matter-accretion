/**
 * Reconstructed procedural studio environment for MATTER (MAT-REC-004).
 *
 * Generates a 1024 x 512 equirectangular HDR studio room on the CPU using
 * smooth gradient-based directional scrims, a cool-dark architectural dome,
 * soft directional fill, and feathered oblique rim lighting.
 *
 * Key properties:
 * - Zero hard rectangular softboxes, zero KEY_GAP, zero laser strips/horizon.
 * - Zero idle warm/amber contamination (alpha is strictly 0 everywhere).
 * - Full CPU linear mipmap pyramid uploaded explicitly for both RGBA16F and
 *   dithered gamma-2.2 RGBA8, ensuring tight format parity across devices.
 */

export const ENV_WIDTH = 1024;
export const ENV_HEIGHT = 512;
export const RGBA8_MAX = 4.5;

const PI = Math.PI;
const TAU = PI * 2;

export interface StudioProfile {
  keyPeak: number;
  keySigmaU: number;
  keySigmaV: number;
  fillPeak: number;
  rimPeak: number;
  domeFloor: number;
  domeMid: number;
  domeZenith: number;
  bouncePeak: number;
}

export const DEFAULT_STUDIO_PROFILE: StudioProfile = {
  keyPeak: 2.25,
  keySigmaU: 0.37,
  keySigmaV: 0.25,
  fillPeak: 0.17,
  rimPeak: 0.56,
  domeFloor: 0.010,
  domeMid: 0.025,
  domeZenith: 0.046,
  bouncePeak: 0.036,
};

export interface BakedEnvironment {
  texture: WebGLTexture;
  format: 'RGBA16F' | 'RGBA8';
  width: number;
  height: number;
  scale: number;
  gamma: number;
  bakeMs: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Key direction kept aligned with KEY_C in materialCommon.glsl.
const KEY_DIR = normalize({ x: -0.55, y: 0.62, z: 0.56 });
const KEY_RIGHT = normalize({ x: KEY_DIR.z, y: 0, z: -KEY_DIR.x });
const KEY_UP = normalize({
  x: KEY_DIR.y * KEY_RIGHT.z - KEY_DIR.z * KEY_RIGHT.y,
  y: KEY_DIR.z * KEY_RIGHT.x - KEY_DIR.x * KEY_RIGHT.z,
  z: KEY_DIR.x * KEY_RIGHT.y - KEY_DIR.y * KEY_RIGHT.x,
});

const FILL_DIR = normalize({ x: 0.78, y: -0.05, z: 0.52 });
const RIM_DIR = normalize({ x: 0.28, y: 0.72, z: -0.62 });
const BOUNCE_DIR = normalize({ x: 0.0, y: -0.78, z: 0.62 });

export function generateStudioEnvironmentData(
  width: number,
  height: number,
  profile: StudioProfile = DEFAULT_STUDIO_PROFILE,
): Float32Array {
  const cosTheta = new Float64Array(width);
  const sinTheta = new Float64Array(width);
  for (let x = 0; x < width; x += 1) {
    const u = (x + 0.5) / width;
    const theta = (u - 0.5) * TAU;
    cosTheta[x] = Math.cos(theta);
    sinTheta[x] = Math.sin(theta);
  }

  const cosPhi = new Float64Array(height);
  const sinPhi = new Float64Array(height);
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    const phi = v * PI;
    cosPhi[y] = Math.cos(phi);
    sinPhi[y] = Math.sin(phi);
  }

  const data = new Float32Array(width * height * 4);
  const invKeyU2 = 1 / (profile.keySigmaU * profile.keySigmaU);
  const invKeyV2 = 1 / (profile.keySigmaV * profile.keySigmaV);

  let idx = 0;
  for (let y = 0; y < height; y += 1) {
    const sp = sinPhi[y]!;
    const dy = cosPhi[y]!;

    // Smooth architectural dome gradient: cool slate floor -> mid-wall -> zenith.
    const upBlend = smoothstep(-0.85, 0.15, dy);
    const zenithBlend = smoothstep(0.05, 0.92, dy);
    const domeBase =
      profile.domeFloor * (1 - upBlend) +
      profile.domeMid * upBlend * (1 - zenithBlend) +
      profile.domeZenith * zenithBlend;

    for (let x = 0; x < width; x += 1) {
      const dx = sp * cosTheta[x]!;
      const dz = sp * sinTheta[x]!;
      const dir = { x: dx, y: dy, z: dz };

      // Gentle architectural wall wrap so no hemisphere is flat.
      const wallWrap = 0.85 + 0.15 * (0.5 + 0.5 * dz);
      let r = domeBase * 0.92 * wallWrap;
      let g = domeBase * 0.98 * wallWrap;
      let b = domeBase * 1.12 * wallWrap;

      // 1. Broad directional key scrim (smooth elliptical angular Gaussian).
      const keyForward = dot(dir, KEY_DIR);
      if (keyForward > -0.2) {
        const ku = Math.atan2(dot(dir, KEY_RIGHT), Math.max(keyForward, 1e-4));
        const kv = Math.atan2(dot(dir, KEY_UP), Math.max(keyForward, 1e-4));
        const backFade = smoothstep(-0.2, 0.25, keyForward);
        const keyWeight =
          backFade * Math.exp(-(ku * ku * invKeyU2 + kv * kv * invKeyV2));
        // Subtle soft outer halo around the key scrim.
        const keyHalo =
          backFade * 0.14 * Math.exp(-(ku * ku * invKeyU2 * 0.28 + kv * kv * invKeyV2 * 0.28));
        const k = profile.keyPeak * (keyWeight + keyHalo);
        r += k * 0.97;
        g += k * 0.99;
        b += k * 1.03;
      }

      // 2. Broad cool-slate fill wall on the right/shadow side.
      const fillCos = Math.max(0, dot(dir, FILL_DIR));
      const fillLobe = Math.pow(fillCos, 2.4) * profile.fillPeak;
      r += fillLobe * 0.78;
      g += fillLobe * 0.88;
      b += fillLobe * 1.04;

      // 3. Soft feathered oblique rim sweep for silhouette separation.
      const rimCos = Math.max(0, dot(dir, RIM_DIR));
      const rimLobe = Math.pow(rimCos, 8.0) * profile.rimPeak;
      r += rimLobe * 0.86;
      g += rimLobe * 0.93;
      b += rimLobe * 1.04;

      // 4. Subtle lower-front architectural bounce for underside volume.
      const bounceCos = Math.max(0, dot(dir, BOUNCE_DIR));
      const bounceLobe = Math.pow(bounceCos, 2.0) * profile.bouncePeak;
      r += bounceLobe * 0.72;
      g += bounceLobe * 0.80;
      b += bounceLobe * 0.94;

      data[idx] = Math.min(RGBA8_MAX, r);
      data[idx + 1] = Math.min(RGBA8_MAX, g);
      data[idx + 2] = Math.min(RGBA8_MAX, b);
      // Alpha is strictly 0 everywhere: no idle warm/amber contamination.
      data[idx + 3] = 0;
      idx += 4;
    }
  }

  return data;
}

/**
 * Box-filter 2x downsample in linear HDR space.
 * Wraps horizontally across u = 0/1 and clamps vertically at the poles.
 */
export function downsampleLinear2x(
  src: Float32Array,
  srcW: number,
  srcH: number,
): Float32Array {
  const dstW = Math.max(1, srcW >> 1);
  const dstH = Math.max(1, srcH >> 1);
  const dst = new Float32Array(dstW * dstH * 4);

  for (let y = 0; y < dstH; y += 1) {
    const sy0 = Math.min(srcH - 1, y * 2);
    const sy1 = Math.min(srcH - 1, y * 2 + 1);
    for (let x = 0; x < dstW; x += 1) {
      const sx0 = (x * 2) % srcW;
      const sx1 = (x * 2 + 1) % srcW;

      const i00 = (sy0 * srcW + sx0) * 4;
      const i10 = (sy0 * srcW + sx1) * 4;
      const i01 = (sy1 * srcW + sx0) * 4;
      const i11 = (sy1 * srcW + sx1) * 4;
      const o = (y * dstW + x) * 4;

      dst[o] = 0.25 * (src[i00]! + src[i10]! + src[i01]! + src[i11]!);
      dst[o + 1] = 0.25 * (src[i00 + 1]! + src[i10 + 1]! + src[i01 + 1]! + src[i11 + 1]!);
      dst[o + 2] = 0.25 * (src[i00 + 2]! + src[i10 + 2]! + src[i01 + 2]! + src[i11 + 2]!);
      dst[o + 3] = 0.25 * (src[i00 + 3]! + src[i10 + 3]! + src[i01 + 3]! + src[i11 + 3]!);
    }
  }

  return dst;
}

const BAYER4 = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

/**
 * Encode one linear HDR mip level into dithered gamma-2.2 RGBA8.
 */
export function encodeRgba8Level(
  linear: Float32Array,
  width: number,
  height: number,
  maxVal = RGBA8_MAX,
): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const invGamma = 1 / 2.2;
  const invMax = 1 / Math.max(maxVal, 1e-4);

  for (let y = 0; y < height; y += 1) {
    const by = (y & 3) * 4;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const dither = (BAYER4[by + (x & 3)]! - 0.5) * 0.9;
      for (let c = 0; c < 3; c += 1) {
        const norm = Math.min(1, Math.max(0, linear[i + c]! * invMax));
        const q = Math.round(255 * Math.pow(norm, invGamma) + dither);
        out[i + c] = Math.min(255, Math.max(0, q));
      }
      out[i + 3] = Math.round(255 * Math.min(1, Math.max(0, linear[i + 3]!)));
    }
  }
  return out;
}

function buildMipPyramid(
  base: Float32Array,
  width: number,
  height: number,
): Array<{ width: number; height: number; data: Float32Array }> {
  const levels: Array<{ width: number; height: number; data: Float32Array }> = [
    { width, height, data: base },
  ];
  let w = width;
  let h = height;
  let curr = base;
  while (w > 1 || h > 1) {
    const next = downsampleLinear2x(curr, w, h);
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    levels.push({ width: w, height: h, data: next });
    curr = next;
  }
  return levels;
}

function clearGlErrors(gl: WebGL2RenderingContext): void {
  while (gl.getError() !== gl.NO_ERROR) {
    // Drain prior state.
  }
}

function setTextureParameters(
  gl: WebGL2RenderingContext,
  maxLevel: number,
): void {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLevel);
}

function uploadFloatPyramid(
  gl: WebGL2RenderingContext,
  levels: Array<{ width: number; height: number; data: Float32Array }>,
): WebGLTexture | null {
  clearGlErrors(gl);
  const texture = gl.createTexture();
  if (!texture) return null;

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  for (let level = 0; level < levels.length; level += 1) {
    const item = levels[level]!;
    gl.texImage2D(
      gl.TEXTURE_2D,
      level,
      gl.RGBA16F,
      item.width,
      item.height,
      0,
      gl.RGBA,
      gl.FLOAT,
      item.data,
    );
  }
  setTextureParameters(gl, levels.length - 1);

  if (gl.getError() !== gl.NO_ERROR) {
    gl.deleteTexture(texture);
    return null;
  }
  return texture;
}

function uploadRgba8Pyramid(
  gl: WebGL2RenderingContext,
  levels: Array<{ width: number; height: number; data: Float32Array }>,
): WebGLTexture | null {
  clearGlErrors(gl);
  const texture = gl.createTexture();
  if (!texture) return null;

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (let level = 0; level < levels.length; level += 1) {
    const item = levels[level]!;
    const encoded = encodeRgba8Level(
      item.data,
      item.width,
      item.height,
      RGBA8_MAX,
    );
    gl.texImage2D(
      gl.TEXTURE_2D,
      level,
      gl.RGBA8,
      item.width,
      item.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      encoded,
    );
  }
  setTextureParameters(gl, levels.length - 1);

  if (gl.getError() !== gl.NO_ERROR) {
    gl.deleteTexture(texture);
    return null;
  }
  return texture;
}

export function bakeStudioEnvironment(
  gl: WebGL2RenderingContext,
  options?: { forceRgba8?: boolean; profile?: StudioProfile },
): BakedEnvironment {
  const startedAt = performance.now();
  const base = generateStudioEnvironmentData(
    ENV_WIDTH,
    ENV_HEIGHT,
    options?.profile ?? DEFAULT_STUDIO_PROFILE,
  );
  const levels = buildMipPyramid(base, ENV_WIDTH, ENV_HEIGHT);

  const floatCapable =
    !options?.forceRgba8 && gl.getExtension('EXT_color_buffer_float') !== null;

  if (floatCapable) {
    const texture = uploadFloatPyramid(gl, levels);
    if (texture) {
      return {
        texture,
        format: 'RGBA16F',
        width: ENV_WIDTH,
        height: ENV_HEIGHT,
        scale: 1,
        gamma: 1,
        bakeMs: performance.now() - startedAt,
      };
    }
  }

  const texture = uploadRgba8Pyramid(gl, levels);
  if (!texture) {
    throw new Error('Could not upload the baked studio environment.');
  }

  return {
    texture,
    format: 'RGBA8',
    width: ENV_WIDTH,
    height: ENV_HEIGHT,
    scale: RGBA8_MAX,
    gamma: 2.2,
    bakeMs: performance.now() - startedAt,
  };
}
