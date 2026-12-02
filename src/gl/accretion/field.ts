import { expDamp } from '../../experience/math';
import { buildProgram } from '../glUtils';
import common from './common.glsl?raw';
import flow from './flow.glsl?raw';
import { densityReader, stepDispersion } from './motion';
import { FieldPointer } from './fieldPointer';
import type { CompiledProgram } from '../glUtils';
import fullscreen from './fullscreen.vert.glsl?raw';
import densitySource from './density.frag.glsl?raw';
import volumeSource from './volume.frag.glsl?raw';
import copySource from './copy.frag.glsl?raw';
import particleVertex from './particles.vert.glsl?raw';
import particleFragment from './particles.frag.glsl?raw';
import { POPULATION, sampleParticles } from './particles';
import { createResourceLedger, requireResource, withCaptureTarget } from './resources';
import type { ResourceLedger } from './resources';

export type Mode = 'a' | 'b' | 'c';

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

interface Timing {
  count: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
  over16_67: number;
  over25: number;
}

export interface FieldAudit {
  mode: Mode;
  composition: number;
  width: number;
  height: number;
  volumeWidth: number;
  volumeHeight: number;
  volumeSteps: number;
  volumeScale: number;
  fieldSize: readonly number[];
  particles: number;
  frames: number;
  animating: boolean;
  time: number;
  dispersion: number;
  density: number;
  influence: number;
  speed: number;
  forceRadius: number;
  paused: boolean;
  contextInitCount: number;
  camera: {
    filmX: number;
    filmY: number;
    offsetX: number;
    offsetY: number;
    fitTop: number;
    fitBottom: number;
    fitLeft: number;
    fitRight: number;
  };
  renderer: string;
  initMs: number;
  frameMs: Timing;
  gpuMs: Timing;
  cpuMs: Timing;
  measurementFrames: number;
  measurementId: number;
  pointer: { dragging: boolean; amount: number; energy: number; center: readonly number[] };
  gpuTimer: boolean;
}


export interface FieldFrame {
  mode?: Mode;
  animate: boolean;
  static?: boolean;
  paused?: boolean;
  dispersion: number;
  density?: number;
  speed: number;
  influence: number;
  forceRadius?: number;
  /** Increase film size to back the artwork away from editorial space. */
  zoom?: number;
  minFilmX?: number;
  spreadFilm?: boolean;
  smoothView?: boolean;
  /** Camera-aligned composition offset in normalized viewport coordinates. */
  x?: number;
  y?: number;
  /** Normalized screen region (0 = top/left, 1 = bottom/right) the artwork must fit inside. */
  fitTop?: number;
  fitBottom?: number;
  fitLeft?: number;
  fitRight?: number;
  easeDispersion?: 'laboratory';
}

export interface FieldOptions {
  canvas: HTMLCanvasElement;
  read: () => FieldFrame;
  composition?: 1 | 2;
  initialTime?: number;
  diagnostics?: boolean;
  preserveBuffer?: boolean;
  quality?: (width: number,height: number) => { composite: number; volume: number; particles?: number };
  onFrame?: (audit: FieldAudit) => void;
  onReady?: () => void;
  onUnavailable?: (reason: string) => void;
}

export interface FieldSession {
  redraw: () => void;
  reset: () => void;
  release: () => void;
  measure: (warmup?: number) => void;
  exportPng: () => Promise<{ blob: Blob; width: number; height: number }>;
  dispose: () => void;
}

const FIELD = [224, 184, 112] as const;
function shader(source: string, includeCommon = false, includeFlow = false): string {
  return '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler3D;\n'
    + (includeCommon ? common + '\n' : '') + (includeFlow ? flow + '\n' : '') + source;
}

function summarize(samples: number[]): Timing {
  const sorted = [...samples].sort((a, b) => a-b);
  const quantile = (p: number) => sorted[Math.ceil(sorted.length*p)-1] ?? null;
  return {
    count: sorted.length,
    p50: quantile(0.5), p95: quantile(0.95), max: sorted.at(-1) ?? null,
    over16_67: samples.filter((ms) => ms > 16.67).length,
    over25: samples.filter((ms) => ms > 25).length,
  };
}

