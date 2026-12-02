import coreVertexSource from './shaders/core.vert.glsl?raw';
import coreFragmentSource from './shaders/core.frag.glsl?raw';
import particleVertexSource from './shaders/particles.vert.glsl?raw';
import particleFragmentSource from './shaders/particles.frag.glsl?raw';
import materialCommonSource from './shaders/materialCommon.glsl?raw';
import envDebugFragmentSource from './shaders/envdebug.frag.glsl?raw';
import { buildProgram, type CompiledProgram } from './glUtils';
import { bakeStudioEnvironment, type BakedEnvironment } from './environment';
import {
  PRESET_ENERGY,
  stateAt,
  stateForDispersion,
  statePreset,
  type ChapterNumber,
  type ChapterState,
  type MaterialPreset,
} from '../experience/chapters';
import { easeOutCubic, clamp } from '../experience/math';
import { FrameGovernor, qualityTierFor } from '../experience/quality';
import {
  MaterialEvolver,
  particleBudget,
  textMaskRects,
  type ScreenRect,
} from '../experience/material';
import type { EnvFormat } from '../experience/query';
import type { ScrollProgress } from '../experience/useScrollProgress';
import { materialCamera, pointerContact, type MaterialCamera } from '../experience/materialCamera';
import type { PointerInfluence, PointerState } from '../experience/usePointerInfluence';

const MAX_DPR = 1.75;
const VOID_RGB = [8 / 255, 9 / 255, 9 / 255] as const;
/** A deterministic angle: the principal axis is diagonal but not edge-on. */
const CANONICAL_TIME = 30.0;

/**
 * Phone framing: pull the material down ~8 % so the brightest highlight stays
 * inside the frame instead of being cropped by the top edge.
 */
function materialScale(cssWidth: number): number {
  return cssWidth <= 767 ? 0.92 : 1;
}

interface FrameGeometry {
  camera: MaterialCamera;
  coreScale: number;
}

const MATERIAL_UNIFORMS = [
  'uResolution',
  'uTime',
  'uDispersion',
  'uEnergy',
  'uDeform',
  'uPinDir',
  'uCamZ',
  'uTanHalfFov',
  'uNear',
  'uFar',
  'uCoreScale',
  'uGrainOpen',
  'uExposure',
  'uResidual',
  'uShiftX',
  'uShiftY',
  'uCalibrate',
  'uEnvTex',
  'uEnvScale',
  'uEnvGamma',
] as const;

const PARTICLE_UNIFORMS = [
  ...MATERIAL_UNIFORMS,
  'uAspect',
  'uPointSizeMax',
  'uTextRects[0]',
  'uTextRectCount',
] as const;

const ENV_DEBUG_UNIFORMS = [
  'uResolution',
  'uEnvTex',
  'uEnvScale',
  'uEnvGamma',
] as const;

interface CalibrationStats {
  pass: boolean;
  gates: {
    brightRegions: boolean;
    brightCoverage: boolean;
    meanLum: boolean;
    darkSide: boolean;
    horizon: boolean;
    /** The largest bright component is a rectangle with a 38° × 22° aspect. */
    keyRectangle: boolean;
  };
  maskPixels: number;
  bbox: {
    left: number;
    right: number;
    bottom: number;
    top: number;
    width: number;
    height: number;
  };
  brightRegions: number;
  brightRegionsRaw: number;
  brightCoverage: number;
  meanLum: number;
  low20Mean: number;
  /** Largest bright component: the key softbox, measured against its fitted rect. */
  key: {
    area: number;
    fill: number;
    aspect: number;
    width: number;
    height: number;
    angleDeg: number;
  };
  horizon: {
    row: number;
    rowFraction: number;
    rowMean: number;
    span: number;
    prominence: number;
  };
}

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  scroll: ScrollProgress;
  pointer: PointerInfluence;
  reducedMotion: boolean;
  /** Render exactly one frame (deterministic capture), then stop. */
  frozen: boolean;
  /** ?cal=1 — smooth sphere, production environment and BRDF, no grains. */
  calibrate: boolean;
  /** Read the presented framebuffer once exposure is complete. */
  stats: boolean;
  /** Publish a snapshot of the frame inputs after draw submission. */
  audit: boolean;
  /** ?artwork=1 — diagnostic mode hiding editorial UI and text masks. */
  artworkOnly?: boolean;
  /** ?envdebug=1 — show the baked equirect bake instead of the material. */
  envDebug: boolean;
  /** ?envformat=rgba8 — force RGBA8 environment upload for parity checks. */
  envFormat?: EnvFormat;
  /** Skip the opening ramp (?chapter= / ?frozen= / reduced motion). */
  skipOpening: boolean;
  /** ?state=eq|pert|cont|ret — canonical material study. */
  preset: MaterialPreset | null;
  /** ?d=0..1 — manual dispersion study. */
  manualDispersion: number | null;
  /** ?e=0..1 — manual influence for the study. */
  manualEnergy: number | null;
  onChapterChange?: (chapter: ChapterNumber) => void;
}

interface FrameTiming {
  fps: number;
  frameMsMedian: number;
  frameMsP95: number;
}

/**
 * Mean of the lowest `fraction` of a 256-bin luminance histogram. Zero is a
 * real bin, so the bin centre is used rather than the lower edge: a crushed
 * frame reports something above zero, but not a fake floor.
 */
