import { describe, expect, it } from 'vitest';
import {
  BANDS,
  BAND_EDGES,
  CHAPTERS,
  LAYOUT,
  PRESET_CHAPTER,
  PRESET_ENERGY,
  bandMidpoint,
  chapterIndexAt,
  clampProgress,
  presetProgress,
  progressForDispersion,
  stateAt,
  stateForDispersion,
  statePreset,
  type MaterialPreset,
  type SimulationState,
} from './chapters';

const SEAMS = [BAND_EDGES[1], BAND_EDGES[2], BAND_EDGES[3]];

function expectSameState(a: SimulationState, b: SimulationState, tolerance = 1e-9): void {
  expect(Math.abs(a.dispersion - b.dispersion)).toBeLessThan(tolerance);
  expect(Math.abs(a.residual - b.residual)).toBeLessThan(tolerance);
  expect(Math.abs(a.cameraZ - b.cameraZ)).toBeLessThan(tolerance);
  expect(Math.abs(a.coreScale - b.coreScale)).toBeLessThan(tolerance);
  expect(Math.abs(a.grainOpen - b.grainOpen)).toBeLessThan(tolerance);
}

describe('chapter mapping', () => {
  it('has no jump at the band seams', () => {
    for (const seam of SEAMS) {
      const before = stateAt(seam - 1e-7);
      const at = stateAt(seam);
      expectSameState(before, at, 1e-6);
    }
  });

  it('ends exactly where the next band starts', () => {
    for (let i = 0; i < BANDS.length - 1; i += 1) {
      const band = BANDS[i]!;
      const next = BANDS[i + 1]!;
      expect(band.end).toBe(next.start);
      expectSameState(band.to, next.from, 1e-9);
    }
  });

  it('clamps progress outside 0..1 and handles NaN', () => {
    expectSameState(stateAt(-4), stateAt(0));
    expectSameState(stateAt(9), stateAt(1));
    expectSameState(stateAt(Number.NaN), stateAt(0));
    expect(clampProgress(0.4)).toBe(0.4);
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampProgress(Number.NaN)).toBe(0);
  });

  it('maps progress to the correct chapter, including boundaries', () => {
    expect(chapterIndexAt(0)).toBe(1);
    expect(chapterIndexAt(SEAMS[0]! - 1e-6)).toBe(1);
    expect(chapterIndexAt(SEAMS[0]!)).toBe(2);
    expect(chapterIndexAt(SEAMS[1]! - 1e-6)).toBe(2);
    expect(chapterIndexAt(SEAMS[1]!)).toBe(3);
    expect(chapterIndexAt(SEAMS[2]! - 1e-6)).toBe(3);
    expect(chapterIndexAt(SEAMS[2]!)).toBe(4);
    expect(chapterIndexAt(1)).toBe(4);
  });

  it('increases dispersion monotonically inside band 03', () => {
    let previous = Number.NEGATIVE_INFINITY;
    for (let p = BAND_EDGES[2]; p <= BAND_EDGES[3]; p += 0.0005) {
      const dispersion = stateAt(p).dispersion;
      expect(dispersion).toBeGreaterThanOrEqual(previous);
      previous = dispersion;
    }
    expect(stateAt(BAND_EDGES[2]).dispersion).toBeCloseTo(0.55, 9);
    expect(stateAt(BAND_EDGES[3]).dispersion).toBeCloseTo(1, 9);
  });

  it('keeps every value inside its authored range', () => {
    for (let p = 0; p <= 1; p += 0.001) {
      const state = stateAt(p);
      expect(state.dispersion).toBeGreaterThanOrEqual(0);
      expect(state.dispersion).toBeLessThanOrEqual(1);
      expect(state.residual).toBeGreaterThanOrEqual(0);
      expect(state.residual).toBeLessThanOrEqual(0.45);
      expect(state.cameraZ).toBeGreaterThanOrEqual(3.0);
      expect(state.cameraZ).toBeLessThanOrEqual(4.35);
      expect(state.coreScale).toBeGreaterThanOrEqual(0.7);
      expect(state.coreScale).toBeLessThanOrEqual(1);
      expect(state.grainOpen).toBeGreaterThanOrEqual(0);
      expect(state.grainOpen).toBeLessThanOrEqual(1);
    }
  });

  it('places each chapter midpoint inside its own band', () => {
    for (const chapter of CHAPTERS) {
      const midpoint = bandMidpoint(chapter.number);
      expect(chapterIndexAt(midpoint)).toBe(chapter.number);
    }
  });

  /**
   * The bands are only useful if they follow the document: a section's copy is
   * centred in the viewport at its centre, so the material band for that chapter
   * must be centred there too. Both sides are computed from LAYOUT, which mirrors
   * the CSS — so this fails loudly if either drifts.
   */
  it('centres each band on its editorial section', () => {
    const scrollable = LAYOUT.hero + 4 * LAYOUT.chapter + LAYOUT.closing - 1;
    for (let k = 1; k <= 4; k += 1) {
      const sectionTop = LAYOUT.hero + (k - 1) * LAYOUT.chapter;
      // Scroll offset at which this section's copy is at the viewport centre.
      const centre = (sectionTop + LAYOUT.chapter / 2 - 0.5) / scrollable;
      const band = BANDS.find((candidate) => candidate.chapter === k)!;
      expect(centre).toBeGreaterThan(band.start);
      expect(centre).toBeLessThan(band.end);
      // Chapter 01 shares its band with the hero, so it is the one band whose
      // midpoint sits ahead of its section centre.
      if (k > 1) expect(Math.abs(centre - (band.start + band.end) / 2)).toBeLessThan(0.002);
    }
  });

  it('inverts dispersion without inventing a second state model', () => {
    for (const dispersion of [0, 0.04, 0.2, 0.55, 0.7, 0.9, 1]) {
      expect(stateForDispersion(dispersion).dispersion).toBeCloseTo(dispersion, 4);
      expect(progressForDispersion(dispersion)).toBeGreaterThanOrEqual(0);
      expect(progressForDispersion(dispersion)).toBeLessThanOrEqual(BAND_EDGES[3]);
    }
    expect(stateForDispersion(0.55).chapter).toBe(2);
    expect(stateForDispersion(1).chapter).toBe(3);
  });

  it('maps each preset to its own chapter and canonical dispersion', () => {
    const presets: MaterialPreset[] = ['eq', 'pert', 'cont', 'ret'];
    const expected: Record<MaterialPreset, number> = {
      eq: 0,
      pert: 0.55,
      cont: 1,
      ret: 0.02,
    };
    for (const preset of presets) {
      const state = statePreset(preset);
      expect(state.chapter).toBe(PRESET_CHAPTER[preset]);
      expect(state.dispersion).toBeCloseTo(expected[preset], 2);
      expect(presetProgress(preset)).toBeGreaterThanOrEqual(0);
      expect(presetProgress(preset)).toBeLessThanOrEqual(1);
      expect(PRESET_ENERGY[preset]).toBeGreaterThanOrEqual(0);
      expect(PRESET_ENERGY[preset]).toBeLessThanOrEqual(1);
    }
    // Return reforms but is not the hero: it keeps a directional memory.
    expect(statePreset('ret').residual).toBeGreaterThan(0.3);
    expect(statePreset('eq').residual).toBe(0);
  });

  it('keeps the chapter copy exact', () => {
    expect(CHAPTERS.map((chapter) => chapter.title)).toEqual([
      'Equilibrium',
      'Perturbation',
      'Continuum',
      'Return',
    ]);
    expect(CHAPTERS[0]!.lede).toBe(
      'Matter holds a shape the way a held breath holds a room.',
    );
  });
});
