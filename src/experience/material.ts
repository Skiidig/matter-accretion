import { clamp, expDamp } from './math';

/**
 * Inertial follow for the one dispersion parameter.
 *
 * Scroll already runs through a spring, but a spring alone has no memory: the
 * material would travel the same path on the way back. Rising slightly faster
 * than it falls gives Return a hysteresis — it settles late, with the shape it
 * learned on the way out.
 */
export class MaterialEvolver {
  dispersion = 0;
  residual = 0;

  reset(dispersion: number, residual: number): void {
    this.dispersion = clamp(dispersion, 0, 1);
    this.residual = clamp(residual, 0, 1);
  }

  step(targetDispersion: number, targetResidual: number, dt: number): void {
    const target = clamp(targetDispersion, 0, 1);
    const rising = target > this.dispersion;
    const tau = rising ? 0.26 : 0.62;
    this.dispersion = clamp(expDamp(this.dispersion, target, dt, tau), 0, 1);
    this.residual = clamp(expDamp(this.residual, clamp(targetResidual, 0, 1), dt, 1.1), 0, 1);
  }
}

/** 55 000 grains at 1920×1080, area-scaled, clamped to the quality budget. */
export function particleBudget(width: number, height: number): number {
  const area = Math.max(1, width) * Math.max(1, height);
  return clamp(Math.round((55_000 * area) / (1920 * 1080)), 20_000, 75_000);
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Convert DOM rects (CSS px, y down) to NDC rects (y up) for the particle text
 * mask. The small padding makes the fade start a few pixels outside the glyph
 * box, so descenders and focus rings stay clear of the dust.
 */
export interface TextMask {
  data: Float32Array;
  count: number;
}

export function textMaskRects(
  rects: readonly ScreenRect[],
  viewportWidth: number,
  viewportHeight: number,
  limit = 8,
): TextMask {
  const out = new Float32Array(limit * 4);
  if (viewportWidth <= 0 || viewportHeight <= 0) return { data: out, count: 0 };

  let index = 0;
  for (const rect of rects) {
    if (index >= limit) break;
    if (rect.right <= 0 || rect.bottom <= 0) continue;
    if (rect.left >= viewportWidth || rect.top >= viewportHeight) continue;

    const padding = 10;
    const left = Math.max(0, rect.left - padding);
    const right = Math.min(viewportWidth, rect.right + padding);
    const top = Math.max(0, rect.top - padding);
    const bottom = Math.min(viewportHeight, rect.bottom + padding);
    if (right <= left || bottom <= top) continue;

    const offset = index * 4;
    out[offset] = (left / viewportWidth) * 2 - 1;
    out[offset + 1] = 1 - (bottom / viewportHeight) * 2;
    out[offset + 2] = (right / viewportWidth) * 2 - 1;
    out[offset + 3] = 1 - (top / viewportHeight) * 2;
    index += 1;
  }

  return { data: out, count: index };
}
