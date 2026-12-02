import { describe, expect, it } from 'vitest';
import {
  FrameGovernor,
  MAX_RENDER_SCALE,
  MIN_RENDER_SCALE,
  qualityTierFor,
} from './quality';

function feed(governor: FrameGovernor, frames: number, frameMs: number): number {
  for (let i = 0; i < frames; i += 1) governor.push(frameMs);
  return governor.renderScale;
}

describe('frame governor', () => {
  it('steps down on sustained slow frames', () => {
    const governor = new FrameGovernor();
    expect(governor.renderScale).toBe(MAX_RENDER_SCALE);
    feed(governor, 100, 30);
    expect(governor.renderScale).toBeLessThan(MAX_RENDER_SCALE);
    expect(governor.renderScale).toBeGreaterThanOrEqual(MIN_RENDER_SCALE);
  });

  it('never drops below 0.65 or exceeds 1.0', () => {
    const governor = new FrameGovernor();
    feed(governor, 5000, 60);
    expect(governor.renderScale).toBeGreaterThanOrEqual(MIN_RENDER_SCALE);
    expect(governor.renderScale).toBeLessThanOrEqual(MAX_RENDER_SCALE);
    feed(governor, 5000, 4);
    expect(governor.renderScale).toBeLessThanOrEqual(MAX_RENDER_SCALE);
    expect(governor.renderScale).toBeGreaterThanOrEqual(MIN_RENDER_SCALE);
  });

  it('steps up only after a stable fast window', () => {
    const governor = new FrameGovernor();
    feed(governor, 200, 30);
    const slowed = governor.renderScale;
    expect(slowed).toBeLessThan(MAX_RENDER_SCALE);

    // Not enough fast frames yet: the upscale waits for its full window.
    feed(governor, 100, 10);
    expect(governor.renderScale).toBe(slowed);

    feed(governor, 300, 10);
    expect(governor.renderScale).toBeGreaterThan(slowed);
  });

  it('ignores a single long frame when the median is healthy', () => {
    const governor = new FrameGovernor();
    feed(governor, 60, 12);
    governor.push(1800);
    feed(governor, 60, 12);
    expect(governor.renderScale).toBe(MAX_RENDER_SCALE);
  });

  it('ignores invalid samples', () => {
    const governor = new FrameGovernor();
    governor.push(Number.NaN);
    governor.push(-5);
    governor.push(0);
    expect(governor.renderScale).toBe(MAX_RENDER_SCALE);
    expect(governor.medianMs).toBe(0);
  });

  it('reports a tier for the current scale', () => {
    expect(qualityTierFor(1)).toBe('high');
    expect(qualityTierFor(0.9)).toBe('high');
    expect(qualityTierFor(0.8)).toBe('medium');
    expect(qualityTierFor(0.65)).toBe('low');
  });
});
