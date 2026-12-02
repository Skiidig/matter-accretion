import { clamp } from './math';

export type TourChapter = 0 | 1 | 2 | 3 | 4 | 5;

export const TOUR_IDS = ['opening', 'chapter-01', 'chapter-02', 'chapter-03', 'chapter-04', 'laboratory-entry'] as const;

interface SectionBounds { top: number; height: number }
export interface TourPosition {
  chapter: TourChapter;
  local: number;
  opening: number;
}

export function easeRange(min: number, max: number, x: number): number {
  const t = clamp((x-min)/(max-min),0,1);
  return t*t*(3-2*t);
}

/** Use the same viewport reading line for the material and chapter navigation. */
export function locateTour(sections: readonly SectionBounds[], y: number, height: number): TourPosition {
  const readingLine = y + 0.48*height;
  let chapter: TourChapter = 0;
  for (let i = 1; i < sections.length && i < TOUR_IDS.length; i += 1) {
    if (readingLine >= sections[i]!.top) chapter = i as TourChapter;
  }
  const section = sections[chapter];
  return {
    chapter,
    local: section ? clamp((readingLine-section.top)/Math.max(1,section.height),0,1) : 0,
    opening: easeRange(0.01,0.74,y/Math.max(1,sections[0]?.height ?? height)),
  };
}

export function tourPose(chapter: TourChapter, local: number) {
  switch (chapter) {
    case 0:
    case 1:
      return { dispersion: 0, influence: 0.35, speed: 0.65 };
    case 2: {
      const open = easeRange(0.16,0.93,local);
      const invitation = easeRange(0,0.19,local)*(1-easeRange(0.68,1,local));
      return { dispersion: 0.24*open, influence: 0.35+0.65*invitation, speed: 0.65+0.10*open };
    }
    case 3: {
      const spread = easeRange(0.01,0.62,local);
      return { dispersion: 0.24+0.76*spread, influence: 0.35-0.08*spread, speed: 0.75-0.14*spread };
    }
    case 4: {
      const reform = easeRange(0.02,0.77,local);
      return { dispersion: 1-reform, influence: 0.27-0.19*reform, speed: 0.61-0.22*reform };
    }
    case 5:
      return { dispersion: 0, influence: 0.08, speed: 0.39 };
  }
}
