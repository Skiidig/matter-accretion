import { TOUR_IDS } from './accretionTour';

export type ExperienceTarget = (typeof TOUR_IDS)[number];
export type LaboratoryFocus = 'heading' | 'controls';

/**
 * An allowlisted navigation target. A fragment is never treated as a selector:
 * it is decoded, compared against known ids, and resolved with getElementById.
 */
export type NavigationTarget =
  | { view: 'experience'; id: ExperienceTarget }
  | { view: 'laboratory'; focus: LaboratoryFocus };

const EXPERIENCE_IDS = new Set<string>(TOUR_IDS);

/**
 * Laboratory fragments. `lab-studio-title` is kept because the previous skip
 * link used it; `lab-controls-body` is the controls region the skip link now
 * targets. A Map keeps the lookup to own keys only: fragments such as
 * `#constructor` or `#__proto__` can never resolve through Object.prototype.
 */
const LABORATORY_FRAGMENTS = new Map<string, LaboratoryFocus>([
  ['laboratory', 'heading'],
  ['lab-studio-title', 'heading'],
  ['lab-controls-body', 'controls'],
]);

/**
 * Remove the leading `#` and decode percent escapes. Malformed sequences
 * (`%`, `%E0%A4%A`, truncated UTF-8) fall back to the raw text so that a bad
 * URL can never throw; the raw result simply fails the allowlist.
 */
export function decodeFragment(hash: string): string {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Map a location hash to a supported target, or `null` when it is unknown. */
export function parseNavigation(hash: string): NavigationTarget | null {
  const id = decodeFragment(hash);
  if (!id) return null;
  const laboratoryFocus = LABORATORY_FRAGMENTS.get(id);
  if (laboratoryFocus) return { view: 'laboratory', focus: laboratoryFocus };
  if (EXPERIENCE_IDS.has(id)) return { view: 'experience', id: id as ExperienceTarget };
  return null;
}

/** The canonical hash for a supported experience section. */
export function experienceHash(id: ExperienceTarget): string {
  return `#${id}`;
}