function lowFractionMean(
  bins: Uint32Array,
  count: number,
  fraction: number,
): number {
  if (count <= 0) return 0;
  const takeCount = Math.max(1, Math.round(count * fraction));
  let remaining = takeCount;
  let weighted = 0;
  for (let bin = 0; bin < 256 && remaining > 0; bin += 1) {
    const take = Math.min(bins[bin] ?? 0, remaining);
    weighted += take * ((bin + 0.5) / 255);
    remaining -= take;
  }
  return weighted / takeCount;
}

interface HullPoint {
  x: number;
  y: number;
}

interface MinRect {
  area: number;
  width: number;
  height: number;
  /** Edge angle in radians. */
  angle: number;
}

/** Andrew's monotone chain over flat [x, y, x, y, …] pixel centres. */
function convexHull(points: readonly number[]): HullPoint[] {
  const count = Math.floor(points.length / 2);
  if (count < 3) return [];

  const order = new Array<number>(count);
  for (let i = 0; i < count; i += 1) order[i] = i;
  order.sort((a, b) => {
    const ax = points[a * 2] ?? 0;
    const ay = points[a * 2 + 1] ?? 0;
    const bx = points[b * 2] ?? 0;
    const by = points[b * 2 + 1] ?? 0;
    return ax === bx ? ay - by : ax - bx;
  });

  const cross = (o: HullPoint, a: HullPoint, b: HullPoint): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: HullPoint[] = [];
  for (const index of order) {
    const point = {
      x: points[index * 2] ?? 0,
      y: points[index * 2 + 1] ?? 0,
    };
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2]!, lower[lower.length - 1]!, point) <= 0
    ) {
      lower.pop();
    }
    lower.push(point);
  }

  const upper: HullPoint[] = [];
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const index = order[i] ?? 0;
    const point = {
      x: points[index * 2] ?? 0,
      y: points[index * 2 + 1] ?? 0,
    };
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2]!, upper[upper.length - 1]!, point) <= 0
    ) {
      upper.pop();
    }
    upper.push(point);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Minimum-area enclosing rectangle by rotating calipers. The fill ratio against
 * this rectangle is rotation-invariant, which is what separates a reflected
 * softbox (≈1.0) from a reflected disc or a soft lobe (≈0.785).
 */
function minimumAreaRect(hull: readonly HullPoint[]): MinRect {
  if (hull.length < 3) {
    return { area: 0, width: 0, height: 0, angle: 0 };
  }

  let best: MinRect = { area: Infinity, width: 0, height: 0, angle: 0 };
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const length = Math.hypot(ex, ey);
    if (length < 1e-6) continue;
    const ux = ex / length;
    const uy = ey / length;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const point of hull) {
      const u = point.x * ux + point.y * uy;
      const v = -point.x * uy + point.y * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const width = maxU - minU;
    const height = maxV - minV;
    const area = width * height;
    if (area < best.area) {
      best = { area, width, height, angle: Math.atan2(uy, ux) };
    }
  }

  return best;
}

interface GpuTimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/**
 * Two-pass renderer: a raymarched core (with depth) and a procedural particle
 * field. Chapter-aware uniforms, a bounded raymarch, a rolling-median quality
 * governor, and a teardown that frees GPU objects for repeated mounts.
 */
