import type { ChapterNumber, MaterialPreset } from './chapters';

export type EnvFormat = 'auto' | 'rgba8';

export interface ExperienceParams {
  /** Explicit chapter from ?chapter=1..4, otherwise null (natural scroll). */
  chapter: ChapterNumber | null;
  /** Explicit document progress 0..1 from ?progress=, otherwise null. */
  progress: number | null;
  /** Deterministic material study from ?state=eq|pert|cont|ret. */
  preset: MaterialPreset | null;
  /** Manual dispersion 0..1 from ?d= (material studies). */
  manualDispersion: number | null;
  /** Manual influence 0..1 from ?e= (material studies). */
  manualEnergy: number | null;
  /** Render a single deterministic frame, then stop the loop. */
  frozen: boolean;
  /** ?cal=1 — undisplaced sphere calibration of the environment and BRDF. */
  calibrate: boolean;
  /** ?envdebug=1 — development view of the baked equirect environment. */
  envDebug: boolean;
  /** ?envformat=rgba8 — force RGBA8 environment upload for parity checks. */
  envFormat: EnvFormat;
  /** Capture luminance statistics from the presented framebuffer. */
  stats: boolean;
  /** Publish submitted frame inputs for reproducible local verification. */
  audit: boolean;
  /** ?artwork=1 — diagnostic view hiding editorial UI and text masks. */
  artworkOnly: boolean;
  /** Force the static poster path to prove the failure state. */
  forceFallback: boolean;
  /** User preference, read at load. */
  reducedMotion: boolean;
}

function readChapter(raw: string | null): ChapterNumber | null {
  if (raw === null) return null;
  const value = Number.parseInt(raw, 10);
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : null;
}

function readUnit(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}

function readPreset(raw: string | null): MaterialPreset | null {
  return raw === 'eq' || raw === 'pert' || raw === 'cont' || raw === 'ret' ? raw : null;
}

/**
 * `?progress=0.63` jumps to an exact scroll fraction. It exists alongside
 * `?chapter=` so a frame can be captured at a stated progress value rather than
 * at whatever the section heights happen to produce.
 */
function readProgress(raw: string | null): number | null {
  return readUnit(raw);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function readExperienceParams(
  search: string = typeof window === 'undefined' ? '' : window.location.search,
): ExperienceParams {
  const query = new URLSearchParams(search);
  const preset = readPreset(query.get('state'));
  const manualDispersion = readUnit(query.get('d'));
  const manualEnergy = readUnit(query.get('e'));
  const calibrate = query.get('cal') === '1';
  const envDebug = query.get('envdebug') === '1';
  const envFormat: EnvFormat = query.get('envformat') === 'rgba8' ? 'rgba8' : 'auto';
  // The study URL is a single deterministic frame by definition. Requiring
  // `&frozen=1` as well would only create a way to get the wrong frame.
  const study = preset !== null || manualDispersion !== null || calibrate;
  return {
    chapter: readChapter(query.get('chapter')),
    progress: readProgress(query.get('progress')),
    preset,
    manualDispersion,
    manualEnergy,
    calibrate,
    envDebug,
    envFormat,
    frozen: query.get('frozen') === '1' || study || envDebug,
    stats: query.get('stats') === '1',
    audit: query.get('audit') === '1',
    artworkOnly: query.get('artwork') === '1',
    forceFallback: query.get('forcefallback') === '1',
    reducedMotion: prefersReducedMotion(),
  };
}
