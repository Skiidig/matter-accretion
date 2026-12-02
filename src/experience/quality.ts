/**
 * Rolling-median frame-time governor.
 *
 * The median is used instead of the mean so one long frame (tab switch, shader
 * compile) cannot shrink the render. Scale moves in 0.1 steps between 0.65 and
 * 1.0, with separate down/up thresholds and a cooldown after each change.
 */
export interface GovernorTick {
  scaleChanged: boolean;
  medianMs: number;
}

export const MIN_RENDER_SCALE = 0.65;
export const MAX_RENDER_SCALE = 1;

const WINDOW = 45;
const SLOW_MS = 22;
const FAST_MS = 16.8;
const SLOW_FRAMES = 90;
const FAST_FRAMES = 180;
const COOLDOWN_FRAMES = 45;

export class FrameGovernor {
  private scale = MAX_RENDER_SCALE;
  private samples: number[] = [];
  private lastMedian = 0;
  private slowFrames = 0;
  private fastFrames = 0;
  private cooldown = 0;

  get renderScale(): number {
    return this.scale;
  }

  get medianMs(): number {
    return this.lastMedian;
  }

  /** Used by a paused renderer: one measured frame is a one-sample median. */
  noteSingleFrame(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    this.lastMedian = frameMs;
  }

  push(frameMs: number): GovernorTick {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 2000) {
      return { scaleChanged: false, medianMs: this.lastMedian };
    }

    this.samples.push(frameMs);
    if (this.samples.length > WINDOW) this.samples.shift();

    const sorted = [...this.samples].sort((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length / 2)];
    if (middle !== undefined) this.lastMedian = middle;

    if (this.cooldown > 0) {
      this.cooldown -= 1;
      return { scaleChanged: false, medianMs: this.lastMedian };
    }

    if (this.lastMedian > SLOW_MS) {
      this.slowFrames += 1;
      this.fastFrames = 0;
    } else if (this.lastMedian < FAST_MS) {
      this.fastFrames += 1;
      this.slowFrames = 0;
    } else {
      this.slowFrames = 0;
      this.fastFrames = 0;
    }

    if (this.slowFrames >= SLOW_FRAMES && this.scale > MIN_RENDER_SCALE) {
      this.scale = Math.max(
        MIN_RENDER_SCALE,
        Math.round((this.scale - 0.1) * 100) / 100,
      );
      this.resetAfterChange();
      return { scaleChanged: true, medianMs: this.lastMedian };
    }

    if (this.fastFrames >= FAST_FRAMES && this.scale < MAX_RENDER_SCALE) {
      this.scale = Math.min(
        MAX_RENDER_SCALE,
        Math.round((this.scale + 0.1) * 100) / 100,
      );
      this.resetAfterChange();
      return { scaleChanged: true, medianMs: this.lastMedian };
    }

    return { scaleChanged: false, medianMs: this.lastMedian };
  }

  private resetAfterChange(): void {
    this.samples = [];
    this.slowFrames = 0;
    this.fastFrames = 0;
    // Let the new render scale settle before judging it again.
    this.cooldown = COOLDOWN_FRAMES;
  }
}

export type QualityTier = 'high' | 'medium' | 'low';

export function qualityTierFor(renderScale: number): QualityTier {
  if (renderScale >= 0.9) return 'high';
  if (renderScale >= 0.75) return 'medium';
  return 'low';
}
