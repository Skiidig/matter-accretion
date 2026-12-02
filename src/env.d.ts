export {};

interface MatterInfo {
  fps: number;
  frameMsMedian: number;
  frameMsP95: number;
  renderScale: number;
  bufferW: number;
  bufferH: number;
  dpr: number;
  qualityTier: 'high' | 'medium' | 'low';
  chapters: number;
  reducedMotion: boolean;
  renderer: 'webgl2';
  shaderInitMs: number;
  environment: {
    width: number;
    height: number;
    format: 'RGBA16F' | 'RGBA8';
    bakeMs: number;
  };
}

interface MatterCalStats {
  pass: boolean;
  gates: {
    brightRegions: boolean;
    brightCoverage: boolean;
    meanLum: boolean;
    darkSide: boolean;
    horizon: boolean;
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

interface MatterStats {
  bg: [number, number, number];
  p50: number;
  p90: number;
  p99: number;
  fracAbove094: number;
  meanLum: number;
  low20: number;
  /** Convenience aliases required by the MAT-002R review harness. */
  objectPixels: number;
  objectMeanLum: number;
  fracBelow005: number;
  /** The same distribution restricted to covered pixels (canvas alpha ≥ 0.5). */
  object: {
    pixels: number;
    meanLum: number;
    p50: number;
    p90: number;
    p99: number;
    fracAbove094: number;
    fracBelow005: number;
    low20: number;
  };
  /** Present only in ?cal=1 frames. */
  cal?: MatterCalStats;
  /** Material state snapshot at capture time. */
  material?: {
    dispersion: number;
    energy: number;
    residual: number;
    chapter: number;
    progress: number;
  };
}

interface MatterFrameAudit {
  /** CPU timestamp after draw submission. It does not measure presentation. */
  submittedAtMs: number;
  drawIndex: number;
  mode: 'live' | 'frozen' | 'reduced-motion' | 'calibration';
  time: number;
  progress: number;
  chapter: number;
  dispersion: number;
  energy: number;
  deform: number;
  exposure: number;
  residual: number;
  grainOpen: number;
  coreScale: number;
  camera: {
    z: number;
    tanHalfFov: number;
    aspect: number;
    shiftX: number;
    shiftY: number;
    near: number;
    far: number;
  };
  viewport: { width: number; height: number; devicePixelRatio: number };
  buffer: { width: number; height: number; dpr: number };
  quality: { scale: number; tier: 'high' | 'medium' | 'low'; particles: number };
  texture: MatterInfo['environment'];
  pointer: { ndcX: number; ndcY: number; direction: [number, number, number] };
  gpuTimerSupported: boolean;
  gpuMs: number | null;
}

declare global {
  interface Window {
    __MATTER_READY__?: boolean;
    __MATTER_INFO__?: MatterInfo;
    __MATTER_STATS__?: MatterStats;
    __MATTER_ERROR__?: string;
    __MATTER_FRAME__?: MatterFrameAudit;
  }
}
