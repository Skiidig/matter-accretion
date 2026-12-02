/**
 * Single source of truth for the four chapters: editorial copy and the mapping
 * from scroll progress (0..1) to the material's simulation state.
 *
 * Everything in this module is pure. Seams between bands are guaranteed by
 * construction (each band starts at the value the previous one ended on) and
 * the values are eased with smoothstep inside the band, so the derivative is
 * also continuous — no visible jump at a band edge.
 *
 * The band edges are derived from the document layout (see LAYOUT), not tuned by
 * hand: each chapter's section is one viewport tall, so its material band starts
 * where the previous section's seam crosses the viewport centre. That is what
 * keeps the material in step with the copy as the page height changes.
 */

export type ChapterNumber = 1 | 2 | 3 | 4;
export type ChapterSide = 'left' | 'right';

export interface SimulationState {
  dispersion: number;
  /** How much of the previous maximum dispersion the body still remembers. */
  residual: number;
  cameraZ: number;
  coreScale: number;
  grainOpen: number;
}

/** Deterministic material study presets. One per chapter, plus manual states. */
export type MaterialPreset = 'eq' | 'pert' | 'cont' | 'ret';

export interface ChapterState extends SimulationState {
  progress: number;
  chapter: ChapterNumber;
}

export interface RailRow {
  label: string;
  value: string;
}

export interface ChapterCopy {
  number: ChapterNumber;
  index: string;
  title: string;
  lede: string;
  body: string;
  side: ChapterSide;
  rail?: readonly RailRow[];
  hint?: string;
  materialDescription: string;
}

interface BandSpec {
  chapter: ChapterNumber;
  start: number;
  end: number;
  from: SimulationState;
  to: SimulationState;
}

/**
 * Layout constants mirrored from `styles/global.css` (desktop ≥1280px), in
 * viewports. The chapter sections are one viewport tall and the hero is one
 * viewport, so where a section seam crosses the viewport centre — and therefore
 * where one chapter's material state should hand over to the next — is
 * `hero + k·chapter − 0.5` viewports down, over the scrollable range.
 *
 * If either height changes, the band edges below change with it. Keeping them
 * derived (instead of four hand-tuned numbers) is the only way the material can
 * stay centred on the copy it belongs to.
 */
export const LAYOUT = {
  hero: 1,
  chapter: 1,
  /** `.closing` min-height 48vh; it measures ≈0.50 at 1080p. */
  closing: 0.5,
} as const;

const SCROLLABLE = LAYOUT.hero + 4 * LAYOUT.chapter + LAYOUT.closing - 1;

/** Progress at which section `k` and `k + 1` swap places around the viewport centre. */
function seam(k: number): number {
  return (LAYOUT.hero + k * LAYOUT.chapter - 0.5) / SCROLLABLE;
}

export const BAND_EDGES = [0, seam(1), seam(2), seam(3), 1] as const;

/**
 * The chapter bands. Dispersion rises to 0.55 by the end of Perturbation (the
 * canonical `pert` study), reaches 1.0 at the end of Continuum, then reforms to
 * 0.02 while keeping a residual asymmetry. The residual is the material's
 * memory: Return is a different body, not a rewind.
 */
export const BANDS: readonly BandSpec[] = [
  {
    chapter: 1,
    start: BAND_EDGES[0],
    end: BAND_EDGES[1],
    from: { dispersion: 0, residual: 0, cameraZ: 3.0, coreScale: 1, grainOpen: 0 },
    to: { dispersion: 0.04, residual: 0, cameraZ: 3.02, coreScale: 1, grainOpen: 0 },
  },
  {
    chapter: 2,
    start: BAND_EDGES[1],
    end: BAND_EDGES[2],
    from: { dispersion: 0.04, residual: 0, cameraZ: 3.02, coreScale: 1, grainOpen: 0 },
    to: { dispersion: 0.55, residual: 0.1, cameraZ: 3.16, coreScale: 0.97, grainOpen: 0.35 },
  },
  {
    chapter: 3,
    start: BAND_EDGES[2],
    end: BAND_EDGES[3],
    from: { dispersion: 0.55, residual: 0.1, cameraZ: 3.16, coreScale: 0.97, grainOpen: 0.35 },
    to: { dispersion: 1, residual: 0.22, cameraZ: 4.35, coreScale: 0.7, grainOpen: 1 },
  },
  {
    chapter: 4,
    start: BAND_EDGES[3],
    end: BAND_EDGES[4],
    from: { dispersion: 1, residual: 0.22, cameraZ: 4.35, coreScale: 0.7, grainOpen: 1 },
    to: { dispersion: 0.02, residual: 0.45, cameraZ: 3.02, coreScale: 0.985, grainOpen: 0.04 },
  },
];

