import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { gsap } from 'gsap';

interface WordmarkProps {
  /** The settled perimeter mark that the monumental wordmark migrates onto. */
  targetRef: RefObject<HTMLElement | null>;
  /** The hero tagline, which leaves with the wordmark so it cannot collide. */
  taglineRef?: RefObject<HTMLElement | null>;
  reducedMotion: boolean;
  /** True when ?chapter= / ?frozen= should show the settled state immediately. */
  skip: boolean;
  onSettled: () => void;
}

/**
 * The monumental wordmark. It lives in a layer *below* the material canvas, so
 * the core occludes its middle letters. At t = 0.9 s it migrates to the
 * perimeter; the tagline goes first (gone by 2.2 s), so the hero never competes
 * with chapter 01's copy. When the mark arrives, the fixed mono mark takes over
 * and this element is unmounted (App flips `settled`).
 */
export function Wordmark({
  targetRef,
  taglineRef,
  reducedMotion,
  skip,
  onSettled,
}: WordmarkProps) {
  const heroRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (reducedMotion || skip) {
      onSettled();
      return;
    }

    const hero = heroRef.current;
    const target = targetRef.current;
    const tagline = taglineRef?.current ?? null;
    if (!hero || !target) {
      onSettled();
      return;
    }

    let cancelled = false;
    let timeline: gsap.core.Timeline | null = null;

    const begin = (): void => {
      if (cancelled) return;
      const from = hero.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      if (from.width <= 0 || to.width <= 0) {
        onSettled();
        return;
      }

      const scale = to.width / from.width;
      const x = to.left - from.left;
      const y = to.top - from.top;

      gsap.set(hero, { transformOrigin: 'left top' });

      timeline = gsap.timeline({
        onComplete: () => {
          if (!cancelled) onSettled();
        },
      });
      // @ts-expect-error debug handle for capture scripts
      window.__MATTER_TL__ = timeline;

      // The tagline is gone by 2.2 s: it must not survive the migration and sit
      // under the core while chapter 01's title arrives.
      if (tagline) {
        timeline.to(tagline, { opacity: 0, duration: 0.50, ease: 'power1.in' }, 1.40);
      }

      timeline
        .to(hero, { x, y, scale, duration: 1.8, ease: 'power3.inOut' }, 0.9)
        .to(target, { opacity: 1, duration: 0.45, ease: 'power1.out' }, 2.25)
        .to(hero, { opacity: 0, duration: 0.25, ease: 'none' }, 2.45);
    };

    // Measure against the real webfont metrics, not the fallback metrics.
    void document.fonts.ready.then(begin, begin);

    return () => {
      cancelled = true;
      timeline?.kill();
      gsap.killTweensOf(hero);
      gsap.killTweensOf(target);
      if (tagline) gsap.killTweensOf(tagline);
      hero.style.opacity = '';
      target.style.opacity = '';
      if (tagline) tagline.style.opacity = '';
    };
  }, [onSettled, reducedMotion, skip, taglineRef, targetRef]);

  return (
    <p ref={heroRef} className="hero__wordmark" aria-hidden="true">
      MATTER
    </p>
  );
}
