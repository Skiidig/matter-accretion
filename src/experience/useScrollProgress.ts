import { useEffect, useRef } from 'react';
import { clamp } from './math';
import { createScrollSpring } from './spring';

/**
 * Native scroll → spring-smoothed progress. The scroll position is only ever
 * read; nothing here writes to it. `sample()` is called from the render loop so
 * the spring and the material advance in the same frame.
 */
export class ScrollProgress {
  value = 0;
  target = 0;
  maxScroll = 1;
  onProgress: ((progress: number) => void) | null = null;

  private readonly spring = createScrollSpring(0);

  private readonly handleScroll = (): void => {
    this.readTarget();
  };

  private readonly handleResize = (): void => {
    this.readTarget();
  };

  attach(): void {
    window.addEventListener('scroll', this.handleScroll, { passive: true });
    window.addEventListener('resize', this.handleResize);
    this.readTarget();
  }

  detach(): void {
    window.removeEventListener('scroll', this.handleScroll);
    window.removeEventListener('resize', this.handleResize);
  }

  readTarget(): void {
    const doc = document.documentElement;
    this.maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    this.target = clamp(window.scrollY / this.maxScroll, 0, 1);
  }

  /** Snap the spring onto the current scroll position (load, ?chapter jump). */
  sync(): void {
    this.readTarget();
    this.value = this.target;
    this.spring.reset(this.target);
    this.onProgress?.(this.value);
  }

  /** Advance the spring by `dt` seconds; returns smoothed progress 0..1. */
  sample(dt: number): number {
    this.value = clamp(this.spring.step(this.target, dt), 0, 1);
    this.onProgress?.(this.value);
    return this.value;
  }
}

export function useScrollProgress(): ScrollProgress {
  const ref = useRef<ScrollProgress | null>(null);
  if (ref.current === null) ref.current = new ScrollProgress();
  const controller = ref.current;

  useEffect(() => {
    controller.attach();
    let cancelled = false;
    void document.fonts.ready.then(
      () => {
        if (!cancelled) controller.readTarget();
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      controller.onProgress = null;
      controller.detach();
    };
  }, [controller]);

  return controller;
}
