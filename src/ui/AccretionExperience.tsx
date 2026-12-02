import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import posterUrl from '../../prototype/accretion-lab/public/poster.png';
import { clamp, expDamp } from '../experience/math';
import { easeRange, locateTour, TOUR_IDS, tourPose } from '../experience/accretionTour';
import type { TourChapter, TourPosition } from '../experience/accretionTour';
import { DEFAULT_LAB_CONTROLS, clampLabControl, formatExportFilename, mapLaboratoryToField } from '../experience/laboratory';
import type { LaboratoryControls } from '../experience/laboratory';
import { decodeFragment, experienceHash, parseNavigation } from '../experience/navigation';
import type { ExperienceTarget } from '../experience/navigation';
import type { FieldAudit, FieldFrame, FieldSession } from '../gl/accretion/field';
import { Laboratory } from './Laboratory';

gsap.registerPlugin(ScrollTrigger);

const TAGLINE = 'The invisible forces that shape everything.';
const CHAPTERS = [
  { name: 'Equilibrium', text: 'In the dark, a seam of silver holds its shape. Look closely and the grains are already moving.', side: 'left' },
  { name: 'Perturbation', text: 'Move over the field to disturb it. Press and drag to bend a current, then let it settle.', side: 'right' },
  { name: 'Continuum', text: 'The folds open. Individual grains follow curved paths through the space the dense material occupied.', side: 'left' },
  { name: 'Return', text: 'The currents draw together. Ridges and cavities emerge again as the field settles.', side: 'right' },
] as const;

type ViewMode = 'experience' | 'laboratory';
type ExperienceAudit = FieldAudit & TourPosition & {
  targetDispersion: number;
  view: ViewMode;
  labControls: LaboratoryControls;
};

declare global {
  interface Window {
    matterExperienceAudit?: ExperienceAudit;
    matterExperienceMeasure?: (warmup?: number) => void;
  }
}

function initialNavigation() {
  return typeof location === 'undefined' ? null : parseNavigation(location.hash);
}