export const CHAPTERS: readonly ChapterCopy[] = [
  {
    number: 1,
    index: '01 / 04',
    title: 'Equilibrium',
    lede: 'Matter holds a shape the way a held breath holds a room.',
    body: 'A sphere at rest is not an absence of force. Pressure, tension and temperature negotiate continuously across its surface. What reads as solid is a settlement — precise, temporary, and alive.',
    side: 'left',
    rail: [
      { label: 'State', value: 'Cohesive' },
      { label: 'Force', value: 'Zero' },
    ],
    materialDescription:
      'The material is a dense metallic core, breathing slowly.',
  },
  {
    number: 2,
    index: '02 / 04',
    title: 'Perturbation',
    lede: 'Influence is a local argument with a global answer.',
    body: 'Bring the pointer close and the surface answers where the force lands, then carries the argument outward. Deformation is never isolated: the whole body answers what touches part of it.',
    side: 'right',
    hint: 'MOVE · HOLD · RELEASE',
    materialDescription:
      'The material is a metallic core disturbed by the pointer; a ridge travels across its surface and slowly relaxes.',
  },
  {
    number: 3,
    index: '03 / 04',
    title: 'Continuum',
    lede: 'Enough energy, and a surface becomes a weather.',
    body: 'Cohesion loosens. Grains leave the core in one direction and become flow — a field with density, not decoration. The substance has not changed. Only its agreement has.',
    side: 'left',
    rail: [{ label: 'State', value: 'Dispersing' }],
    materialDescription:
      'The material has loosened into a wide field of fine grains flowing in one direction.',
  },
  {
    number: 4,
    index: '04 / 04',
    title: 'Return',
    lede: 'Nothing here is lost. It is only out of formation.',
    body: 'The field slows, folds back, and settles into a core again. What returns is not identical to what left. It carries the memory of having been moved.',
    side: 'right',
    materialDescription:
      'The field is folding back into a dense core that carries the memory of having moved.',
  },
];

export function clampProgress(progress: number): number {
  if (Number.isNaN(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}

export function chapterIndexAt(progress: number): ChapterNumber {
  const p = clampProgress(progress);
  if (p < BAND_EDGES[1]) return 1;
  if (p < BAND_EDGES[2]) return 2;
  if (p < BAND_EDGES[3]) return 3;
  return 4;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function mixState(from: SimulationState, to: SimulationState, t: number): SimulationState {
  return {
    dispersion: from.dispersion + (to.dispersion - from.dispersion) * t,
    residual: from.residual + (to.residual - from.residual) * t,
    cameraZ: from.cameraZ + (to.cameraZ - from.cameraZ) * t,
    coreScale: from.coreScale + (to.coreScale - from.coreScale) * t,
    grainOpen: from.grainOpen + (to.grainOpen - from.grainOpen) * t,
  };
}

/** Map progress 0..1 to the material state. Linear interpolation of smoothstep. */
export function stateAt(progress: number): ChapterState {
  const p = clampProgress(progress);

  let band = BANDS[BANDS.length - 1] as BandSpec;
  for (const candidate of BANDS) {
    if (p >= candidate.start && p < candidate.end) {
      band = candidate;
      break;
    }
  }

  const span = band.end - band.start;
  const local = span <= 0 ? 1 : (p - band.start) / span;
  const eased = smooth(Math.min(1, Math.max(0, local)));
  const state = mixState(band.from, band.to, eased);

  return {
    progress: p,
    chapter: band.chapter,
    ...state,
  };
}

/** Midpoint of a chapter's progress band — used by tests and deterministic captures. */
export function bandMidpoint(chapter: ChapterNumber): number {
  const band = BANDS.find((candidate) => candidate.chapter === chapter);
  if (!band) return 0;
  return (band.start + band.end) / 2;
}

export function chapterCopy(chapter: ChapterNumber): ChapterCopy {
  const found = CHAPTERS.find((candidate) => candidate.number === chapter);
  return found ?? (CHAPTERS[0] as ChapterCopy);
}

/**
 * Invert the ascending half of the dispersion curve (bands 01–03). Manual
 * `?d=` studies therefore inherit the same camera, scale and grain state as
 * scroll — there is no second state model to drift out of sync.
 */
export function progressForDispersion(dispersion: number): number {
  const target = Math.min(1, Math.max(0, dispersion));
  let low: number = BAND_EDGES[0];
  let high: number = BAND_EDGES[3];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (stateAt(middle).dispersion < target) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export function stateForDispersion(dispersion: number): ChapterState {
  return stateAt(progressForDispersion(dispersion));
}

/** Canonical progress of each deterministic study frame. */
export function presetProgress(preset: MaterialPreset): number {
  switch (preset) {
    case 'eq':
      return 0;
    case 'pert':
      return BAND_EDGES[2] - 1e-6;
    case 'cont':
      return BAND_EDGES[3] - 1e-6;
    case 'ret':
      return 1;
  }
}

export const PRESET_ENERGY: Record<MaterialPreset, number> = {
  eq: 0,
  pert: 0.78,
  cont: 0.12,
  ret: 0,
};

export const PRESET_CHAPTER: Record<MaterialPreset, ChapterNumber> = {
  eq: 1,
  pert: 2,
  cont: 3,
  ret: 4,
};

/** The material state a preset renders. Same maths as the scroll state. */
export function statePreset(preset: MaterialPreset): ChapterState {
  return stateAt(presetProgress(preset));
}
