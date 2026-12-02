/**
 * Small numeric helpers shared by the scroll spring, the pointer controller and
 * the chapter mapping. Everything here is pure so it can be tested without a
 * browser.
 */

export function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    const swap = min;
    min = max;
    max = swap;
  }
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * GLSL-style smoothstep. Edges may be given in either order, which is how the
 * pointer proximity falloff (0.55 → 0.02) is expressed.
 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Frame-rate independent exponential approach. `tau` is the time constant in
 * seconds: after `tau`, 63.2 % of the remaining distance has been covered.
 */
export function expDamp(current: number, target: number, dt: number, tau: number): number {
  if (dt <= 0) return current;
  if (tau <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}
