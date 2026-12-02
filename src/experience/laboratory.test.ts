import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAB_CONTROLS,
  clampLabControl,
  formatExportFilename,
  isDefaultLabControls,
  mapLaboratoryToField,
} from './laboratory';

describe('Laboratory parameter mapping', () => {
  it('maps defaults to exact MAT-ACC-004 baseline values', () => {
    const mapped = mapLaboratoryToField(DEFAULT_LAB_CONTROLS);
    expect(mapped.density).toBeCloseTo(1.0, 10);
    expect(mapped.influence).toBeCloseTo(1.0, 10);
    expect(mapped.forceRadius).toBeCloseTo(0.41, 10);
    expect(mapped.dispersion).toBe(0);
    expect(mapped.speed).toBeCloseTo(1.0, 10);
    expect(isDefaultLabControls(DEFAULT_LAB_CONTROLS)).toBe(true);
  });

  it('maps boundary values 0 and 100 accurately and stays strictly monotonic', () => {
    const min = mapLaboratoryToField({ density: 0, fieldStrength: 0, dispersion: 0, flowSpeed: 0 });
    const mid = mapLaboratoryToField(DEFAULT_LAB_CONTROLS);
    const max = mapLaboratoryToField({ density: 100, fieldStrength: 100, dispersion: 100, flowSpeed: 100 });

    expect(min.density).toBeCloseTo(0.30, 10);
    expect(max.density).toBeCloseTo(1.90, 10);
    expect(min.density).toBeLessThan(mid.density);
    expect(mid.density).toBeLessThan(max.density);

    expect(min.influence).toBe(0);
    expect(max.influence).toBeCloseTo(1.65, 10);
    expect(min.influence).toBeLessThan(mid.influence);
    expect(mid.influence).toBeLessThan(max.influence);

    expect(min.forceRadius).toBeCloseTo(0.34, 10);
    expect(max.forceRadius).toBeCloseTo(0.48, 10);
    expect(min.forceRadius).toBeLessThan(mid.forceRadius);
    expect(mid.forceRadius).toBeLessThan(max.forceRadius);

    expect(min.dispersion).toBe(0);
    expect(max.dispersion).toBe(1);

    expect(min.speed).toBe(0);
    expect(max.speed).toBe(2);
    expect(min.speed).toBeLessThan(mid.speed);
    expect(mid.speed).toBeLessThan(max.speed);

    expect(isDefaultLabControls({ ...DEFAULT_LAB_CONTROLS, density: 51 })).toBe(false);
  });

  it('clamps out-of-range and non-finite inputs cleanly', () => {
    expect(clampLabControl(-25)).toBe(0);
    expect(clampLabControl(142.8)).toBe(100);
    expect(clampLabControl(49.6)).toBe(50);
    expect(clampLabControl(Number.NaN)).toBe(0);
    expect(clampLabControl(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('formats local timestamped PNG export filenames', () => {
    const fixed = new Date(2026, 11, 2, 9, 5, 7);
    expect(formatExportFilename(fixed)).toBe('matter-accretion-20261202-090507.png');
  });
});
