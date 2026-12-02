import { clamp } from './math';

export interface LaboratoryControls {
  density: number;
  fieldStrength: number;
  dispersion: number;
  flowSpeed: number;
}

export interface LaboratoryFieldValues {
  density: number;
  influence: number;
  forceRadius: number;
  dispersion: number;
  speed: number;
}

export const DEFAULT_LAB_CONTROLS: Readonly<LaboratoryControls> = {
  density: 50,
  fieldStrength: 50,
  dispersion: 0,
  flowSpeed: 50,
};

export function clampLabControl(value: number): number {
  return Math.round(clamp(Number.isFinite(value) ? value : 0, 0, 100));
}

export function mapLaboratoryToField(controls: LaboratoryControls): LaboratoryFieldValues {
  const d = clampLabControl(controls.density) / 100;
  const f = clampLabControl(controls.fieldStrength) / 100;
  const disp = clampLabControl(controls.dispersion) / 100;
  const flow = clampLabControl(controls.flowSpeed) / 100;

  return {
    density: 0.30 + 1.20 * d + 0.40 * d * d,
    influence: f <= 0.5 ? 2 * f : 1 + 1.3 * (f - 0.5),
    forceRadius: 0.34 + 0.14 * f,
    dispersion: disp,
    speed: flow * 2.0,
  };
}

export function isDefaultLabControls(controls: LaboratoryControls): boolean {
  return (
    clampLabControl(controls.density) === DEFAULT_LAB_CONTROLS.density &&
    clampLabControl(controls.fieldStrength) === DEFAULT_LAB_CONTROLS.fieldStrength &&
    clampLabControl(controls.dispersion) === DEFAULT_LAB_CONTROLS.dispersion &&
    clampLabControl(controls.flowSpeed) === DEFAULT_LAB_CONTROLS.flowSpeed
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatExportFilename(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `matter-accretion-${yyyy}${mm}${dd}-${hh}${min}${ss}.png`;
}
