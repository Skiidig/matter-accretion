import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MaterialRenderer } from './gl/Renderer';
import {
  CHAPTERS,
  PRESET_CHAPTER,
  chapterIndexAt,
  progressForDispersion,
} from './experience/chapters';
import { readExperienceParams } from './experience/query';
import { usePointerInfluence } from './experience/usePointerInfluence';
import { useScrollProgress } from './experience/useScrollProgress';
import { Chapter } from './ui/Chapter';
import { Closing } from './ui/Closing';
import { Meta } from './ui/Meta';
import { PosterFallback } from './ui/PosterFallback';
import { SkipLink } from './ui/SkipLink';
import { Wordmark } from './ui/Wordmark';

export function App() {
  const params = useMemo(() => readExperienceParams(), []);
  const scroll = useScrollProgress();
  const pointer = usePointerInfluence();

  const studyChapter =
    params.preset !== null
      ? PRESET_CHAPTER[params.preset]
      : params.manualDispersion !== null
        ? chapterIndexAt(progressForDispersion(params.manualDispersion))
        : null;
  const fixedLoad =
    params.chapter !== null || params.progress !== null || studyChapter !== null;
  const skipOpening = params.reducedMotion || params.frozen || fixedLoad;

  const [settled, setSettled] = useState(skipOpening);
  const [failed, setFailed] = useState(params.forceFallback);
  // The perimeter meta hands over to the closing identity at the end of the
  // journey, so the footer never sits on top of the last chapter's copy.
  const [closingInView, setClosingInView] = useState(false);
  // The upper-right field label steps back as the final chapter arrives, so it
  // never sits on top of right-column copy.
  const [fieldLabelQuiet, setFieldLabelQuiet] = useState(false);

  useEffect(() => {
    let lastClosing = false;
    let lastQuiet = false;
    scroll.onProgress = (progress: number): void => {
      const nextClosing = progress > 0.955;
      if (nextClosing !== lastClosing) {
        lastClosing = nextClosing;
        setClosingInView(nextClosing);
      }
      const nextQuiet = progress > 0.78;
      if (nextQuiet !== lastQuiet) {
        lastQuiet = nextQuiet;
        setFieldLabelQuiet(nextQuiet);
      }
    };
    return () => {
      scroll.onProgress = null;
    };
  }, [scroll]);

  const markRef = useRef<HTMLHeadingElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Deterministic entry: either jump to a chapter's scroll offset or start at
  // the top. Nothing is written to scroll after this.
  useLayoutEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    const targetChapter = studyChapter ?? params.chapter;
    if (params.progress !== null) {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.round(max * params.progress));
    } else if (targetChapter !== null) {
      const id = `chapter-${String(targetChapter).padStart(2, '0')}`;
      const section = document.getElementById(id);
      if (section) {
        const rect = section.getBoundingClientRect();
        const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2;
        window.scrollTo(0, Math.max(0, top));
      }
    } else {
      window.scrollTo(0, 0);
    }

    scroll.readTarget();
    scroll.sync();
  }, [params.chapter, params.progress, scroll, studyChapter]);

  // Hide the monumental wordmark if the visitor scrolls past the hero before the
  // 2.7 s migration finishes, so it can never collide with chapter 01.
  useEffect(() => {
    if (settled) return;
    const onScroll = (): void => {
      if (window.scrollY > window.innerHeight * 0.4) setSettled(true);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [settled]);

  // One renderer for the life of the page. On failure the poster takes over and
  // the editorial content stays complete.
  useEffect(() => {
    if (failed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: MaterialRenderer | null = null;

    try {
      renderer = new MaterialRenderer({
        canvas,
        scroll,
        pointer,
        reducedMotion: params.reducedMotion,
        frozen: params.frozen,
        calibrate: params.calibrate,
        envDebug: params.envDebug,
        stats: params.stats,
        audit: params.audit,
        artworkOnly: params.artworkOnly,
        envFormat: params.envFormat,
        skipOpening,
        preset: params.preset,
        manualDispersion: params.manualDispersion,
        manualEnergy: params.manualEnergy,
      });
      renderer.start();
    } catch {
      setFailed(true);
    }

    return () => {
      renderer?.destroy();
      renderer = null;
    };
  }, [failed, params, pointer, scroll, skipOpening]);

  const handleSettled = useCallback(() => setSettled(true), []);

  const handleReturn = useCallback(() => {
    pointer.release();
    if (params.reducedMotion) {
      window.scrollTo(0, 0);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [params.reducedMotion, pointer]);

  return (
    <>
      <SkipLink />

      {/* A still depth lift behind the material. It is not a light on the body;
          it is the room behind it. Kept below the wordmark so the opening
          identity stays crisp. */}
      <div className="material-backdrop" aria-hidden="true" />

      {failed ? (
        <PosterFallback />
      ) : (
        <canvas ref={canvasRef} className="material-canvas" aria-hidden="true" />
      )}

      {params.artworkOnly ? null : (
        <>
          <Meta
            settled={settled}
            markRef={markRef}
            dimmed={closingInView}
            quiet={fieldLabelQuiet}
          />

          <main>
            <section className="hero" aria-label="MATTER">
              {settled ? null : (
                <>
                  <div className="hero__mark-layer">
                    <Wordmark
                      targetRef={markRef}
                      taglineRef={taglineRef}
                      reducedMotion={params.reducedMotion}
                      skip={skipOpening}
                      onSettled={handleSettled}
                    />
                  </div>

                  <p ref={taglineRef} className="hero__tagline" data-material-mask>
                    THE INVISIBLE FORCES THAT SHAPE EVERYTHING
                  </p>
                </>
              )}

              <p className="hero__scroll">
                <span className="hero__hairline" aria-hidden="true" />
                <span>SCROLL</span>
              </p>
            </section>

            {CHAPTERS.map((entry) => (
              <Chapter key={entry.number} chapter={entry} />
            ))}

            <Closing onReturn={handleReturn} />
          </main>
        </>
      )}
    </>
  );
}
