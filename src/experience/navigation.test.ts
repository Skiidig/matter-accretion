import { describe, expect, it } from 'vitest';
import { decodeFragment, experienceHash, parseNavigation } from './navigation';

describe('decodeFragment', () => {
  it('responds to the canonical, empty and unknown inputs', () => {
    expect(decodeFragment('')).toBe('');
    expect(decodeFragment('#')).toBe('');
    expect(decodeFragment('#chapter-02')).toBe('chapter-02');
    expect(decodeFragment('chapter-02')).toBe('chapter-02');
    expect(decodeFragment('#not-a-section')).toBe('not-a-section');
  });

  it('decodes valid percent escapes', () => {
    expect(decodeFragment('#%63hapter-02')).toBe('chapter-02');
    expect(decodeFragment('#chapter%2D02')).toBe('chapter-02');
    expect(decodeFragment('#lab%2Dcontrols%2Dbody')).toBe('lab-controls-body');
    expect(decodeFragment('#%6Caboratory')).toBe('laboratory');
  });

  it('returns the raw text instead of throwing on malformed escapes', () => {
    expect(decodeFragment('#chapter-02%')).toBe('chapter-02%');
    expect(decodeFragment('#100%')).toBe('100%');
    expect(decodeFragment('#%E0%A4%A')).toBe('%E0%A4%A');
    expect(decodeFragment('#%')).toBe('%');
  });
});

describe('parseNavigation', () => {
  it('accepts every supported experience section', () => {
    for (const id of ['opening', 'chapter-01', 'chapter-02', 'chapter-03', 'chapter-04', 'laboratory-entry']) {
      expect(parseNavigation(`#${id}`)).toEqual({ view: 'experience', id });
    }
  });

  it('accepts percent-encoded experience sections', () => {
    expect(parseNavigation('#%63hapter-03')).toEqual({ view: 'experience', id: 'chapter-03' });
    expect(parseNavigation('#chapter%2D04')).toEqual({ view: 'experience', id: 'chapter-04' });
  });

  it('preserves direct Laboratory entry, plain and encoded', () => {
    expect(parseNavigation('#laboratory')).toEqual({ view: 'laboratory', focus: 'heading' });
    expect(parseNavigation('#%6Caboratory')).toEqual({ view: 'laboratory', focus: 'heading' });
    expect(parseNavigation('#lab-studio-title')).toEqual({ view: 'laboratory', focus: 'heading' });
  });

  it('routes the laboratory controls target to the controls focus owner', () => {
    expect(parseNavigation('#lab-controls-body')).toEqual({ view: 'laboratory', focus: 'controls' });
  });

  it('rejects malformed, empty, unknown and reserved fragments', () => {
    for (const hash of [
      '', '#', '#chapter-02%', '#100%', '#%E0%A4%A', '#%',
      '#chapter-05', '#unknown', '#lab-controls', '#CHAPTER-02',
      '#chapter-02]', '#chapter-02"', '#chapter-02[data-x]', '#%23laboratory',
      '#chapter-02?focus=1', '#chapter-02#chapter-03',
    ]) {
      expect(parseNavigation(hash)).toBeNull();
    }
  });

  it('never resolves inherited object properties as navigation targets', () => {
    for (const hash of [
      '#constructor', '#__proto__', '#prototype', '#toString', '#valueOf', '#hasOwnProperty',
    ]) {
      expect(parseNavigation(hash)).toBeNull();
    }
  });

  it('never resolves percent-encoded inherited properties either', () => {
    for (const hash of [
      '#%63onstructor',
      '#__pro%74o__',
      '#%5F%5Fproto%5F%5F',
      '#pro%74otype',
      '#to%53tring',
      '#%74oString',
    ]) {
      expect(parseNavigation(hash)).toBeNull();
    }
  });

  it('never returns a value that could be used as a CSS selector', () => {
    const result = parseNavigation('#chapter-02]');
    expect(result).toBeNull();
    expect(experienceHash('chapter-02')).toBe('#chapter-02');
  });
});
