import { describe, expect, it } from 'vitest';
import { canvasNdc, materialCamera, pointerContact } from './materialCamera';

describe('material projection and pointer mapping', () => {
  it.each([[1440, 1.6], [784, 0.93], [390, 0.46]])(
    'puts a pointer at the optical center of width %i on the front of the material',
    (width, aspect) => {
      const camera = materialCamera(3, width, aspect);
      const pin = pointerContact(camera.shiftX, camera.shiftY, camera, 1);
      expect(pin).toEqual({ direction: [0, 0, 1], proximity: 1 });
      expect(camera.shiftY).toBe(width < 1280 ? 0.38 : 0);
    },
  );

  it.each([[1.6, 3, 1], [0.46, 4.35, 0.92], [2.38, 4.2, 0.72]])(
    'reprojects the contact to the same point at aspect %f',
    (aspect, z, radius) => {
      const camera = { ...materialCamera(z, 1920, aspect), z, shiftX: 0.14, shiftY: 0.38 };
      const x = camera.shiftX - 0.07;
      const y = camera.shiftY + 0.11;
      const { direction: [px, py, pz], proximity } = pointerContact(x, y, camera, radius);
      expect(px).toBeLessThan(0);
      expect(py).toBeGreaterThan(0);
      expect(proximity).toBeGreaterThan(0);
      const depth = camera.z - pz * radius;
      expect(camera.shiftX + px * radius / (camera.tanHalfFov * aspect * depth)).toBeCloseTo(x, 10);
      expect(camera.shiftY + py * radius / (camera.tanHalfFov * depth)).toBeCloseTo(y, 10);
    },
  );

  it('handles rays outside the material and matches the visual falloff from the center', () => {
    const camera = materialCamera(3, 784, 0.93);
    const center = pointerContact(camera.shiftX, camera.shiftY, camera, 0.8);
    const near = pointerContact(0.14, camera.shiftY, camera, 0.8);
    const far = pointerContact(0.95, -0.93, camera, 0.8);
    expect(center.proximity).toBeGreaterThan(near.proximity);
    expect(near.proximity).toBeGreaterThan(far.proximity);
    expect(far.proximity).toBe(0);
    expect(Math.hypot(...far.direction)).toBeCloseTo(1, 10);
  });

  it('maps CSS pixels through the canvas rectangle after resizing', () => {
    expect(canvasNdc(500, 310, { left: 100, top: 10, width: 800, height: 600 })).toEqual([0, 0]);
    expect(canvasNdc(500, 310, { left: 300, top: 110, width: 400, height: 800 })).toEqual([0, 0.5]);
  });
});
