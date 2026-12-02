import { describe, expect, it } from 'vitest';
import { DampedSpring, createReleaseSpring, createScrollSpring } from './spring';
import { expDamp, smoothstep } from './math';

function run(spring: DampedSpring, seconds: number, hz: number, target = 1): number[] {
  const dt = 1 / hz;
  const samples: number[] = [];
  const steps = Math.round(seconds * hz);
  for (let i = 0; i < steps; i += 1) {
    samples.push(spring.step(target, dt));
  }
  return samples;
}

describe('scroll spring (90 / 26)', () => {
  it('converges with no overshoot beyond 2 %', () => {
    const spring = createScrollSpring(0);
    const samples = run(spring, 2, 60);
    expect(Math.max(...samples)).toBeLessThan(1.02);
    expect(spring.value).toBeGreaterThan(0.999);
    expect(spring.value).toBeLessThanOrEqual(1);
  });

  it('settles to within 3 % of target within one second', () => {
    const spring = createScrollSpring(0);
    run(spring, 1, 60);
    expect(Math.abs(spring.value - 1)).toBeLessThan(0.03);
  });

  it('is stable at 30, 60 and 144 Hz', () => {
    for (const hz of [30, 60, 144]) {
      const spring = createScrollSpring(0);
      const samples = run(spring, 2, hz);
      expect(samples.every((value) => Number.isFinite(value))).toBe(true);
      expect(Math.max(...samples)).toBeLessThan(1.02);
      expect(Math.abs(spring.value - 1)).toBeLessThan(0.003);
    }
  });

  it('handles a target change mid-flight without exploding', () => {
    const spring = createScrollSpring(0);
    run(spring, 0.2, 60, 1);
    const samples = run(spring, 2, 60, 0);
    expect(samples.every((value) => Number.isFinite(value))).toBe(true);
    expect(Math.min(...samples)).toBeGreaterThan(-0.02);
    expect(Math.abs(spring.value)).toBeLessThan(0.01);
  });

  it('ignores non-positive or non-finite time steps', () => {
    const spring = createScrollSpring(0.4);
    expect(spring.step(1, 0)).toBe(0.4);
    expect(spring.step(1, -1)).toBe(0.4);
    expect(spring.step(1, Number.NaN)).toBe(0.4);
  });
});

describe('release spring', () => {
  it('relaxes with a small overshoot rather than a snap', () => {
    const spring = createReleaseSpring(0);
    run(spring, 0.5, 60, 1);
    const release = run(spring, 2, 60, 0);
    expect(Math.min(...release)).toBeLessThan(-0.005);
    expect(Math.min(...release)).toBeGreaterThan(-0.09);
    expect(Math.abs(spring.value)).toBeLessThan(0.002);
  });
});

describe('helpers', () => {
  it('smoothstep works with reversed edges (pointer falloff)', () => {
    expect(smoothstep(0.55, 0.02, 0.6)).toBe(0);
    expect(smoothstep(0.55, 0.02, 0.01)).toBe(1);
    expect(smoothstep(0.55, 0.02, 0.55)).toBe(0);
    expect(smoothstep(0.55, 0.02, 0.02)).toBe(1);
  });

  it('exponential damping is frame-rate independent', () => {
    const at60 = expDamp(0, 1, 1 / 60, 0.55);
    const at144 = expDamp(0, 1, 1 / 144, 0.55);
    const repeated = (() => {
      let value = 0;
      for (let i = 0; i < 144; i += 1) value = expDamp(value, 1, 1 / 144, 0.55);
      return value;
    })();
    expect(at60).toBeGreaterThan(at144);
    expect(repeated).toBeCloseTo(expDamp(0, 1, 1, 0.55), 6);
  });
});
