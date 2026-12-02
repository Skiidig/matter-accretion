import { smoothstep } from './math';

export interface MaterialCamera {
  z: number;
  aspect: number;
  tanHalfFov: number;
  shiftX: number;
  shiftY: number;
  near: number;
  far: number;
}

export interface CanvasBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function materialCamera(chapterZ: number, cssWidth: number, aspect: number): MaterialCamera {
  const compact = cssWidth < 1280 || aspect < 0.9;
  return {
    z: chapterZ * (compact ? 1.45 : 1),
    aspect,
    tanHalfFov: Math.tan(Math.PI / 6), // Vertical field of view is 60°.
    shiftX: 0,
    shiftY: compact ? 0.38 : 0,
    near: 0.1,
    far: 40,
  };
}

export function canvasNdc(x: number, y: number, bounds: CanvasBounds): [number, number] {
  return [
    2 * (x - bounds.left) / Math.max(bounds.width, 1) - 1,
    1 - 2 * (y - bounds.top) / Math.max(bounds.height, 1),
  ];
}

/** Unproject the same view ray as the core shader onto a nominal contact sphere. */
export function pointerContact(x: number, y: number, camera: MaterialCamera, radius: number): {
  direction: [number, number, number];
  proximity: number;
} {
  const dx = (x - camera.shiftX) * camera.aspect * camera.tanHalfFov;
  const dy = (y - camera.shiftY) * camera.tanHalfFov;
  const rayLength = Math.hypot(dx, dy, 1);
  const centerT = camera.z / rayLength;
  const missDistance = centerT * Math.hypot(dx, dy);
  const contactRadius = Math.max(radius, 1e-3);
  const frontT = centerT - Math.sqrt(Math.max(contactRadius ** 2 - missDistance ** 2, 0));
  const rayScale = frontT / rayLength;
  const pin = [dx * rayScale, dy * rayScale, camera.z - rayScale] as const;
  const pinLength = Math.hypot(...pin) || 1;

  return {
    direction: [pin[0] / pinLength, pin[1] / pinLength, pin[2] / pinLength],
    // Keep a small reach outside the contact sphere and no pull in the void.
    proximity: smoothstep(1.22, 0.10, missDistance / contactRadius),
  };
}