function createScene(gl: WebGL2RenderingContext, options: FieldOptions, contextInitCount: number) {
  const ledger = createResourceLedger();
  const listeners = new AbortController();
  try {
    return createSceneBody(gl, options, contextInitCount, ledger, listeners);
  } catch (error) {
    // Partial initialization must not strand programs, textures or buffers.
    listeners.abort();
    ledger.releaseAll();
    throw error;
  }
}

function createSceneBody(
  gl: WebGL2RenderingContext,
  options: FieldOptions,
  contextInitCount: number,
  ledger: ResourceLedger,
  listeners: AbortController,
) {
  const { canvas, diagnostics, read, composition = 1 } = options;
  const started = performance.now();
  const fieldProgram = ledger.track(
    buildProgram(gl, shader(fullscreen), shader(densitySource, true), 'density field', ['uSlice', 'uComposition']),
    (program) => gl.deleteProgram(program.program),
  );
  const motionUniforms = ['uTime','uPointer','uDirection','uEnergy','uDispersion','uDensity','uForceRadius','uFrameOffset'];
  const volume = ledger.track(
    buildProgram(gl, shader(fullscreen), shader(volumeSource, true, true), 'volume', ['uField','uFilm','uRaster','uMode',...motionUniforms]),
    (program) => gl.deleteProgram(program.program),
  );
  const copy = ledger.track(
    buildProgram(gl, shader(fullscreen), shader(copySource), 'composite', ['uImage']),
    (program) => gl.deleteProgram(program.program),
  );
  const grains = ledger.track(
    buildProgram(gl, shader(particleVertex, true, true), shader(particleFragment), 'grains', ['uField','uFilm','uMode',...motionUniforms]),
    (program) => gl.deleteProgram(program.program),
  );
  const field = ledger.track(requireResource(gl.createTexture()), (texture) => gl.deleteTexture(texture));
  const framebuffer = ledger.track(requireResource(gl.createFramebuffer()), (target) => gl.deleteFramebuffer(target));
  const image = ledger.track(requireResource(gl.createTexture()), (texture) => gl.deleteTexture(texture));
  const fullscreenArray = ledger.track(requireResource(gl.createVertexArray()), (array) => gl.deleteVertexArray(array));
  const grainArray = ledger.track(requireResource(gl.createVertexArray()), (array) => gl.deleteVertexArray(array));
  const pack = ledger.track(requireResource(gl.createBuffer()), (buffer) => gl.deleteBuffer(buffer));
  const voxels = new Uint8Array(4*FIELD[0]*FIELD[1]*FIELD[2]);
  const sliceBytes = 4*FIELD[0]*FIELD[1];
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, voxels.byteLength, gl.STREAM_READ);
  gl.bindVertexArray(fullscreenArray);
  gl.disable(gl.DITHER);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, field);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, ...FIELD);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, axis, gl.CLAMP_TO_EDGE);
  }
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.viewport(0, 0, FIELD[0], FIELD[1]);
  gl.useProgram(fieldProgram.program);
  gl.uniform1i(fieldProgram.uniforms.uComposition ?? null, composition);
  for (let slice = 0; slice < FIELD[2]; slice += 1) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, field, 0, slice);
    if (slice === 0 && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('The 3D density texture is not renderable.');
    }
    gl.uniform1f(fieldProgram.uniforms.uSlice ?? null, (slice+0.5)/FIELD[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, FIELD[0], FIELD[1], gl.RGBA, gl.UNSIGNED_BYTE, slice*sliceBytes);
  }
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, voxels);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.deleteBuffer(pack);
  ledger.forget(pack);
  const grainBuffer = ledger.track(requireResource(gl.createBuffer()), (buffer) => gl.deleteBuffer(buffer));
  gl.bindVertexArray(grainArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, grainBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, sampleParticles(voxels, FIELD), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const timer = diagnostics ? gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null : null;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  const gpu: number[] = [];
  const cpu: number[] = [];
  let frame = read();
  const pointer = new FieldPointer(canvas,densityReader(voxels,FIELD),
    () => frame.animate && !frame.paused && frame.influence > 0 && !document.hidden,listeners.signal);
  const intervals: number[] = [];
  const pending: WebGLQuery[] = [];
  let frames = 0;
  let last = 0;
  let tick = 0;
  let measureStart = 0;
  let measurementId = 0;
  let warmupFrames = 30;
  let time = options.initialTime ?? 0;
  let dispersion = frame.dispersion;
  let density = frame.density ?? 1;
  let forceRadius = frame.forceRadius ?? 0.41;
  let speed = frame.speed;
  let viewX = frame.x ?? 0;
  let viewY = frame.y ?? 0;
  let viewZoom = frame.zoom ?? 1;
  let fitTop = frame.fitTop ?? 0;
  let fitBottom = frame.fitBottom ?? 1;
  let fitLeft = frame.fitLeft ?? 0;
  let fitRight = frame.fitRight ?? 1;
  let lastComposition = { filmX: 1, filmY: 1, offsetX: 0, offsetY: 0 };
  let lastPausedDispersionTarget: number | null = null;
  let volumeScale = 0;
  let particleCount = POPULATION;
  let geometryDirty = true;
  let disposed = false;
  let volumeWidth = 0;
  let volumeHeight = 0;
  let initMs = 0;

  gl.useProgram(volume.program);
  gl.uniform1i(volume.uniforms.uField ?? null, 0);
  gl.useProgram(copy.program);
  gl.uniform1i(copy.uniforms.uImage ?? null, 0);
  gl.useProgram(grains.program);
  gl.uniform1i(grains.uniforms.uField ?? null, 0);

  function resize(): void {
    if (!geometryDirty) return;
    geometryDirty = false;
    const scale = options.quality?.(canvas.clientWidth,canvas.clientHeight) ?? { composite: 1, volume: 0.75 };
    const width = Math.max(1, Math.round(canvas.clientWidth*scale.composite));
    const height = Math.max(1, Math.round(canvas.clientHeight*scale.composite));
    particleCount = Math.min(POPULATION,Math.max(0,Math.round(scale.particles ?? POPULATION)));
    const nextVolumeWidth = Math.max(1,Math.round(width*scale.volume));
    const nextVolumeHeight = Math.max(1,Math.round(height*scale.volume));
    if (canvas.width === width && canvas.height === height && nextVolumeWidth === volumeWidth && nextVolumeHeight === volumeHeight) return;
    canvas.width = width;
    canvas.height = height;
    volumeScale = scale.volume;
    volumeWidth = nextVolumeWidth;
    volumeHeight = nextVolumeHeight;
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, volumeWidth, volumeHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('The volume render target is incomplete.');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function pollGpu(): void {
    if (!timer) return;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const query of pending.splice(0)) gl.deleteQuery(query);
      return;
    }
    let first = pending[0];
    while (first && gl.getQueryParameter(first, gl.QUERY_RESULT_AVAILABLE)) {
      gpu.push(gl.getQueryParameter(first, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(first);
      pending.shift();
      first = pending[0];
    }
    if (gpu.length > 600) gpu.splice(0, gpu.length-600);
  }

  function pose(program: CompiledProgram, offsetX = viewX, offsetY = viewY): void {
    const u = program.uniforms;
    gl.uniform1f(u.uTime ?? null,time);
    gl.uniform4f(u.uPointer ?? null,...pointer.center,pointer.amount);
    gl.uniform2f(u.uDirection ?? null,...pointer.direction);
    gl.uniform1f(u.uEnergy ?? null,pointer.energy);
    gl.uniform1f(u.uDispersion ?? null,dispersion);
    gl.uniform1f(u.uDensity ?? null,density);
    gl.uniform1f(u.uForceRadius ?? null,forceRadius);
    gl.uniform2f(u.uFrameOffset ?? null,offsetX,offsetY);
  }

  function computeFilm(zoomValue: number, applyFit = true): { filmX: number; filmY: number } {
    const aspect = canvas.width / canvas.height;
    const fit = Math.max(1, 1.12 / aspect);
    const minFilmX = frame.spreadFilm ? 1.24 + 0.69 * dispersion : (frame.minFilmX ?? 0);
    let filmY = Math.max(1.095 * fit * zoomValue, minFilmX / aspect);
    const fittedY = applyFit && (fitTop > 0.001 || fitBottom < 0.999);
    const fittedX = applyFit && (fitLeft > 0.001 || fitRight < 0.999);
    if (fittedY || fittedX) {
      // Keep the whole visible body, not just its bright centre, inside the
      // measured area left free by the interface.
      const extentY = 1.04 + 0.24 * dispersion;
      const extentX = 1.25 + 0.79 * dispersion;
      if (fittedY) {
        const regionY = Math.max(0.12, fitBottom - fitTop);
        filmY = Math.max(filmY, extentY / (regionY * 0.88));
      }
      if (fittedX) {
        const regionX = Math.max(0.12, fitRight - fitLeft);
        filmY = Math.max(filmY, (extentX / (regionX * 0.95)) / aspect);
      }
    }
    return { filmX: filmY * aspect, filmY };
  }

  function viewComposition(zoomValue: number, applyFit = true): {
    filmX: number;
    filmY: number;
    offsetX: number;
    offsetY: number;
  } {
    const { filmX, filmY } = computeFilm(zoomValue, applyFit);
    const fittedY = applyFit && (fitTop > 0.001 || fitBottom < 0.999);
    const fittedX = applyFit && (fitLeft > 0.001 || fitRight < 0.999);
    return {
      filmX,
      filmY,
      offsetX: viewX + (fittedX ? fitLeft + fitRight - 1 : 0),
      offsetY: viewY + (fittedY ? 1 - (fitTop + fitBottom) : 0),
    };
  }

  function renderPasses(
    targetFramebuffer: WebGLFramebuffer | null,
    targetWidth: number,
    targetHeight: number,
    mode: Mode,
    filmX: number,
    filmY: number,
    offsetX: number,
    offsetY: number,
  ): void {
    if (mode !== 'a') {
      gl.bindVertexArray(fullscreenArray);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, volumeWidth, volumeHeight);
      gl.useProgram(volume.program);
      gl.uniform2f(volume.uniforms.uFilm ?? null, filmX, filmY);
      gl.uniform2f(volume.uniforms.uRaster ?? null, volumeWidth, volumeHeight);
      gl.uniform1i(volume.uniforms.uMode ?? null, mode === 'c' ? 2 : 1);
      pose(volume, offsetX, offsetY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, targetWidth, targetHeight);
    if (mode === 'a') {
      gl.clearColor(8 / 255, 9 / 255, 9 / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else {
      gl.bindVertexArray(fullscreenArray);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, image);
      gl.useProgram(copy.program);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_3D, field);
    }
    if (mode !== 'b') {
      gl.bindVertexArray(grainArray);
      gl.useProgram(grains.program);
      gl.uniform2f(grains.uniforms.uFilm ?? null, filmX, filmY);
      gl.uniform1i(grains.uniforms.uMode ?? null, mode === 'c' ? 2 : 0);
      pose(grains, offsetX, offsetY);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, particleCount);
      gl.disable(gl.BLEND);
    }
  }

  function draw(now: number): void {
    if (disposed || document.hidden) return;
    const cpuStart = diagnostics ? performance.now() : 0;
    resize();
    frame = read();
    pollGpu();
    const mode = frame.mode ?? 'c';
    const paused = Boolean(frame.paused);
    const animating = frame.animate && !paused;
    const settling = () => !paused && !frame.static && (pointer.amount > 0 || pointer.energy > 0);
    const dt = (animating || settling()) && last > 0 ? Math.min(0.065, Math.max(0,(now-last)*0.001)) : 0;

    if (paused) {
      pointer.freeze();
      if (lastPausedDispersionTarget !== null && frame.dispersion !== lastPausedDispersionTarget) {
        dispersion = frame.dispersion;
      }
      lastPausedDispersionTarget = frame.dispersion;
      density = frame.density ?? 1;
      forceRadius = frame.forceRadius ?? 0.41;
      speed = frame.speed;
      viewX = frame.x ?? 0;
      viewY = frame.y ?? 0;
      viewZoom = frame.zoom ?? 1;
      fitTop = frame.fitTop ?? 0;
      fitBottom = frame.fitBottom ?? 1;
      fitLeft = frame.fitLeft ?? 0;
      fitRight = frame.fitRight ?? 1;
    } else {
      lastPausedDispersionTarget = null;
      if (animating) {
        speed = frame.easeDispersion === 'laboratory' && dt > 0
          ? expDamp(speed, frame.speed, dt, 0.08)
          : frame.speed;
        time += dt * speed;
        density = dt > 0 ? expDamp(density, frame.density ?? 1, dt, 0.08) : (frame.density ?? 1);
        forceRadius = dt > 0 ? expDamp(forceRadius, frame.forceRadius ?? 0.41, dt, 0.08) : (frame.forceRadius ?? 0.41);
        dispersion = frame.easeDispersion === 'laboratory'
          ? stepDispersion(dispersion, frame.dispersion, dt)
          : frame.dispersion;
      } else {
        speed = frame.speed;
        density = frame.density ?? 1;
        forceRadius = frame.forceRadius ?? 0.41;
        dispersion = frame.dispersion;
      }

      if (frame.smoothView && animating && dt > 0) {
        viewX = expDamp(viewX, frame.x ?? 0, dt, 0.16);
        viewY = expDamp(viewY, frame.y ?? 0, dt, 0.16);
        viewZoom = expDamp(viewZoom, frame.zoom ?? 1, dt, 0.16);
        fitTop = expDamp(fitTop, frame.fitTop ?? 0, dt, 0.16);
        fitBottom = expDamp(fitBottom, frame.fitBottom ?? 1, dt, 0.16);
        fitLeft = expDamp(fitLeft, frame.fitLeft ?? 0, dt, 0.16);
        fitRight = expDamp(fitRight, frame.fitRight ?? 1, dt, 0.16);
      } else {
        viewX = frame.x ?? 0;
        viewY = frame.y ?? 0;
        viewZoom = frame.zoom ?? 1;
        fitTop = frame.fitTop ?? 0;
        fitBottom = frame.fitBottom ?? 1;
        fitLeft = frame.fitLeft ?? 0;
        fitRight = frame.fitRight ?? 1;
      }
    }

    const view = viewComposition(viewZoom);
    const { filmX, filmY, offsetX, offsetY } = view;
    lastComposition = view;
    if (!paused) {
      if (!animating || frame.influence === 0) pointer.release();
      if (animating || settling()) {
        pointer.step(
          dt,
          time,
          dispersion,
          frame.influence,
          filmX,
          filmY,
          offsetX,
          offsetY,
          density,
          frame.influence > 1 ? 0.44 : 0.41,
        );
      }
    }

    const sampling = diagnostics && animating && frames-measureStart >= warmupFrames;
    const query = sampling && timer && pending.length < 8 ? gl.createQuery() : null;
    if (query && timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);

    renderPasses(null, canvas.width, canvas.height, mode, filmX, filmY, offsetX, offsetY);

    if (query && timer) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      pending.push(query);
    }
    frames += 1;
    if (frames === 1) {
      if (diagnostics) gl.finish(); // Include the completed first frame in diagnostic initialization.
      initMs = performance.now()-started;
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error('WebGL2 initialization error ' + error + '.');
    } else if (sampling && last > 0) {
      cpu.push(performance.now()-cpuStart);
      if (cpu.length > 600) cpu.shift();
      intervals.push(now-last);
      if (intervals.length > 600) intervals.shift();
    }
    last = animating || settling() ? now : 0;
    if (options.onFrame && ((diagnostics && (!animating || frames % 5 === 0)) || frames === 1)) {
      options.onFrame({
        mode, composition, width: canvas.width, height: canvas.height, volumeWidth, volumeHeight,
        volumeSteps: 56, volumeScale, fieldSize: FIELD, particles: mode === 'b' ? 0 : particleCount, frames, animating, time, dispersion,
        density, influence: frame.influence, speed, forceRadius, paused, contextInitCount,
        camera: { ...lastComposition, fitTop, fitBottom, fitLeft, fitRight },
        renderer, initMs, frameMs: summarize(intervals), gpuMs: summarize(gpu), cpuMs: summarize(cpu),
        gpuTimer: Boolean(timer), measurementId, measurementFrames: frames-measureStart,
        pointer: { amount: pointer.amount, energy: pointer.energy, dragging: pointer.dragging, center: [...pointer.center] },
      });
    }
    if (animating || settling()) tick = requestAnimationFrame(draw);
  }

  function redraw(resize = false): void {
    if (resize) geometryDirty = true;
    cancelAnimationFrame(tick);
    if (gl.isContextLost()) return;
    last = 0;
    draw(performance.now());
  }


  return {
    redraw,
    reset() {
      pointer.reset();
      frame = read();
      dispersion = frame.dispersion;
      density = frame.density ?? 1;
      forceRadius = frame.forceRadius ?? 0.41;
      speed = frame.speed;
      viewX = frame.x ?? 0;
      viewY = frame.y ?? 0;
      viewZoom = frame.zoom ?? 1;
      fitTop = frame.fitTop ?? 0;
      fitBottom = frame.fitBottom ?? 1;
      fitLeft = frame.fitLeft ?? 0;
      fitRight = frame.fitRight ?? 1;
      lastPausedDispersionTarget = null;
      time = 0;
      redraw();
    },
    release: () => pointer.release(),
    suspend() {
      cancelAnimationFrame(tick);
      pointer.reset();
      last = 0;
    },
    measure(warmup = 30) {
      for (const query of pending.splice(0)) gl.deleteQuery(query);
      [gpu,cpu,intervals].forEach((samples) => { samples.length = 0; });
      measurementId += 1;
      measureStart = frames;
      warmupFrames = warmup;
    },
    async exportPng() {
      if (disposed || gl.isContextLost()) {
        throw new Error('WebGL2 context is unavailable for export.');
      }
      resize();
      frame = read();
      const maxSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
      const width = Math.min(maxSize, Math.max(1, canvas.width));
      const height = Math.min(maxSize, Math.max(1, canvas.height));
      const raw = withCaptureTarget(gl, (capture) => {
        gl.bindTexture(gl.TEXTURE_2D, capture.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, capture.framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, capture.texture, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          throw new Error('Export render target is incomplete.');
        }
        // Allocate the CPU readback only once the GPU target exists. If this
        // throws, withCaptureTarget still restores bindings and frees the pair.
        const pixels = new Uint8Array(width * height * 4);
        // Export the artwork as a full-frame composition, not through the
        // mobile control-rail fit used for the live viewport.
        const exportView = viewComposition(viewZoom, false);
        renderPasses(
          capture.framebuffer,
          width,
          height,
          frame.mode ?? 'c',
          exportView.filmX,
          exportView.filmY,
          exportView.offsetX,
          exportView.offsetY,
        );
        gl.bindFramebuffer(gl.FRAMEBUFFER, capture.framebuffer);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      });
      const flipped = new Uint8ClampedArray(raw.length);
      const rowBytes = width * 4;
      for (let y = 0; y < height; y += 1) {
        const srcStart = (height - 1 - y) * rowBytes;
        flipped.set(raw.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
      }
      const outCanvas = document.createElement('canvas');
      outCanvas.width = width;
      outCanvas.height = height;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize 2D export canvas.');
      ctx.putImageData(new ImageData(flipped, width, height), 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('PNG encoding failed.'));
        }, 'image/png');
      });
      return { blob, width, height };
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(tick);
      listeners.abort();
      pointer.reset();
      for (const query of pending) gl.deleteQuery(query);
      pending.length = 0;
      ledger.releaseAll();
    },
  };
}

