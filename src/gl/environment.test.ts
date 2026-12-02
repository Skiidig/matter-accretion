import { describe, expect, it } from 'vitest';
import {
  RGBA8_MAX,
  downsampleLinear2x,
  encodeRgba8Level,
  generateStudioEnvironmentData,
} from './environment';

describe('studio environment reconstruction', () => {
  it('generates smooth, non-negative, alpha-zero radiance bounded by RGBA8_MAX', () => {
    const width = 128;
    const height = 64;
    const data = generateStudioEnvironmentData(width, height);
    expect(data.length).toBe(width * height * 4);

    let minLum = Infinity;
    let maxChan = 0;
    let maxStepJump = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        const a = data[i + 3]!;

        expect(Number.isFinite(r)).toBe(true);
        expect(Number.isFinite(g)).toBe(true);
        expect(Number.isFinite(b)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(b).toBeGreaterThanOrEqual(0);
        // Zero warm/alpha contamination at idle.
        expect(a).toBe(0);

        maxChan = Math.max(maxChan, r, g, b);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum < minLum) minLum = lum;

        // Check smoothness against right neighbor (wrapping horizontally).
        const nx = (x + 1) % width;
        const ni = (y * width + nx) * 4;
        const nLum = 0.2126 * data[ni]! + 0.7152 * data[ni + 1]! + 0.0722 * data[ni + 2]!;
        maxStepJump = Math.max(maxStepJump, Math.abs(lum - nLum));
      }
    }

    expect(minLum).toBeGreaterThanOrEqual(0.008);
    expect(maxChan).toBeLessThanOrEqual(RGBA8_MAX);
    // No hard softbox/KEY_GAP discontinuities.
    expect(maxStepJump).toBeLessThan(0.5);
  });

  it('downsamples linear levels preserving total energy and horizontal wrap', () => {
    const w = 16;
    const h = 8;
    const src = generateStudioEnvironmentData(w, h);
    const dst = downsampleLinear2x(src, w, h);
    expect(dst.length).toBe((w / 2) * (h / 2) * 4);

    let sumSrc = 0;
    for (let i = 0; i < src.length; i += 4) {
      sumSrc += src[i]! + src[i + 1]! + src[i + 2]!;
    }
    let sumDst = 0;
    for (let i = 0; i < dst.length; i += 4) {
      sumDst += dst[i]! + dst[i + 1]! + dst[i + 2]!;
      expect(dst[i + 3]).toBe(0);
    }

    const meanSrc = sumSrc / (w * h);
    const meanDst = sumDst / ((w / 2) * (h / 2));
    expect(Math.abs(meanSrc - meanDst)).toBeLessThan(1e-5);
  });

  it('encodes RGBA8 levels with gamma 2.2 within tight linear round-trip tolerance', () => {
    const w = 8;
    const h = 4;
    const linear = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const val = 0.1 + (i / (w * h)) * 2.5;
      linear[i * 4] = val;
      linear[i * 4 + 1] = val * 0.95;
      linear[i * 4 + 2] = val * 1.05;
      linear[i * 4 + 3] = 0;
    }
    const encoded = encodeRgba8Level(linear, w, h, RGBA8_MAX);
    expect(encoded.length).toBe(w * h * 4);

    let maxErr = 0;
    for (let i = 0; i < w * h * 4; i += 4) {
      expect(encoded[i + 3]).toBe(0);
      for (let c = 0; c < 3; c += 1) {
        const decoded = Math.pow(encoded[i + c]! / 255, 2.2) * RGBA8_MAX;
        maxErr = Math.max(maxErr, Math.abs(decoded - linear[i + c]!));
      }
    }
    expect(maxErr).toBeLessThan(0.025);
  });
});
