/**
 * Damped spring integrator used for scroll progress and the pointer's release
 * deformation. Integrated with a bounded fixed substep so behaviour is stable
 * at 30, 60 and 144 Hz and a long frame cannot explode it.
 */
export interface SpringOptions {
  stiffness: number;
  damping: number;
  /** Largest integration substep, seconds. */
  substep?: number;
}

export class DampedSpring {
  value: number;
  velocity = 0;

  private readonly stiffness: number;
  private readonly damping: number;
  private readonly substep: number;

  constructor(options: SpringOptions, initial = 0) {
    this.stiffness = options.stiffness;
    this.damping = options.damping;
    this.substep = Math.min(1 / 120, Math.max(1 / 480, options.substep ?? 1 / 240));
    this.value = initial;
  }

  reset(value: number): void {
    this.value = value;
    this.velocity = 0;
  }

  /** Advance toward `target` by `dt` seconds; returns the new value. */
  step(target: number, dt: number): number {
    if (!Number.isFinite(dt) || dt <= 0) return this.value;
    const steps = Math.min(240, Math.max(1, Math.ceil(dt / this.substep)));
    const h = dt / steps;

    for (let i = 0; i < steps; i += 1) {
      const acceleration =
        -this.stiffness * (this.value - target) - this.damping * this.velocity;
      this.velocity += acceleration * h;
      this.value += this.velocity * h;
    }

    return this.value;
  }
}

/** Scroll progress spring: stiffness 90, damping 26 (overdamped — no overshoot). */
export function createScrollSpring(initial = 0): DampedSpring {
  return new DampedSpring({ stiffness: 90, damping: 26 }, initial);
}

/**
 * Release spring for deformation: slightly underdamped (ζ ≈ 0.78) so a release
 * settles with a small overshoot rather than a snap.
 */
export function createReleaseSpring(initial = 0): DampedSpring {
  return new DampedSpring({ stiffness: 70, damping: 13 }, initial);
}