/** One canvas and one context shared between both passes for this session. */
export function mountAccretion(options: FieldOptions): FieldSession {
  const { canvas } = options;
  const listeners = new AbortController();
  const { signal } = listeners;
  let scene: ReturnType<typeof createScene> | undefined;
  let contextInitCount = 0;

  function start() {
    try {
      const gl = canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false,
        preserveDrawingBuffer: options.preserveBuffer ?? false,
      });
      if (!gl) throw new Error('WebGL2 is unavailable.');
      contextInitCount += 1;
      scene = createScene(gl, options, contextInitCount);
      scene.redraw();
      options.onReady?.();
    } catch (error) {
      scene?.dispose();
      scene = undefined;
      options.onUnavailable?.(error instanceof Error ? error.message : String(error));
    }
  }

  let width = canvas.clientWidth;
  let height = canvas.clientHeight;
  const resize = new ResizeObserver(() => {
    if (width === canvas.clientWidth && height === canvas.clientHeight) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    scene?.redraw(true);
  });
  resize.observe(canvas);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) scene?.suspend();
    else scene?.redraw(true);
  }, { signal });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    scene?.dispose();
    scene = undefined;
    options.onUnavailable?.('The WebGL2 context was lost.');
  }, { signal });
  canvas.addEventListener('webglcontextrestored', start, { signal });
  start();

  return {
    redraw: () => scene?.redraw(),
    reset: () => scene?.reset(),
    release: () => scene?.release(),
    measure: (warmup) => scene?.measure(warmup),
    exportPng: () => scene ? scene.exportPng() : Promise.reject(new Error('WebGL2 renderer is unavailable.')),
    dispose() {
      listeners.abort();
      resize.disconnect();
      scene?.dispose();
      scene = undefined;
    },
  };
}
