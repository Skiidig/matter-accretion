import { useEffect, useRef } from 'react';

/**
 * Fixed 32px scroll progress. Decorative: the chapter index inside each section
 * already states position, so this carries no information on its own and is
 * hidden from assistive technology. It reads the native scroll position and
 * writes a transform, so it never re-renders React on scroll.
 */
export function ProgressBar({ dimmed = false }: { dimmed?: boolean }) {
  const fillRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const update = (): void => {
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / max));
      const fill = fillRef.current;
      if (fill) fill.style.transform = `scaleX(${progress.toFixed(4)})`;
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <div className="progress" aria-hidden="true" data-dim={dimmed ? 'true' : 'false'}>
      <span ref={fillRef} className="progress__fill" />
    </div>
  );
}