export function AccretionExperience() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const opening = useRef<HTMLElement>(null);
  const wordmark = useRef<HTMLSpanElement>(null);
  const labHeadingRef = useRef<HTMLHeadingElement>(null);

  const [startup] = useState(initialNavigation);
  const [view, setView] = useState<ViewMode>(startup?.view ?? 'experience');
  const [active, setActive] = useState<TourChapter>(0);
  const [status, setStatus] = useState<'pending' | 'live' | 'fallback'>('pending');
  const [controlsFocusRequest, setControlsFocusRequest] = useState(0);
  const [labControls, setLabControls] = useState<LaboratoryControls>(DEFAULT_LAB_CONTROLS);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  );
  const [labPaused, setLabPaused] = useState(() =>
    typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  );
  const [exporting, setExporting] = useState(false);
  const [labStatus, setLabStatus] = useState('');

  const viewRef = useRef<ViewMode>(view);
  const labControlsRef = useRef<LaboratoryControls>(labControls);
  const labPausedRef = useRef<boolean>(labPaused);
  const sessionRef = useRef<FieldSession | undefined>(undefined);
  const measureRef = useRef<(() => void) | null>(null);
  const positionRef = useRef<TourPosition>({ chapter: 0, local: 0, opening: 0 });
  const returnTargetRef = useRef<{ scrollY: number; chapter: TourChapter; hash?: ExperienceTarget } | null>(null);
  const labFocusRef = useRef<'heading' | 'controls'>(
    startup && startup.view === 'laboratory' ? startup.focus : 'heading',
  );
  const viewTransitionUntilRef = useRef<number>(0);
  const labFitRef = useRef({ top: 0, bottom: 1, left: 0, right: 1 });

  viewRef.current = view;
  labControlsRef.current = labControls;
  labPausedRef.current = labPaused;

  const scrollToSection = useCallback((id: ExperienceTarget) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
  }, []);

  const requestControlsFocus = useCallback(() => {
    setControlsFocusRequest((value) => value + 1);
  }, []);

  useLayoutEffect(() => {
    const host = root.current!;
    const canvasElement = canvas.current!;
    const hero = opening.current!;
    const mark = wordmark.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const query = new URLSearchParams(location.search);
    const diagnostics = query.has('audit');
    const listeners = new AbortController();
    const { signal } = listeners;
    const sections = TOUR_IDS.map((id) => document.getElementById(id)!);
    let bounds = sections.map((section) => ({ top: section.offsetTop, height: section.offsetHeight }));
    let viewport = { width: window.innerWidth, height: window.innerHeight };
    let position = locateTour(bounds, window.scrollY, viewport.height);
    positionRef.current = position;
    let dispersion = tourPose(position.chapter, position.local).dispersion;
    let lastRead = 0;
    let session: FieldSession | undefined;
    let queuedFrame = 0;
    let boot = 0;

    function read(): FieldFrame {
      const mobile = viewport.width <= 760;
      const now = performance.now();
      const blending = !reduced.matches && now < viewTransitionUntilRef.current;

      if (viewRef.current === 'laboratory') {
        const paused = labPausedRef.current;
        const mapped = mapLaboratoryToField(labControlsRef.current);
        const fit = labFitRef.current;
        lastRead = 0;
        return {
          animate: !paused,
          static: reduced.matches && paused,
          paused,
          density: mapped.density,
          dispersion: mapped.dispersion,
          influence: paused ? 0 : mapped.influence,
          forceRadius: mapped.forceRadius,
          speed: mapped.speed,
          easeDispersion: 'laboratory',
          spreadFilm: true,
          smoothView: !reduced.matches && !paused,
          zoom: mobile ? 1 : 1.02,
          x: mobile ? 0 : 0.13,
          y: 0,
          fitTop: fit.top,
          fitBottom: fit.bottom,
          fitLeft: fit.left,
          fitRight: fit.right,
        };
      }

      const pose = tourPose(position.chapter, position.local);
      const target = reduced.matches ? (position.chapter === 3 ? 1 : 0) : pose.dispersion;
      const dt = Math.min(0.065, Math.max(0, (now - lastRead) * 0.001));
      // Scroll owns the target. Keep damping within a narrow band so it cannot
      // push the crest or the end of reformation across a chapter boundary.
      if (blending) {
        dispersion = target;
      } else {
        dispersion = reduced.matches || lastRead === 0 || target === 0 || target === 1
          ? target
          : clamp(expDamp(dispersion, target, dt, 0.07), target - 0.024, target + 0.024);
      }
      lastRead = now;
      const opened = reduced.matches ? Number(position.chapter > 0) : position.opening;
      const closing = position.chapter === 5 ? easeRange(0, 0.7, position.local) : 0;
      return {
        animate: !reduced.matches,
        static: reduced.matches,
        paused: false,
        density: 1,
        forceRadius: 0.41,
        dispersion,
        influence: reduced.matches || position.chapter === 5 ? 0 : pose.influence,
        speed: pose.speed,
        ...(blending ? { easeDispersion: 'laboratory' as const, smoothView: true } : {}),
        zoom: mobile ? 1.02 + 0.12 * (1 - opened) + 0.07 * closing : 1.02 + 0.34 * (1 - opened) + 0.13 * closing,
        minFilmX: 1.24 + 0.69 * dispersion,
        x: mobile ? 0 : 0.155 * (1 - opened) + 0.19 * closing,
        y: mobile ? 0.17 + 0.02 * (1 - opened) + 0.12 * closing : -0.305 * (1 - opened) + 0.072 * closing,
      };
    }

    function update() {
      if (viewRef.current === 'laboratory') return;
      const previous = position.chapter;
      position = locateTour(bounds, window.scrollY, viewport.height);
      positionRef.current = position;
      if (previous !== position.chapter) {
        setActive(position.chapter);
        if (reduced.matches) session?.redraw();
      }
    }

    function measure() {
      viewport = { width: window.innerWidth, height: window.innerHeight };
      if (viewRef.current === 'laboratory') return;
      const scrollY = window.scrollY;
      bounds = sections.map((section) => ({ top: section.getBoundingClientRect().top + scrollY, height: section.offsetHeight }));
      update();
    }
    measureRef.current = measure;

    function scroll() {
      if (viewRef.current === 'laboratory') return;
      if (!queuedFrame) queuedFrame = requestAnimationFrame(() => { queuedFrame = 0; update(); });
    }

    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener('scroll', scroll, { passive: true, signal });
    window.addEventListener('resize', measure, { passive: true, signal });
    reduced.addEventListener('change', () => {
      lastRead = 0;
      setReducedMotion(reduced.matches);
      if (reduced.matches) {
        labPausedRef.current = true;
        setLabPaused(true);
      }
      session?.reset();
    }, { signal });
    measure();
    setActive(position.chapter);

    const editorial = gsap.matchMedia();
    editorial.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(mark.parentElement, { opacity: 0.28, y: 13, duration: 0.92, ease: 'power2.out', clearProps: 'opacity,transform' });
      const migration = gsap.to(mark, {
        // Offset page travel while the large mark recedes below the fixed masthead.
        y: () => hero.offsetHeight * 0.37 - 16, scale: 0.78, opacity: 0,
        transformOrigin: 'left top', ease: 'none',
        scrollTrigger: { trigger: hero, start: 'top top', end: '37% top', scrub: true, invalidateOnRefresh: true },
        immediateRender: false,
      });
      return () => migration.scrollTrigger?.kill();
    });

    if (query.get('forcefallback') === '1') {
      setStatus('fallback');
    } else {
      // Let HTML and the in-repo poster paint before shaders and the 3D bake.
      boot = requestAnimationFrame(() => {
        boot = requestAnimationFrame(() => {
          void import('../gl/accretion/field').then(({ mountAccretion }) => {
            if (signal.aborted) return;
            session = mountAccretion({
              canvas: canvasElement, read, diagnostics,
              quality: (width, height) => width <= 760
                ? { composite: Math.min(1, 800 / Math.max(width, height)), volume: 0.70,
                    particles: Math.max(32_000, Math.min(82_000, Math.round(width * height / 7.6))) }
                : { composite: 1, volume: 0.75 },
              onFrame(audit) {
                if (diagnostics) {
                  window.matterExperienceAudit = {
                    ...audit,
                    ...position,
                    targetDispersion: viewRef.current === 'laboratory'
                      ? mapLaboratoryToField(labControlsRef.current).dispersion
                      : tourPose(position.chapter, position.local).dispersion,
                    view: viewRef.current,
                    labControls: { ...labControlsRef.current },
                  };
                }
              },
              onReady: () => setStatus('live'),
              onUnavailable: () => setStatus('fallback'),
            });
            sessionRef.current = session;
            if (diagnostics) window.matterExperienceMeasure = session.measure;
          }).catch(() => { if (!signal.aborted) setStatus('fallback'); });
        });
      });
    }

    return () => {
      listeners.abort();
      cancelAnimationFrame(boot);
      cancelAnimationFrame(queuedFrame);
      observer.disconnect();
      editorial.revert();
      session?.dispose();
      sessionRef.current = undefined;
      measureRef.current = null;
      if (diagnostics) {
        delete window.matterExperienceAudit;
        delete window.matterExperienceMeasure;
      }
    };
  }, []);

  const enterLaboratory = useCallback((pushHistory = true) => {
    if (viewRef.current === 'laboratory') return;
    returnTargetRef.current = {
      scrollY: window.scrollY,
      chapter: positionRef.current.chapter,
    };
    sessionRef.current?.release();
    viewTransitionUntilRef.current = performance.now() + 700;
    viewRef.current = 'laboratory';
    // A focus request belongs to the visit that asked for it; a later normal
    // entry must start with the default drawer state and the heading focus.
    setControlsFocusRequest(0);
    setView('laboratory');
    if (pushHistory && location.hash !== '#laboratory') {
      history.pushState({ view: 'laboratory' }, '', `${location.pathname}${location.search}#laboratory`);
    }
    sessionRef.current?.redraw();
  }, []);

  const exitLaboratory = useCallback((targetId?: ExperienceTarget, pushHistory = true) => {
    if (viewRef.current === 'experience') {
      if (targetId) scrollToSection(targetId);
      return;
    }
    const saved = returnTargetRef.current;
    const fallbackId: ExperienceTarget = saved && saved.chapter >= 1 && saved.chapter <= 4
      ? (`chapter-0${saved.chapter}` as ExperienceTarget)
      : 'chapter-01';
    const nextId = targetId ?? fallbackId;
    if (targetId) {
      returnTargetRef.current = { scrollY: 0, chapter: saved?.chapter ?? 1, hash: targetId };
    }
    sessionRef.current?.release();
    viewTransitionUntilRef.current = performance.now() + 700;
    viewRef.current = 'experience';
    setControlsFocusRequest(0);
    setView('experience');
    if (pushHistory) {
      history.pushState({ view: 'experience' }, '', `${location.pathname}${location.search}${experienceHash(nextId)}`);
    }
  }, [scrollToSection]);

  useLayoutEffect(() => {
    if (view === 'laboratory') {
      const focus = labFocusRef.current;
      labFocusRef.current = 'heading';
      if (focus === 'controls') {
        requestControlsFocus();
        return undefined;
      }
      const raf = requestAnimationFrame(() => {
        labHeadingRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }

    const saved = returnTargetRef.current;
    if (saved?.hash) {
      const targetEl = document.getElementById(saved.hash);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'instant' });
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    } else if (saved) {
      window.scrollTo({ top: saved.scrollY, behavior: 'instant' });
    } else if (startup && startup.view === 'experience') {
      // Initial deep link. Resolve the allowlisted id, never the raw fragment.
      document.getElementById(startup.id)?.scrollIntoView({ behavior: 'instant' });
    }
    returnTargetRef.current = null;
    measureRef.current?.();
    ScrollTrigger.refresh();
    sessionRef.current?.redraw();
    return undefined;
  }, [requestControlsFocus, startup, view]);

  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>('.tour-header');
    const rail = view === 'laboratory' ? document.querySelector<HTMLElement>('.lab-rail') : null;
    if (!rail) {
      labFitRef.current = { top: 0, bottom: 1, left: 0, right: 1 };
      return undefined;
    }

    const update = () => {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const mobile = width <= 760;
      const shortLandscape = !mobile && height <= 640;
      if (!mobile && !shortLandscape) {
        labFitRef.current = { top: 0, bottom: 1, left: 0, right: 1 };
        return;
      }
      const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
      const railRect = rail.getBoundingClientRect();
      if (mobile) {
        const top = Math.min(0.4, Math.max(0, (headerBottom + 8) / height));
        const bottom = Math.max(top + 0.12, Math.min(1, (railRect.top - 8) / height));
        labFitRef.current = { top, bottom, left: 0, right: 1 };
      } else {
        const top = Math.min(0.4, Math.max(0, (headerBottom + 8) / height));
        const bottom = Math.max(top + 0.12, Math.min(1, (height - 8) / height));
        const left = Math.min(0.6, Math.max(0, (railRect.right + 12) / width));
        const right = Math.max(left + 0.12, Math.min(1, (width - 8) / width));
        labFitRef.current = { top, bottom, left, right };
      }
      if (labPausedRef.current) sessionRef.current?.redraw();
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    if (header) observer.observe(header);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [view]);

  useEffect(() => {
    const onPopOrHash = () => {
      const target = parseNavigation(location.hash);
      if (!target) {
        if (!decodeFragment(location.hash) && viewRef.current === 'laboratory') {
          // The hash was cleared (Back to a hashless history entry).
          exitLaboratory(undefined, false);
        }
        // Unknown fragments are ignored: no selector, no view change.
        return;
      }
      if (target.view === 'laboratory') {
        if (viewRef.current === 'laboratory') {
          if (target.focus === 'controls') requestControlsFocus();
          return;
        }
        labFocusRef.current = target.focus;
        enterLaboratory(false);
        return;
      }
      if (viewRef.current === 'laboratory') {
        exitLaboratory(target.id, false);
      } else {
        scrollToSection(target.id);
      }
    };
    window.addEventListener('popstate', onPopOrHash);
    window.addEventListener('hashchange', onPopOrHash);
    return () => {
      window.removeEventListener('popstate', onPopOrHash);
      window.removeEventListener('hashchange', onPopOrHash);
    };
  }, [enterLaboratory, exitLaboratory, requestControlsFocus, scrollToSection]);

  const handleControlChange = useCallback((key: keyof LaboratoryControls, rawValue: number) => {
    const value = clampLabControl(rawValue);
    const next = { ...labControlsRef.current, [key]: value };
    labControlsRef.current = next;
    setLabControls(next);
    if (labPausedRef.current || reducedMotion) {
      sessionRef.current?.redraw();
    }
  }, [reducedMotion]);

  const handleTogglePause = useCallback(() => {
    const next = !labPausedRef.current;
    labPausedRef.current = next;
    setLabPaused(next);
    setLabStatus(next ? 'Motion paused.' : 'Motion resumed.');
    sessionRef.current?.redraw();
  }, []);

  const handleReset = useCallback(() => {
    labControlsRef.current = DEFAULT_LAB_CONTROLS;
    setLabControls(DEFAULT_LAB_CONTROLS);
    const paused = reducedMotion;
    labPausedRef.current = paused;
    setLabPaused(paused);
    sessionRef.current?.reset();
    setLabStatus('Parameters reset to default.');
  }, [reducedMotion]);

  const handleExport = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || status !== 'live' || exporting) return;
    setExporting(true);
    setLabStatus('Exporting PNG…');
    try {
      const { blob, width, height } = await session.exportPng();
      const filename = formatExportFilename();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLabStatus(`Saved ${filename} (${width} × ${height}).`);
    } catch {
      setLabStatus('PNG export failed. Try again.');
    } finally {
      setExporting(false);
    }
  }, [exporting, status]);

  return (
    <div
      className="experience"
      ref={root}
      data-chapter={active}
      data-render={status}
      data-view={view}
      data-paused={view === 'laboratory' && labPaused ? 'true' : 'false'}
    >
      {view === 'laboratory' ? (
        <a
          className="tour-skip"
          href="#lab-controls-body"
          onClick={(event) => {
            // Moving focus inside the Laboratory must not be treated as a
            // navigation away from it.
            event.preventDefault();
            requestControlsFocus();
          }}
        >
          Skip to laboratory controls
        </a>
      ) : (
        <a className="tour-skip" href="#chapter-01">Skip to the experience</a>
      )}
      <div className="tour-stage" aria-hidden="true">
        <img className="tour-poster" src={posterUrl} alt="" fetchPriority="high" />
        <canvas ref={canvas} className="tour-canvas" aria-hidden="true" />
      </div>

      <header className="tour-header">
        <a
          className="tour-mark"
          href="#opening"
          aria-label="MATTER, opening"
          onClick={(event) => {
            if (viewRef.current === 'laboratory') {
              event.preventDefault();
              exitLaboratory('opening', true);
            }
          }}
        >
          MATTER
        </a>
        <nav className="tour-links" aria-label="Main navigation">
          <a
            href="#chapter-01"
            aria-current={view === 'experience' && active !== 5 ? 'location' : undefined}
            onClick={(event) => {
              if (viewRef.current === 'laboratory') {
                event.preventDefault();
                exitLaboratory(undefined, true);
              }
            }}
          >
            Experience
          </a>
          <a
            href="#laboratory"
            aria-current={view === 'laboratory' ? 'page' : active === 5 ? 'location' : undefined}
            onClick={(event) => {
              event.preventDefault();
              enterLaboratory(true);
            }}
          >
            Laboratory
          </a>
        </nav>
      </header>

      {view === 'experience' && (
        <nav className="tour-index" aria-label="Chapters">
          {CHAPTERS.map((chapter, index) => (
            <a
              key={chapter.name}
              href={TOUR_IDS[index + 1] ? '#' + TOUR_IDS[index + 1] : '#chapter-01'}
              aria-label={`Chapter ${index + 1}: ${chapter.name}`}
              aria-current={active === index + 1 ? 'location' : undefined}
            >
              {String(index + 1).padStart(2, '0')}
            </a>
          ))}
        </nav>
      )}

      {view === 'laboratory' && (
        <Laboratory
          controls={labControls}
          paused={labPaused}
          reducedMotion={reducedMotion}
          renderStatus={status}
          exporting={exporting}
          statusMessage={labStatus}
          headingRef={labHeadingRef}
          focusControls={controlsFocusRequest}
          onControlChange={handleControlChange}
          onTogglePause={handleTogglePause}
          onReset={handleReset}
          onExport={handleExport}
          onReturn={() => exitLaboratory(undefined, true)}
        />
      )}

      <main className="tour-main" hidden={view === 'laboratory'}>
        <section className="tour-opening" id="opening" ref={opening} aria-labelledby="opening-title">
          <h1 id="opening-title"><span ref={wordmark}>MATTER</span></h1>
          <p className="sr-only">
            A single silver material turns in the dark. Scroll through four chapters to see it hold, fold, disperse into grains, and gather again. It is a procedural artwork, not a physical simulation; the same material is available as a live interactive study in the Laboratory.
          </p>
          <div className="opening-caption">
            <p className="opening-title">Accretion</p>
            <p className="opening-tagline">{TAGLINE}</p>
          </div>
          <a className="opening-enter" href="#chapter-01">
            Enter the experience
            <svg aria-hidden="true" viewBox="0 0 12 16" width="12" height="16"><path d="M6 1v13m-4-4 4 4 4-4" fill="none" stroke="currentColor" /></svg>
          </a>
        </section>

        {status === 'fallback' && (
          <p className="tour-fallback" role="status">Live rendering is unavailable. The artwork is shown as a still.</p>
        )}

        {CHAPTERS.map((chapter, index) => (
          <section
            className={`tour-chapter tour-chapter--${chapter.side}`}
            key={chapter.name}
            id={TOUR_IDS[index + 1]}
            tabIndex={-1}
            aria-labelledby={`chapter-title-${index + 1}`}
          >
            <div className="chapter-copy">
              <h2 id={`chapter-title-${index + 1}`}>{chapter.name}</h2>
              <p>{chapter.text}</p>
            </div>
          </section>
        ))}

        <section className="tour-lab" id="laboratory-entry" tabIndex={-1} aria-labelledby="laboratory-title">
          <div className="lab-copy">
            <h2 id="laboratory-title">Laboratory</h2>
            <p>Accretion is a computational art experiment inspired by how matter folds and disperses. It uses a procedural field to explore those forms. Scientific validation is outside the scope of the work.</p>
            <div className="lab-entry-actions">
              <button type="button" className="lab-entry-button" onClick={() => enterLaboratory(true)}>
                Open Laboratory
              </button>
              <a href="#opening">Back to the opening</a>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
