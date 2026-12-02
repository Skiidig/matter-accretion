import { describe, expect, it } from 'vitest';
import { MaterialEvolver, particleBudget, textMaskRects } from './material';
import { readExperienceParams } from './query';

describe('material evolver', () => {
  it('follows a rising target faster than a falling one', () => {
    const rising = new MaterialEvolver();
    for (let i = 0; i < 30; i += 1) rising.step(1, 0, 1 / 60);

    const falling = new MaterialEvolver();
    falling.reset(1, 0);
    for (let i = 0; i < 30; i += 1) falling.step(0, 0, 1 / 60);

    expect(rising.dispersion).toBeGreaterThan(0.8);
    expect(falling.dispersion).toBeGreaterThan(0.4);
    expect(rising.dispersion).toBeGreaterThan(falling.dispersion);
  });

  it('never leaves [0,1] and settles on its target', () => {
    const evolver = new MaterialEvolver();
    evolver.step(4, 3, 0.5);
    expect(evolver.dispersion).toBeLessThanOrEqual(1);
    expect(evolver.residual).toBeLessThanOrEqual(1);
    for (let i = 0; i < 600; i += 1) evolver.step(0, 0, 1 / 60);
    expect(evolver.dispersion).toBeLessThan(0.001);
    expect(evolver.residual).toBeLessThan(0.001);
  });
});

describe('particle budget', () => {
  it('is 55 000 at the reference frame and clamps at the edges', () => {
    expect(particleBudget(1920, 1080)).toBe(55_000);
    expect(particleBudget(320, 200)).toBe(20_000);
    expect(particleBudget(3840, 2160)).toBe(75_000);
  });
});

describe('text mask rects', () => {
  it('maps CSS rects to NDC with y up', () => {
    const mask = textMaskRects(
      [{ left: 100, top: 200, right: 400, bottom: 400 }],
      1000,
      1000,
    );
    expect(mask.count).toBe(1);
    expect(mask.data[0]).toBeCloseTo(-0.82, 4);
    expect(mask.data[1]).toBeCloseTo(0.18, 4);
    expect(mask.data[2]).toBeCloseTo(-0.18, 4);
    expect(mask.data[3]).toBeCloseTo(0.62, 4);
  });

  it('skips off-screen rects and respects the limit', () => {
    const mask = textMaskRects(
      [
        { left: -500, top: -500, right: -10, bottom: -10 },
        { left: 0, top: 0, right: 10, bottom: 10 },
      ],
      1000,
      1000,
      1,
    );
    expect(mask.count).toBe(1);
    expect(mask.data[2]).toBeGreaterThan(mask.data[0]!);
  });
});

describe('study URL parameters', () => {
  it('reads a preset as a frozen study', () => {
    const params = readExperienceParams('?state=cont');
    expect(params.preset).toBe('cont');
    expect(params.frozen).toBe(true);
    expect(params.manualDispersion).toBeNull();
  });

  it('reads manual dispersion and energy, clamped', () => {
    const params = readExperienceParams('?d=0.55&e=0.8');
    expect(params.manualDispersion).toBe(0.55);
    expect(params.manualEnergy).toBe(0.8);
    expect(params.frozen).toBe(true);

    const clamped = readExperienceParams('?d=4&e=-2');
    expect(clamped.manualDispersion).toBe(1);
    expect(clamped.manualEnergy).toBe(0);
  });

  it('keeps the existing hooks', () => {
    const params = readExperienceParams('?chapter=3&stats=1&forcefallback=1');
    expect(params.chapter).toBe(3);
    expect(params.stats).toBe(true);
    expect(params.forceFallback).toBe(true);
    expect(params.frozen).toBe(false);
    expect(params.artworkOnly).toBe(false);
  });

  it('reads artwork=1 as diagnostic artwork-only mode', () => {
    const params = readExperienceParams('?state=cont&artwork=1');
    expect(params.preset).toBe('cont');
    expect(params.artworkOnly).toBe(true);
    expect(params.frozen).toBe(true);
  });

  it('defaults envFormat to auto and supports ?envformat=rgba8', () => {
    expect(readExperienceParams('').envFormat).toBe('auto');
    expect(readExperienceParams('?envformat=rgba8').envFormat).toBe('rgba8');
    expect(readExperienceParams('?envformat=invalid').envFormat).toBe('auto');
  });
});
