import { describe, expect, it } from 'vitest';
import { fieldContact, referencePoint, stepDispersion } from '../../../src/gl/accretion/motion';

describe('ACCRETION field controls', () => {
  it('preserves equilibrium coordinates at rest', () => {
    expect(referencePoint(0.37, -0.41, 0.22, 0, 0)).toEqual([0.37, -0.41, 0.22]);
  });

  it('finds displayed density along the orthographic ray and ignores empty space', () => {
    const read = (x: number, y: number, z: number) =>
      Math.abs(x-0.25) < 0.12 && Math.abs(y+0.3) < 0.11 && Math.abs(z-0.28) < 0.08 ? 0.8 : 0;
    expect(fieldContact(0.25, -0.30, 0, 0, read)?.z).toBeCloseTo(0.28, 1);
    expect(fieldContact(-0.70, 0.45, 0, 0, read)).toBeNull();
  });

  it('dispersion and reformation stay continuous and snap only near settled endpoints', () => {
    const middle = stepDispersion(0, 1, 0.016);
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(0.1);
    expect(stepDispersion(1, 0, 0.016)).toBeGreaterThan(0.9);
    expect(stepDispersion(0.9998, 1, 0.016)).toBe(1);
    expect(stepDispersion(0.0002, 0, 0.016)).toBe(0);
  });
});