export class MaterialRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly options: RendererOptions;
  private readonly governor = new FrameGovernor();
  private readonly evolver = new MaterialEvolver();
  private readonly core: CompiledProgram;
  private readonly particles: CompiledProgram;
  private readonly env: BakedEnvironment;
  private debugProgram: CompiledProgram | null = null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly resizeObserver: ResizeObserver;
  private readonly textRectData = new Float32Array(8 * 4);
  private textRectCount = 0;

  private width = 1;
  private height = 1;
  private cssWidth = 1920;
  private cssHeight = 1080;
  private dpr = 1;
  private aspect = 1;
  private particleCount = 20_000;
  private pointSizeMax = 64;

  private frameHandle = 0;
  private startedAt = 0;
  private lastNow = 0;
  private time = 0;
  private frameIndex = 0;
  private started = false;
  private ready = false;
  private destroyed = false;

  private exposure = 1;
  private openingScale = 1;
  private chapter: ChapterNumber = 1;
  private lastChapter: ChapterNumber | null = null;
  private materialDispersion = 0;
  private materialResidual = 0;
  private materialEnergy = 0;
  private materialDeform = 0;
  private lastProgress = 0;
  private readonly shaderInitMs: number;

  private readonly frameTimes: number[] = [];
  private lastInfoAt = 0;
  private statsCaptured = false;
  private auditDrawIndex = 0;
  private readonly timerExt: GpuTimerExt | null = null;
  private readonly timerQueries: WebGLQuery[] = [];
  private readonly timerInFlight: boolean[] = [];
  private timerCursor = 0;
  private lastGpuMs: number | null = null;

  constructor(options: RendererOptions) {
    this.options = options;

    const gl = options.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      premultipliedAlpha: true,
    });

    if (!gl) throw new Error('WebGL2 is not available.');
    this.gl = gl;

    const withCommon = (source: string): string =>
      source.replace('//__MATERIAL_COMMON__', materialCommonSource);

    try {
      const shaderStart = performance.now();
      this.core = buildProgram(
        gl,
        coreVertexSource,
        withCommon(coreFragmentSource),
        'material core',
        MATERIAL_UNIFORMS,
      );
      this.particles = buildProgram(
        gl,
        withCommon(particleVertexSource),
        particleFragmentSource,
        'particle field',
        PARTICLE_UNIFORMS,
      );
      this.shaderInitMs = performance.now() - shaderStart;
      this.env = bakeStudioEnvironment(gl, {
        forceRgba8: options.envFormat === 'rgba8',
      });
      if (options.envDebug) {
        this.debugProgram = buildProgram(
          gl,
          coreVertexSource,
          envDebugFragmentSource,
          'environment debug',
          ENV_DEBUG_UNIFORMS,
        );
      }
    } catch (error) {
      window.__MATTER_ERROR__ =
        error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.error('[MATTER] renderer startup failed', error);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      throw error;
    }

    // The environment is the only room there is: bind it once to unit 0 and
    // give both stages the decode constants for the format that was baked.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.env.texture);
    gl.useProgram(this.core.program);
    gl.uniform1i(this.core.uniforms.uEnvTex ?? null, 0);
    gl.uniform1f(this.core.uniforms.uEnvScale ?? null, this.env.scale);
    gl.uniform1f(this.core.uniforms.uEnvGamma ?? null, this.env.gamma);
    gl.useProgram(this.particles.program);
    gl.uniform1i(this.particles.uniforms.uEnvTex ?? null, 0);
    gl.uniform1f(this.particles.uniforms.uEnvScale ?? null, this.env.scale);
    gl.uniform1f(this.particles.uniforms.uEnvGamma ?? null, this.env.gamma);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Could not create a vertex array object.');
    this.vao = vao;
    gl.bindVertexArray(vao);

    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
    this.pointSizeMax = range && range.length > 1 ? (range[1] ?? 64) : 64;

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(options.canvas);
    window.addEventListener('resize', this.handleResize);

    if (options.audit) {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimerExt | null;
      if (ext) {
        this.timerExt = ext;
        for (let i = 0; i < 4; i += 1) {
          const query = gl.createQuery();
          if (query) {
            this.timerQueries.push(query);
            this.timerInFlight.push(false);
          }
        }
      }
    }

    this.applySize();
  }

  start(): void {
    if (this.started || this.destroyed) return;
    this.started = true;
    this.startedAt = 0;
    this.applySize();

    // The environment debug view is a development still: one draw of the bake,
    // no material, no particles, no loop. It must never be reachable from the
    // experience UI (the URL parameter is the only entry point).
    if (this.options.envDebug) {
      this.renderEnvironmentDebug();
      this.gl.finish();
      this.publishInfo(performance.now());
      this.markReady();
      return;
    }

    if (this.options.frozen || this.options.reducedMotion) {
      this.renderStill();
      return;
    }

    const initial = stateAt(this.options.scroll.target);
    this.evolver.reset(initial.dispersion, initial.residual);
    this.materialDispersion = initial.dispersion;
    this.materialResidual = initial.residual;
    this.frameHandle = requestAnimationFrame(this.tick);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.frameHandle !== 0) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = 0;
    }

    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);

    const gl = this.gl;
    gl.deleteProgram(this.core.program);
    gl.deleteProgram(this.particles.program);
    if (this.debugProgram) {
      gl.deleteProgram(this.debugProgram.program);
      this.debugProgram = null;
    }
    gl.deleteTexture(this.env.texture);
    gl.deleteVertexArray(this.vao);
    for (const query of this.timerQueries) gl.deleteQuery(query);
    this.timerQueries.length = 0;
    this.timerInFlight.length = 0;
    gl.bindVertexArray(null);
    if (this.options.audit) delete window.__MATTER_FRAME__;
    // The context stays attached to the canvas: a remount reuses it instead of
    // exhausting the browser's context budget (and StrictMode remounts reuse
    // the same element). A permanently lost context would blank the remount.
  }

  private readonly handleResize = (): void => {
    if (this.destroyed) return;
    const changed = this.applySize();
    if (!changed) return;
    if (this.options.envDebug) {
      this.renderEnvironmentDebug();
      return;
    }
    if (this.options.frozen || this.options.reducedMotion) {
      this.renderStill();
    }
  };

  private readonly tick = (now: number): void => {
    this.frameHandle = 0;
    if (this.destroyed) return;

    if (this.startedAt === 0) {
      this.startedAt = now;
      this.lastNow = now;
    }

    const delta = Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.frameIndex += 1;

    const dt = Math.min(delta / 1000, 0.1);
    this.time += dt;

    const elapsed = (now - this.startedAt) / 1000;
    this.exposure = this.options.skipOpening
      ? 1
      : easeOutCubic(clamp(elapsed / 1.6, 0, 1));
    this.openingScale = this.options.skipOpening
      ? 1
      : 0.86 + 0.14 * easeOutCubic(clamp(elapsed / 2.2, 0, 1));

    const progress = this.options.scroll.sample(dt);
    const state = stateAt(progress);
    const view = this.frameGeometry(state);
    this.chapter = state.chapter;
    const pointer = this.options.pointer.sample(dt, view.camera, view.coreScale);
    this.pointerSample = pointer;

    // The evolver is the hysteresis: the material rises faster than it falls,
    // so Return settles late instead of rewinding the hero frame.
    this.evolver.step(state.dispersion, state.residual, dt);
    this.materialDispersion = this.evolver.dispersion;
    this.materialResidual = this.evolver.residual;
    this.materialEnergy = pointer.energy;
    this.materialDeform = pointer.deform;

    this.renderFrame(this.time, state, view);

    if (this.frameIndex === 1) {
      this.gl.finish();
      this.markReady();
      this.publishInfo(now);
    }

    if (delta > 0 && this.frameIndex > 2) {
      this.recordFrame(delta);
      const tickResult = this.governor.push(delta);
      if (tickResult.scaleChanged) {
        // A new back buffer is cleared; redraw immediately.
        this.applySize();
        const resized = this.frameGeometry(state);
        this.pointerSample = this.options.pointer.sample(0, resized.camera, resized.coreScale);
        this.renderFrame(this.time, state, resized);
      }
    }

    if (now - this.lastInfoAt >= 1000) this.publishInfo(now);

    this.frameHandle = requestAnimationFrame(this.tick);
  };

  /**
   * Development only: draw the baked equirect texture itself, letterboxed to
   * 2:1, through the material's tone curve. It is a direct check of the bake
   * (softbox corners, fabric gap, strip edges, horizon line) and never appears
   * in the experience.
   */
  private renderEnvironmentDebug(): void {
    if (!this.debugProgram) return;
    const gl = this.gl;
    const program = this.debugProgram;

    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(program.program);
    gl.uniform2f(program.uniforms.uResolution ?? null, this.width, this.height);
    gl.uniform1i(program.uniforms.uEnvTex ?? null, 0);
    gl.uniform1f(program.uniforms.uEnvScale ?? null, this.env.scale);
    gl.uniform1f(program.uniforms.uEnvGamma ?? null, this.env.gamma);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
  }

  private renderStill(): void {
    const progress = this.options.scroll.target;
    const derived = stateAt(progress);

    // Canonical study frames use the same state machine as scroll: `?state=`
    // picks a preset progress, `?d=` inverts the ascending dispersion curve.
    let state: ChapterState;
    let energy = 0;

    if (this.options.calibrate) {
      // The calibration sphere is the equilibrium state without any of the
      // equilibrium's material layers: no displacement, grain band, particles,
      // amber or camera drift. Only the environment and the BRDF remain.
      state = stateAt(0);
    } else if (this.options.preset !== null) {
      state = statePreset(this.options.preset);
      energy = PRESET_ENERGY[this.options.preset];
    } else if (this.options.manualDispersion !== null) {
      state = stateForDispersion(this.options.manualDispersion);
      energy = this.options.manualEnergy ?? 0;
    } else if (this.options.reducedMotion) {
      // Reduced motion shows one calm frame: dense core, exposure 1, camera at
      // its authored rest position, whatever the scroll position.
      state = { ...stateAt(0), progress, chapter: derived.chapter };
    } else {
      state = derived;
    }

    this.exposure = 1;
    this.openingScale = 1;
    this.time = CANONICAL_TIME;
    const view = this.frameGeometry(state);
    // Authored test contact is relative to the optical center in both layouts.
    const x = view.camera.shiftX - (energy > 0.001 ? 0.34 : 0);
    const y = view.camera.shiftY + (energy > 0.001 ? 0.20 : 0);
    this.pointerSample = { x, y, direction: pointerContact(x, y, view.camera, view.coreScale).direction };
    this.materialDispersion = state.dispersion;
    this.materialResidual = state.residual;
    this.materialEnergy = energy;
    this.materialDeform = energy;
    this.chapter = state.chapter;

    const before = performance.now();
    this.renderFrame(this.time, state, view);
    this.gl.finish();
    this.governor.noteSingleFrame(performance.now() - before);

    this.publishInfo(performance.now());
    this.markReady();
  }

  private pointerSample: Pick<PointerState, 'x' | 'y' | 'direction'> = { x: 0, y: 0, direction: [0, 0, 1] };

  private frameGeometry(state: ChapterState): FrameGeometry {
    return {
      camera: materialCamera(state.cameraZ, this.cssWidth, this.aspect),
      coreScale: state.coreScale * this.openingScale * materialScale(this.cssWidth),
    };
  }

  private renderFrame(time: number, state: ChapterState, view: FrameGeometry): void {
    if (this.destroyed || this.options.envDebug) return;
    this.lastProgress = state.progress;
    const gl = this.gl;
    this.collectTextRects();
    const timerQuery = this.beginGpuTimer();

    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(this.vao);

    gl.useProgram(this.core.program);
    this.setMaterialUniforms(this.core.uniforms, time, state, view);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!this.options.calibrate) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(this.particles.program);
      this.setMaterialUniforms(this.particles.uniforms, time, state, view);
      this.setParticleUniforms(view.camera.aspect);
      gl.drawArrays(gl.POINTS, 0, this.particleCount);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.depthFunc(gl.LESS);
    }
    gl.bindVertexArray(null);
    this.endGpuTimer(timerQuery);

    if (this.options.audit) this.publishFrameAudit(time, state, view);
    this.maybeCaptureStats();

    if (this.lastChapter !== this.chapter) {
      this.lastChapter = this.chapter;
      this.options.onChapterChange?.(this.chapter);
    }
  }

  private publishFrameAudit(time: number, state: ChapterState, view: FrameGeometry): void {
    const { x, y } = this.pointerSample;
    const { calibrate, frozen, reducedMotion } = this.options;
    let mode: NonNullable<Window['__MATTER_FRAME__']>['mode'] = 'live';
    if (calibrate) mode = 'calibration';
    else if (reducedMotion && !frozen) mode = 'reduced-motion';
    else if (frozen) mode = 'frozen';

    window.__MATTER_FRAME__ = {
      submittedAtMs: performance.now(),
      drawIndex: ++this.auditDrawIndex,
      mode,
      time,
      progress: state.progress,
      chapter: state.chapter,
      dispersion: this.materialDispersion,
      energy: this.materialEnergy,
      deform: this.materialDeform,
      exposure: this.exposure,
      residual: this.materialResidual,
      grainOpen: state.grainOpen,
      coreScale: view.coreScale,
      camera: view.camera,
      viewport: { width: this.cssWidth, height: this.cssHeight, devicePixelRatio: window.devicePixelRatio },
      buffer: { width: this.width, height: this.height, dpr: this.dpr },
      quality: {
        scale: this.governor.renderScale,
        tier: qualityTierFor(this.governor.renderScale),
        particles: calibrate ? 0 : this.particleCount,
      },
      texture: {
        width: this.env.width,
        height: this.env.height,
        format: this.env.format,
        bakeMs: this.env.bakeMs,
      },
      pointer: { ndcX: x, ndcY: y, direction: this.pointerSample.direction },
      gpuTimerSupported: this.timerExt !== null && this.timerQueries.length > 0,
      gpuMs: this.lastGpuMs,
    };
  }

  private beginGpuTimer(): number {
    if (!this.timerExt || this.timerQueries.length === 0) return -1;
    const gl = this.gl;
    const ext = this.timerExt;
    const disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    for (let i = 0; i < this.timerQueries.length; i += 1) {
      if (!this.timerInFlight[i]) continue;
      const query = this.timerQueries[i]!;
      if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        const ns = Number(gl.getQueryParameter(query, gl.QUERY_RESULT));
        this.timerInFlight[i] = false;
        if (!disjoint && Number.isFinite(ns) && ns > 0) {
          this.lastGpuMs = ns / 1e6;
        }
      }
    }
    const slot = this.timerCursor;
    if (this.timerInFlight[slot]) return -1;
    this.timerCursor = (slot + 1) % this.timerQueries.length;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this.timerQueries[slot]!);
    return slot;
  }

  private endGpuTimer(slot: number): void {
    if (slot < 0 || !this.timerExt) return;
    this.gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
    this.timerInFlight[slot] = true;
  }

  /**
   * The copy sits above the canvas, but dust behind it still raises the local
   * background. Collect the editorial column boxes in screen space and let the
   * particle shader fade to 35 % inside them.
   */
  private collectTextRects(): void {
    if (typeof document === 'undefined' || this.options.artworkOnly) {
      this.textRectCount = 0;
      return;
    }
    const nodes = document.querySelectorAll<HTMLElement>('[data-material-mask]');
    const rects: ScreenRect[] = [];
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      rects.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
    const mask = textMaskRects(rects, this.cssWidth, this.cssHeight, 8);
    this.textRectData.set(mask.data);
    this.textRectCount = mask.count;
  }

  private setMaterialUniforms(
    u: CompiledProgram['uniforms'], time: number, state: ChapterState, view: FrameGeometry,
  ): void {
    const gl = this.gl;
    const { camera, coreScale } = view;
    const pin = this.pointerSample.direction;

    gl.uniform2f(u.uResolution ?? null, this.width, this.height);
    gl.uniform1f(u.uTime ?? null, time);
    gl.uniform1f(u.uDispersion ?? null, this.materialDispersion);
    gl.uniform1f(u.uEnergy ?? null, this.materialEnergy);
    gl.uniform1f(u.uDeform ?? null, this.materialDeform);
    gl.uniform3f(u.uPinDir ?? null, pin[0], pin[1], pin[2]);
    gl.uniform1f(u.uCamZ ?? null, camera.z);
    gl.uniform1f(u.uTanHalfFov ?? null, camera.tanHalfFov);
    gl.uniform1f(u.uNear ?? null, camera.near);
    gl.uniform1f(u.uFar ?? null, camera.far);
    gl.uniform1f(u.uCoreScale ?? null, coreScale);
    gl.uniform1f(u.uGrainOpen ?? null, state.grainOpen);
    gl.uniform1f(u.uExposure ?? null, this.exposure);
    gl.uniform1f(u.uResidual ?? null, this.materialResidual);
    gl.uniform1f(u.uShiftX ?? null, camera.shiftX);
    gl.uniform1f(u.uShiftY ?? null, camera.shiftY);
    gl.uniform1f(u.uCalibrate ?? null, this.options.calibrate ? 1 : 0);
  }

  private setParticleUniforms(aspect: number): void {
    const gl = this.gl;
    const u = this.particles.uniforms;
    gl.uniform1f(u.uAspect ?? null, aspect);
    gl.uniform1f(u.uPointSizeMax ?? null, this.pointSizeMax);
    gl.uniform4fv(u['uTextRects[0]'] ?? null, this.textRectData);
    gl.uniform1i(u.uTextRectCount ?? null, this.textRectCount);
  }

  private applySize(): boolean {
    const canvas = this.options.canvas;
    const cssWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
    const cssHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
    if (cssWidth !== this.cssWidth || cssHeight !== this.cssHeight) {
      this.options.pointer.setViewport(canvas.getBoundingClientRect());
    }
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    const width = Math.max(1, Math.round(cssWidth * this.dpr * this.governor.renderScale));
    const height = Math.max(1, Math.round(cssHeight * this.dpr * this.governor.renderScale));
    const changed = width !== this.width || height !== this.height;

    if (changed) {
      canvas.width = width;
      canvas.height = height;
    }

    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.width = width;
    this.height = height;
    this.aspect = width / height;
    this.particleCount = particleBudget(width, height);

    return changed;
  }

  private recordFrame(delta: number): void {
    this.frameTimes.push(delta);
    if (this.frameTimes.length > 180) this.frameTimes.shift();
  }

  private readonly captureStats = (): void => {
    const gl = this.gl;
    const width = this.width;
    const height = this.height;
    if (width < 8 || height < 8) return;

    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    const inset = Math.max(1, Math.floor(Math.min(width, height) * 0.02));
    const histogram = new Uint32Array(256);
    let total = 0;
    let sum = 0;
    let above = 0;

    // The gates are stated on the object, not on the frame: the void is most of
    // the picture and would flatter any average. Coverage is the canvas alpha,
    // so this counts the core plus whatever grains sit on top of it.
    const objectHistogram = new Uint32Array(256);
    let objectTotal = 0;
    let objectSum = 0;
    let objectAbove = 0;
    let objectDark = 0;

    // The canvas is premultiplied and transparent over the void ground, so the
    // presented pixel is src + void × (1 − alpha).
    const bgIndex = (inset * width + inset) * 4;
    const bg: [number, number, number] = [0, 0, 0];
    for (let channel = 0; channel < 3; channel += 1) {
      const alpha = (pixels[bgIndex + 3] ?? 255) / 255;
      const value =
        (pixels[bgIndex + channel] ?? 0) / 255 + (VOID_RGB[channel] ?? 0) * (1 - alpha);
      bg[channel] = Math.round(Math.min(1, value) * 255);
    }

    for (let y = inset; y < height - inset; y += 1) {
      for (let x = inset; x < width - inset; x += 1) {
        const index = (y * width + x) * 4;
        const alpha = (pixels[index + 3] ?? 255) / 255;
        const r = (pixels[index] ?? 0) / 255 + VOID_RGB[0] * (1 - alpha);
        const g = (pixels[index + 1] ?? 0) / 255 + VOID_RGB[1] * (1 - alpha);
        const b = (pixels[index + 2] ?? 0) / 255 + VOID_RGB[2] * (1 - alpha);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const bin = Math.min(255, Math.max(0, Math.round(lum * 255)));
        histogram[bin] = (histogram[bin] ?? 0) + 1;
        total += 1;
        sum += lum;
        if (lum > 0.94) above += 1;

        if (alpha >= 0.5) {
          objectHistogram[bin] = (objectHistogram[bin] ?? 0) + 1;
          objectTotal += 1;
          objectSum += lum;
          if (lum > 0.94) objectAbove += 1;
          if (lum < 0.05) objectDark += 1;
        }
      }
    }

    if (total === 0) return;

    const percentile = (bins: Uint32Array, count: number, fraction: number): number => {
      const threshold = fraction * count;
      let cumulative = 0;
      for (let bin = 0; bin < 256; bin += 1) {
        cumulative += bins[bin] ?? 0;
        if (cumulative >= threshold) return bin / 255;
      }
      return 1;
    };

    const round = (value: number): number => Math.round(value * 10000) / 10000;

    window.__MATTER_STATS__ = {
      bg,
      p50: round(percentile(histogram, total, 0.5)),
      p90: round(percentile(histogram, total, 0.9)),
      p99: round(percentile(histogram, total, 0.99)),
      fracAbove094: round(above / total),
      meanLum: round(sum / total),
      low20: round(lowFractionMean(histogram, total, 0.2)),
      objectPixels: objectTotal,
      objectMeanLum: round(objectTotal > 0 ? objectSum / objectTotal : 0),
      fracBelow005: round(objectTotal > 0 ? objectDark / objectTotal : 0),
      object: {
        pixels: objectTotal,
        meanLum: round(objectTotal > 0 ? objectSum / objectTotal : 0),
        p50: round(percentile(objectHistogram, objectTotal, 0.5)),
        p90: round(percentile(objectHistogram, objectTotal, 0.9)),
        p99: round(percentile(objectHistogram, objectTotal, 0.99)),
        fracAbove094: round(objectTotal > 0 ? objectAbove / objectTotal : 0),
        fracBelow005: round(objectTotal > 0 ? objectDark / objectTotal : 0),
        low20: round(lowFractionMean(objectHistogram, objectTotal, 0.2)),
      },
      material: {
        dispersion: round(this.materialDispersion),
        energy: round(this.materialEnergy),
        residual: round(this.materialResidual),
        chapter: this.chapter,
        progress: round(this.lastProgress),
      },
    };

    if (this.options.calibrate) {
      const cal = this.computeCalibration(pixels, width, height);
      if (cal) window.__MATTER_STATS__.cal = cal;
    }
  };

  /**
   * Calibration metrics over the sphere's projected mask (canvas alpha ≥ 0.5).
   * Bright regions are 8-connected components of pixels above 0.85; a component
   * needs at least 12 px to count, so dither cannot manufacture one. The horizon
   * is the brightest row in the lower 60 % of the mask, with its span and
   * prominence over neighbouring rows.
   */
  private computeCalibration(
    pixels: Uint8Array,
    width: number,
    height: number,
  ): CalibrationStats | null {
    const size = width * height;
    const mask = new Uint8Array(size);
    const luminance = new Float32Array(size);
    const histogram = new Uint32Array(256);
    let maskPixels = 0;
    let sum = 0;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const alpha = (pixels[index * 4 + 3] ?? 0) / 255;
        if (alpha < 0.5) continue;

        const r = (pixels[index * 4] ?? 0) / 255 + VOID_RGB[0] * (1 - alpha);
        const g = (pixels[index * 4 + 1] ?? 0) / 255 + VOID_RGB[1] * (1 - alpha);
        const b = (pixels[index * 4 + 2] ?? 0) / 255 + VOID_RGB[2] * (1 - alpha);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

        mask[index] = 1;
        luminance[index] = lum;
        maskPixels += 1;
        sum += lum;
        const bin = Math.min(255, Math.max(0, Math.round(lum * 255)));
        histogram[bin] = (histogram[bin] ?? 0) + 1;

        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (maskPixels === 0) return null;

    // --- bright regions: two-pass 8-connected labelling -------------------
    const labels = new Int32Array(size);
    const parent = new Int32Array(size);
    let nextLabel = 1;
    let brightPixels = 0;

    const findRoot = (start: number): number => {
      let root = start;
      while (root > 0 && (parent[root] ?? root) !== root) root = parent[root] ?? root;
      let node = start;
      while (node > 0 && (parent[node] ?? node) !== node) {
        const next = parent[node] ?? node;
        parent[node] = root;
        node = next;
      }
      return root;
    };

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (mask[index] === 0 || (luminance[index] ?? 0) <= 0.85) continue;
        brightPixels += 1;

        let label = 0;
        const neighbours: readonly (readonly [number, number])[] = [
          [x - 1, y],
          [x - 1, y - 1],
          [x, y - 1],
          [x + 1, y - 1],
        ];
        for (const [nx, ny] of neighbours) {
          if (nx < 0 || nx >= width || ny < 0) continue;
          const neighbour = labels[ny * width + nx] ?? 0;
          if (neighbour === 0) continue;
          const root = findRoot(neighbour);
          if (label === 0) {
            label = root;
          } else {
            const current = findRoot(label);
            if (current !== root) parent[root] = current;
          }
        }

        if (label === 0) {
          label = nextLabel;
          parent[nextLabel] = nextLabel;
          nextLabel += 1;
        }
        labels[index] = label;
      }
    }

    const counts = new Uint32Array(nextLabel);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (mask[index] === 0 || (luminance[index] ?? 0) <= 0.85) continue;
        const root = findRoot(labels[index] ?? 0);
        counts[root] = (counts[root] ?? 0) + 1;
      }
    }

    let brightRegions = 0;
    let brightRegionsRaw = 0;
    let keyArea = 0;
    let keyLabel = 0;
    for (let label = 1; label < nextLabel; label += 1) {
      const count = counts[label] ?? 0;
      if (count === 0) continue;
      brightRegionsRaw += 1;
      if (count >= 12) brightRegions += 1;
      if (count > keyArea) {
        keyArea = count;
        keyLabel = label;
      }
    }

    // --- key softbox shape -------------------------------------------------
    // The largest bright component is the key. Its area against a minimum-area
    // fitted rectangle is rotation-invariant: a reflected softbox fills it
    // (≈0.95), a reflected disc fills π/4 (≈0.785), and a broad analytic lobe
    // lands near the disc. The aspect band is the authored 38° × 22°.
    let keyFill = 0;
    let keyAspect = 0;
    let keyWidth = 0;
    let keyHeight = 0;
    let keyAngle = 0;
    if (keyLabel > 0 && keyArea >= 12) {
      const points: number[] = [];
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const index = y * width + x;
          if (mask[index] === 0 || (luminance[index] ?? 0) <= 0.85) continue;
          if (findRoot(labels[index] ?? 0) !== keyLabel) continue;
          points.push(x + 0.5, y + 0.5);
        }
      }
      const rect = minimumAreaRect(convexHull(points));
      if (rect.area > 0) {
        keyFill = keyArea / rect.area;
        keyWidth = rect.width;
        keyHeight = rect.height;
        keyAspect =
          Math.max(rect.width, rect.height) /
          Math.max(1e-4, Math.min(rect.width, rect.height));
        keyAngle = (rect.angle * 180) / Math.PI;
      }
    }

    // --- low-side mean -----------------------------------------------------
    const low20Mean = lowFractionMean(histogram, maskPixels, 0.2);

    // --- horizon band ------------------------------------------------------
    const bboxHeight = maxY - minY + 1;
    const searchTop = Math.min(maxY, minY + Math.round(bboxHeight * 0.6));
    const rowMeans: number[] = [];
    let peakRow = minY;
    let peakMean = -1;

    for (let y = minY; y <= searchTop; y += 1) {
      let rowSum = 0;
      let rowCount = 0;
      for (let x = minX; x <= maxX; x += 1) {
        const index = y * width + x;
        if (mask[index] === 0) continue;
        rowSum += luminance[index] ?? 0;
        rowCount += 1;
      }
      if (rowCount < 4) continue;
      const rowMean = rowSum / rowCount;
      rowMeans.push(rowMean);
      if (rowMean > peakMean) {
        peakMean = rowMean;
        peakRow = y;
      }
    }

    let spanLit = 0;
    let spanTotal = 0;
    const spanThreshold = peakMean * 0.6;
    for (let x = minX; x <= maxX; x += 1) {
      const index = peakRow * width + x;
      if (mask[index] === 0) continue;
      spanTotal += 1;
      if ((luminance[index] ?? 0) >= spanThreshold) spanLit += 1;
    }

    const sortedRows = [...rowMeans].sort((a, b) => a - b);
    const medianRow = sortedRows[Math.floor(sortedRows.length / 2)] ?? 0;
    const span = spanTotal > 0 ? spanLit / spanTotal : 0;
    const prominence = peakMean / Math.max(medianRow, 1e-4);
    const rowFraction =
      bboxHeight > 1 ? (peakRow - minY) / (bboxHeight - 1) : 0;

    const round = (value: number): number => Math.round(value * 10000) / 10000;
    const brightCoverage = brightPixels / maskPixels;
    const meanLum = sum / maskPixels;

    // A reflected rectangle on a sphere is a curvilinear quad, so its area does
    // not fill the fitted rectangle completely. A disc fills π/4 ≈ 0.785 and has
    // aspect 1; the key clears both. The aspect is the stronger test: the
    // authored softbox is 38° × 22° and the reflection keeps ≈1.7.
    const keyRectangle =
      keyArea >= 200 &&
      keyFill >= 0.8 &&
      keyAspect >= 1.35 &&
      keyAspect <= 2.2;

    const gates = {
      brightRegions: brightRegions >= 2 && brightRegions <= 6,
      brightCoverage: brightCoverage >= 0.02 && brightCoverage <= 0.1,
      meanLum: meanLum >= 0.06 && meanLum <= 0.16,
      // A readable dark side, not a crushed one. The old gate rewarded a black
      // floor; this one requires the room to be there.
      darkSide: low20Mean >= 0.012,
      horizon: span >= 0.5 && prominence >= 1.25 && peakMean >= 0.04,
      keyRectangle,
    };

    return {
      pass: Object.values(gates).every(Boolean),
      gates,
      maskPixels,
      bbox: {
        left: minX,
        right: maxX,
        bottom: minY,
        top: maxY,
        width: maxX - minX + 1,
        height: bboxHeight,
      },
      brightRegions,
      brightRegionsRaw,
      brightCoverage: round(brightCoverage),
      meanLum: round(meanLum),
      low20Mean: round(low20Mean),
      key: {
        area: keyArea,
        fill: round(keyFill),
        aspect: round(keyAspect),
        width: round(keyWidth),
        height: round(keyHeight),
        angleDeg: round(keyAngle),
      },
      horizon: {
        row: peakRow,
        rowFraction: round(rowFraction),
        rowMean: round(peakMean),
        span: round(span),
        prominence: round(prominence),
      },
    };
  }

  private maybeCaptureStats(): void {
    if (this.statsCaptured) return;
    if (this.options.calibrate) {
      this.statsCaptured = true;
      this.captureStats();
      return;
    }
    if (!this.options.stats || this.exposure < 0.999) return;
    this.statsCaptured = true;
    this.captureStats();
  }

  private measureTiming(): FrameTiming {
    if (this.frameTimes.length === 0) {
      return {
        fps: 0,
        frameMsMedian: Math.round(this.governor.medianMs * 10) / 10,
        frameMsP95: Math.round(this.governor.medianMs * 10) / 10,
      };
    }

    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;

    return {
      fps: median > 0 ? Math.round((1000 / median) * 10) / 10 : 0,
      frameMsMedian: Math.round(median * 10) / 10,
      frameMsP95: Math.round(p95 * 10) / 10,
    };
  }

  private publishInfo(now: number): void {
    const timing = this.measureTiming();

    window.__MATTER_INFO__ = {
      fps: timing.fps,
      frameMsMedian: timing.frameMsMedian,
      frameMsP95: timing.frameMsP95,
      renderScale: Math.round(this.governor.renderScale * 100) / 100,
      bufferW: this.width,
      bufferH: this.height,
      dpr: Math.round(this.dpr * 100) / 100,
      qualityTier: qualityTierFor(this.governor.renderScale),
      chapters: 4,
      reducedMotion: this.options.reducedMotion,
      renderer: 'webgl2',
      shaderInitMs: Math.round(this.shaderInitMs * 10) / 10,
      environment: {
        width: this.env.width,
        height: this.env.height,
        format: this.env.format,
        bakeMs: Math.round(this.env.bakeMs * 10) / 10,
      },
    };

    this.lastInfoAt = now;
  }

  private markReady(): void {
    if (this.ready) return;
    this.ready = true;
    window.__MATTER_READY__ = true;
  }
}
