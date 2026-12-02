import { useEffect, useRef } from 'react';
import { clamp, expDamp } from './math';
import { canvasNdc, pointerContact, type CanvasBounds, type MaterialCamera } from './materialCamera';
import { createReleaseSpring } from './spring';

export interface PointerState {
  x: number;
  y: number;
  energy: number;
  deform: number;
  dragging: boolean;
  direction: [number, number, number];
}

/** Vertical travel (CSS px) after which a touch belongs to the page, not the material. */
const TOUCH_SCROLL_THRESHOLD = 26;
/** NDC units per second that count as full pointer speed. */
const SPEED_FULL_SCALE = 2.5;

/**
 * Pointer / touch → local influence.
 *
 * Position is smoothed with a 0.09 s time constant. Energy is proximity × speed,
 * gated by the distance of the projected ray from the material, smoothed asymmetrically
 * (attack 0.12 s, release 0.55 s). Deformation follows energy through a slightly
 * underdamped spring so a release relaxes with a small overshoot, not a snap.
 *
 * Touch never calls preventDefault: a finger that moves vertically is treated as
 * a page scroll and stops influencing the material.
 */
export class PointerInfluence {
  readonly position: [number, number] = [0, 0];
  energy = 0;
  deform = 0;
  dragging = false;

  private readonly targetPosition: [number, number] = [0, 0];
  private readonly releaseSpring = createReleaseSpring(0);
  private bounds: CanvasBounds = { left: 0, top: 0, width: 1, height: 1 };
  private lastClient: [number, number] | null = null;
  private speed = 0;
  private lastMoveAt = 0;
  private touchStartY: number | null = null;
  private touchBlocked = false;
  private activePointerId: number | null = null;

  private readonly handleMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      if (event.pointerId !== this.activePointerId) return;
      if (
        this.touchStartY !== null &&
        Math.abs(event.clientY - this.touchStartY) > TOUCH_SCROLL_THRESHOLD
      ) {
        this.touchBlocked = true;
        this.dragging = false;
        this.speed = 0;
        return;
      }
      if (this.touchBlocked) return;
    }

    const [nx, ny] = canvasNdc(event.clientX, event.clientY, this.bounds);

    const elapsed = Math.max(8, event.timeStamp - this.lastMoveAt || 16);
    this.lastMoveAt = event.timeStamp;

    const distance = Math.hypot(nx - this.targetPosition[0], ny - this.targetPosition[1]);
    const instantaneous = clamp(distance / (elapsed / 1000) / SPEED_FULL_SCALE, 0, 1);
    this.speed = Math.max(this.speed, instantaneous);

    this.storePosition(event.clientX, event.clientY, nx, ny);
  };

  private readonly handleDown = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      if (this.activePointerId !== null) return;
      this.activePointerId = event.pointerId;
      this.touchStartY = event.clientY;
      this.touchBlocked = false;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const [nx, ny] = canvasNdc(event.clientX, event.clientY, this.bounds);
    this.storePosition(event.clientX, event.clientY, nx, ny);
    this.dragging = true;
  };

  private readonly handleUp = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      if (event.pointerId !== this.activePointerId) return;
      this.activePointerId = null;
      this.touchStartY = null;
      this.touchBlocked = false;
    }
    this.dragging = false;
  };

  private readonly handleLeave = (event: PointerEvent): void => {
    // pointerout bubbles from every element; only act when the pointer has
    // actually left the window.
    if (event.relatedTarget !== null) return;
    this.speed = 0;
    this.lastClient = null;
    this.targetPosition[0] = 0;
    this.targetPosition[1] = 4;
  };

  private storePosition(clientX: number, clientY: number, x: number, y: number): void {
    this.lastClient = [clientX, clientY];
    this.targetPosition[0] = clamp(x, -1.5, 1.5);
    this.targetPosition[1] = clamp(y, -1.5, 1.5);
  }

  setViewport(bounds: CanvasBounds): void {
    this.bounds = bounds;
    if (this.lastClient === null) return;
    const [clientX, clientY] = this.lastClient;
    const [x, y] = canvasNdc(clientX, clientY, bounds);
    this.storePosition(clientX, clientY, x, y);
  }

  private readonly handleBlur = (): void => {
    this.dragging = false;
    this.release();
  };

  attach(): void {
    window.addEventListener('pointermove', this.handleMove, { passive: true });
    window.addEventListener('pointerdown', this.handleDown, { passive: true });
    window.addEventListener('pointerup', this.handleUp, { passive: true });
    window.addEventListener('pointercancel', this.handleUp, { passive: true });
    window.addEventListener('pointerout', this.handleLeave, { passive: true });
    window.addEventListener('blur', this.handleBlur);
  }

  detach(): void {
    window.removeEventListener('pointermove', this.handleMove);
    window.removeEventListener('pointerdown', this.handleDown);
    window.removeEventListener('pointerup', this.handleUp);
    window.removeEventListener('pointercancel', this.handleUp);
    window.removeEventListener('pointerout', this.handleLeave);
    window.removeEventListener('blur', this.handleBlur);
  }

  /** Used by RETURN TO ORIGIN: drop drag state and let energy decay to zero. */
  release(): void {
    this.dragging = false;
    this.speed = 0;
    this.activePointerId = null;
    this.touchStartY = null;
    this.touchBlocked = false;
  }

  /** Advance smoothing by `dt` seconds and return the current influence. */
  sample(dt: number, camera: MaterialCamera, radius: number): PointerState {
    this.position[0] = expDamp(this.position[0], this.targetPosition[0], dt, 0.09);
    this.position[1] = expDamp(this.position[1], this.targetPosition[1], dt, 0.09);

    this.speed = expDamp(this.speed, 0, dt, 0.22);

    const { direction, proximity } = pointerContact(this.position[0], this.position[1], camera, radius);
    const drive = Math.max(this.speed, this.dragging ? 0.35 : 0);
    let target = proximity * drive;
    if (this.dragging) target = Math.min(1, target * 2.2);

    const tau = target > this.energy ? 0.12 : 0.55;
    this.energy = clamp(expDamp(this.energy, target, dt, tau), 0, 1);

    this.releaseSpring.step(this.energy, dt);
    this.deform = Math.max(0, this.releaseSpring.value);

    return {
      x: this.position[0],
      y: this.position[1],
      energy: this.energy,
      deform: this.deform,
      dragging: this.dragging,
      direction,
    };
  }
}

export function usePointerInfluence(): PointerInfluence {
  const ref = useRef<PointerInfluence | null>(null);
  if (ref.current === null) ref.current = new PointerInfluence();
  const controller = ref.current;

  useEffect(() => {
    controller.attach();
    return () => controller.detach();
  }, [controller]);

  return controller;
}
