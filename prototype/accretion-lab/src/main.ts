import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import { mountAccretion } from '../../../src/gl/accretion/field';
import type { FieldAudit, Mode } from '../../../src/gl/accretion/field';

declare global {
  interface Window {
    accretionAudit?: FieldAudit;
    accretionMeasure?: (warmup?: number) => void;
  }
}

const params = new URLSearchParams(location.search);
const composition = params.get('composition') === '2' ? 2 : 1;
const fixedTime = Number(params.get('time')) || 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const capture = params.has('capture');
const canvas = document.querySelector('canvas')!;
const select = document.querySelector<HTMLSelectElement>('#mode')!;
const idle = document.querySelector<HTMLInputElement>('#idle')!;
const dispersionInput = document.querySelector<HTMLInputElement>('#dispersion')!;
const influence = document.querySelector<HTMLInputElement>('#influence')!;
const speed = document.querySelector<HTMLInputElement>('#speed')!;
const reset = document.querySelector<HTMLButtonElement>('#reset')!;
const poster = document.querySelector<HTMLImageElement>('#poster')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const requestedMode = params.get('mode');

select.value = requestedMode === 'a' || requestedMode === 'b' ? requestedMode : 'c';
idle.checked = params.get('idle') !== '0' && (!capture || params.get('idle') === '1');
idle.disabled = reduced.matches;
if (capture && !params.has('controls')) document.body.dataset.capture = 'true';

function unavailable(message: string): void {
  poster.src = import.meta.env.BASE_URL + 'poster.png';
  poster.hidden = false;
  status.textContent = message;
  status.hidden = false;
  document.body.dataset.state = 'unavailable';
}


const session = mountAccretion({
  canvas, composition, initialTime: fixedTime, diagnostics: capture,
  preserveBuffer: capture && !params.has('live'),
  read: () => ({
    mode: select.value as Mode,
    animate: idle.checked && !reduced.matches,
    static: reduced.matches,
    dispersion: dispersionInput.valueAsNumber,
    speed: speed.valueAsNumber,
    influence: influence.valueAsNumber,
    easeDispersion: 'laboratory',
  }),
  onFrame: (audit) => { window.accretionAudit = audit; },
  onReady: () => {
    poster.hidden = true;
    status.hidden = true;
    document.body.dataset.state = 'ready';
  },
  onUnavailable: unavailable,
});

select.addEventListener('change',session.redraw);
idle.addEventListener('change',() => { session.release(); session.redraw(); });
dispersionInput.addEventListener('input',() => { if (!idle.checked || reduced.matches) session.redraw(); });
reset.addEventListener('click',() => {
  dispersionInput.value = '0';
  speed.value = '1';
  influence.value = '1';
  session.reset();
});
reduced.addEventListener('change',() => {
  idle.disabled = reduced.matches;
  if (reduced.matches) session.reset();
  else session.redraw();
});
if (capture) window.accretionMeasure = session.measure;
