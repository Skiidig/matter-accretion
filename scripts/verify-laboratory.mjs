import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { recordExperience } from './accretion-experience-video.mjs';
import { inspectRenderLease } from './render-lease.mjs';
import { withVerification } from './verification.mjs';

const phase = process.argv[2] ?? 'initial';
assert.match(phase, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const output = process.env.MATTER_EVIDENCE_ROOT
  ? join(process.env.MATTER_EVIDENCE_ROOT, phase)
  : join('evaluation', 'mat-acc-004b', phase);
const files = ['index.html', ...(await readdir('dist/assets')).sort().map((name) => 'assets/' + name)];
const artifacts = await Promise.all(files.map(async (file) => {
  const bytes = await readFile(join('dist', file));
  return { file, bytes: bytes.length, sha256: digest(bytes) };
}));

const report = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  changes: execFileSync('git', ['--no-optional-locks', 'status', '--porcelain', '--', 'src', 'prototype/accretion-lab', 'scripts'], { encoding: 'utf8' }).trim(),
  artifacts,
  captures: [],
  exports: [],
  checks: {},
  performance: {},
};

await mkdir(output, { recursive: true });

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function audit(page) {
  return page.evaluate(() => window.matterExperienceAudit);
}

async function shot(page, name) {
  const path = join(output, `${name}.png`);
  await page.screenshot({ path, timeout: 60_000 });
  report.captures.push({ name, audit: await audit(page) });
  console.log(path);
  return path;
}

async function load(page, baseUrl, hash = '') {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const response = await page.goto(`${baseUrl}?audit=1${hash}`, { waitUntil: 'domcontentloaded' });
  assert(response?.ok());
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render !== 'pending');
  assert.equal(await page.locator('.experience').getAttribute('data-render'), 'live', errors.join('\n'));
  await page.evaluate(() => document.fonts.ready);
  return errors;
}

async function setSlider(page, label, value) {
  const slider = page.getByLabel(label, { exact: true });
  await slider.evaluate((el, nextValue) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(nextValue));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function beginMeasurement(page) {
  const previous = (await audit(page)).measurementId;
  await page.evaluate(() => window.matterExperienceMeasure(15));
  await page.waitForFunction((id) => window.matterExperienceAudit?.measurementId > id, previous);
}

async function sample(page, name, exercise) {
  await beginMeasurement(page);
  if (exercise) await exercise();
  else await page.waitForFunction(() => window.matterExperienceAudit?.measurementFrames >= 240);
  const result = await audit(page);
  assert(result.gpuMs.count > 25 || !result.gpuTimer, `Insufficient GPU samples for ${name}`);
  report.performance[name] = result;
}

function analyzePng(buffer, expectedWidth, expectedHeight) {
  const png = PNG.sync.read(buffer);
  assert.equal(png.width, expectedWidth, `Expected width ${expectedWidth}, got ${png.width}`);
  assert.equal(png.height, expectedHeight, `Expected height ${expectedHeight}, got ${png.height}`);
  let sumLum = 0;
  let brightPixels = 0;
  let uiRegionWhitePixels = 0;
  const total = png.width * png.height;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const idx = 4 * (y * png.width + x);
      const r = png.data[idx];
      const g = png.data[idx + 1];
      const b = png.data[idx + 2];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      sumLum += lum;
      if (lum > 0.14) brightPixels += 1;
      // Check top-left header/rail text area where UI labels would sit if contaminated
      if (x < 260 && y < 70 && lum > 0.80) uiRegionWhitePixels += 1;
    }
  }
  const meanLum = sumLum / total;
  assert(brightPixels > total * 0.008, `Exported PNG looks blank (${brightPixels} bright pixels)`);
  assert(meanLum > 0.035, `Exported PNG mean luminance too low (${meanLum.toFixed(4)})`);
  assert.equal(uiRegionWhitePixels, 0, `Exported PNG contains bright UI pixels in header zone (${uiRegionWhitePixels})`);
  return { width: png.width, height: png.height, meanLum: Number(meanLum.toFixed(5)), brightPixels, sha256: digest(buffer) };
}

async function triggerAndValidateExport(page, outName, expectedWidth, expectedHeight) {
  const start = performance.now();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.getByRole('button', { name: 'Export PNG' }).click(),
  ]);
  const filename = download.suggestedFilename();
  assert.match(filename, /^matter-accretion-\d{8}-\d{6}\.png$/);
  const outPath = join(output, outName);
  await download.saveAs(outPath);
  const bytes = await readFile(outPath);
  const metrics = analyzePng(bytes, expectedWidth, expectedHeight);
  const wallMs = Number((performance.now() - start).toFixed(1));
  await page.waitForFunction((name) => {
    const status = document.querySelector('.lab-status')?.textContent ?? '';
    return status.includes(name);
  }, filename);
  const statusText = await page.locator('.lab-status').textContent();
  report.exports.push({ outName, filename, wallMs, statusText, ...metrics });
  console.log(join(output, outName), filename, `${metrics.width}x${metrics.height}`, `${wallMs}ms`);
  return bytes;
}

async function verifyDesktop(page, baseUrl) {
  const errors = await load(page, baseUrl);
  assert.equal(await page.locator('canvas').count(), 1);
  await page.locator('canvas').evaluate((node) => { window.__tourCanvas = node; });

  // Scroll to Chapter 02 in immersive experience first
  await page.evaluate(() => {
    const section = document.getElementById('chapter-02');
    const top = scrollY + section.getBoundingClientRect().top;
    window.scrollTo({ top: Math.max(0, top + 0.48 * section.offsetHeight - 0.48 * innerHeight), behavior: 'instant' });
  });
  await page.waitForFunction(() => Number(document.querySelector('.experience')?.dataset.chapter) === 2);

  // Enter Laboratory
  await page.getByRole('link', { name: 'Laboratory', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
  await page.waitForFunction(() => window.matterExperienceAudit?.view === 'laboratory');
  assert.equal(await page.evaluate(() => location.hash), '#laboratory');
  assert(await page.locator('canvas').evaluate((node) => node === window.__tourCanvas));
  assert.equal((await audit(page)).contextInitCount, 1);

  // Ensure zero debug / telemetry / A-B-C diagnostics exposed in UI
  const uiText = await page.locator('.lab-studio').innerText();
  assert(!/FPS|A · Particles|B · Volume|uDensity|uDispersion|gpuMs/i.test(uiText));

  // Default Laboratory screenshot & idle perf
  await delay(650);
  await shot(page, 'desktop-lab-default');
  await sample(page, 'labIdle');

  // Export 1: default artwork
  const exportDefault = await triggerAndValidateExport(page, 'export-01-default.png', 1920, 1080);

  // High dispersion (Dispersion = 100)
  await setSlider(page, 'Dispersion', 100);
  await page.waitForFunction(() => window.matterExperienceAudit?.dispersion > 0.98);
  await delay(300);
  await shot(page, 'desktop-lab-high-dispersion');
  await sample(page, 'labMaxDispersion');

  // Alternative composition 1: Dense sculpted folds
  await setSlider(page, 'Density', 100);
  await setSlider(page, 'Dispersion', 32);
  await setSlider(page, 'Flow speed', 75);
  await page.waitForFunction(() => {
    const a = window.matterExperienceAudit;
    return a && a.density > 1.85 && Math.abs(a.dispersion - 0.32) < 0.02;
  });
  await delay(350);
  await shot(page, 'desktop-lab-composition-dense');

  // Alternative composition 2: Ethereal dispersed currents
  await setSlider(page, 'Density', 15);
  await setSlider(page, 'Dispersion', 78);
  await setSlider(page, 'Flow speed', 30);
  await page.waitForFunction(() => {
    const a = window.matterExperienceAudit;
    return a && a.density < 0.55 && Math.abs(a.dispersion - 0.78) < 0.02;
  });
  await delay(350);
  await shot(page, 'desktop-lab-composition-ethereal');

  // Rapid parameter sweep perf
  await sample(page, 'labParamSweep', async () => {
    for (let i = 0; i < 12; i += 1) {
      await setSlider(page, 'Density', i % 2 === 0 ? 85 : 25);
      await setSlider(page, 'Dispersion', (i * 17) % 100);
      await delay(140);
    }
  });

  // Reset and verify defaults restored + zero pointer residue + same context
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.waitForFunction(() => {
    const a = window.matterExperienceAudit;
    return a && Math.abs(a.density - 1) < 0.01 && a.dispersion === 0 && Math.abs(a.speed - 1) < 0.01;
  });
  assert.equal((await audit(page)).contextInitCount, 1);

  // Flow speed continuity: 50 -> 100 -> 0 -> 50
  await setSlider(page, 'Flow speed', 100);
  await delay(200);
  const t1 = (await audit(page)).time;
  await setSlider(page, 'Flow speed', 0);
  await delay(250);
  const t2 = (await audit(page)).time;
  await delay(200);
  const t3 = (await audit(page)).time;
  assert(t2 >= t1, 'Flow speed time moved backwards');
  assert(Math.abs(t3 - t2) < 0.05, `Flow speed 0 should stop evolution (delta=${t3 - t2})`);
  await setSlider(page, 'Flow speed', 50);

  // Field strength 0 vs 100 + active drag screenshot & perf
  await setSlider(page, 'Field strength', 0);
  await delay(250);
  await page.mouse.move(1080, 520);
  await page.mouse.down();
  await page.mouse.move(1210, 470, { steps: 8 });
  await delay(180);
  const zeroStrength = await audit(page);
  assert(zeroStrength.pointer.amount < 0.005, 'Field strength 0 should produce negligible deformation');
  await page.mouse.up();

  await setSlider(page, 'Field strength', 100);
  await delay(250);
  await page.mouse.move(1060, 540);
  await page.mouse.down();
  await page.mouse.move(1225, 470, { steps: 10 });
  await page.waitForFunction(() => window.matterExperienceAudit?.pointer.dragging && window.matterExperienceAudit.pointer.energy > 0.35);
  await beginMeasurement(page);
  for (let i = 0; i < 65; i += 1) {
    const t = i / 64;
    await page.mouse.move(1200 + 55 * Math.sin(t * 7.2), 480 - 43 * Math.cos(t * 7.2));
    await delay(24);
  }
  const dragResult = await audit(page);
  assert(dragResult.pointer.energy > 0.35);
  report.performance.labDrag = dragResult;
  await shot(page, 'desktop-lab-active-interaction');
  await page.mouse.up();
  await page.mouse.move(60, 60);
  await page.waitForFunction(() => !window.matterExperienceAudit?.pointer.dragging);

  // Repeated Pause -> static edit -> Export 2 -> Resume -> Reset (twice)
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.waitForFunction(() => window.matterExperienceAudit?.paused === true && window.matterExperienceAudit.animating === false);
    const pausedAudit = await audit(page);
    await delay(260);
    const afterWait = await audit(page);
    assert.equal(afterWait.frames, pausedAudit.frames, 'Frames must not advance while paused');
    assert.equal(afterWait.time, pausedAudit.time, 'Time must not advance while paused');

    // Drag while paused must not activate pointer
    await page.mouse.move(1080, 520);
    await page.mouse.down();
    await page.mouse.move(1180, 490, { steps: 4 });
    await page.mouse.up();
    assert.equal((await audit(page)).pointer.dragging, false);

    // Adjust sliders while paused & validate second PNG export on cycle 0
    await setSlider(page, 'Dispersion', 64);
    await setSlider(page, 'Density', 82);
    await page.waitForFunction(() => Math.abs((window.matterExperienceAudit?.dispersion ?? 0) - 0.64) < 0.02);
    assert.equal((await audit(page)).time, pausedAudit.time, 'Static parameter edit while paused must not jump time');

    if (cycle === 0) {
      const exportDispersed = await triggerAndValidateExport(page, 'export-02-dispersed.png', 1920, 1080);
      assert.notEqual(digest(exportDefault), digest(exportDispersed), 'Default and dispersed PNG exports must differ');
      // 3rd repeated export reliability check
      await triggerAndValidateExport(page, 'export-03-repeated.png', 1920, 1080);
    }

    await page.getByRole('button', { name: 'Resume' }).click();
    await page.waitForFunction(() => window.matterExperienceAudit?.paused === false && window.matterExperienceAudit.animating === true);
    await delay(140);
    const resumed = await audit(page);
    assert(resumed.time >= pausedAudit.time && resumed.time - pausedAudit.time < 0.45, 'Resume must continue smoothly without time jumps');
    await page.getByRole('button', { name: 'Reset' }).click();
    await page.waitForFunction(() => window.matterExperienceAudit?.dispersion === 0);
  }

  // Keyboard slider adjustment & focus visibility check (Tab triggers :focus-visible)
  const densitySlider = page.getByLabel('Density', { exact: true });
  await page.getByLabel('Field strength', { exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  assert(await densitySlider.evaluate((el) => document.activeElement === el && getComputedStyle(el).outlineStyle !== 'none'));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await densitySlider.inputValue(), '52');
  await page.getByRole('button', { name: 'Reset' }).click();

  // Repeated navigation & browser history (3 cycles)
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Return to experience' }).click();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
    assert.equal(await page.evaluate(() => Number(document.querySelector('.experience')?.dataset.chapter)), 2);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    await page.goForward();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
    await page.getByRole('link', { name: 'Laboratory', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
  }
  assert.equal((await audit(page)).contextInitCount, 1);
  assert(await page.locator('canvas').evaluate((node) => node === window.__tourCanvas));

  // Laptop 1366x768 check
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForFunction(() => window.matterExperienceAudit?.width === 1366 && window.matterExperienceAudit?.height === 768);
  await delay(300);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const railFits = await page.locator('.lab-rail').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
  assert(railFits, 'Laboratory rail overflows 1366x768 viewport vertically');
  await shot(page, 'laptop-lab-default');

  assert.deepEqual(errors, []);
  report.checks.desktop = {
    singleCanvasPreserved: true,
    contextInitCount: 1,
    flowSpeedContinuous: true,
    pauseResumeRepeatVerified: true,
    keyboardVerified: true,
    historyAndNavCycles: 3,
    laptop1366Fits: true,
  };
}

async function verifyMobile(page, baseUrl) {
  const errors = await load(page, baseUrl, '#laboratory');
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await delay(400);
  await shot(page, 'mobile-lab-default');

  // Touch drag + touchCancel on canvas
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }],
  });
  try {
    await touch('touchStart', 195, 340);
    await touch('touchMove', 235, 330);
    await touch('touchMove', 268, 320);
    await page.waitForFunction(() => window.matterExperienceAudit?.pointer.dragging && window.matterExperienceAudit.pointer.amount > 0.02);
    await touch('touchCancel');
    await page.waitForFunction(() => !window.matterExperienceAudit?.pointer.dragging);
  } finally {
    await cdp.detach();
  }

  // Open mobile controls drawer & check touch target sizes
  await page.getByRole('button', { name: 'Controls' }).click();
  await page.waitForFunction(() => document.querySelector('.lab-studio')?.dataset.open === 'true');
  const minTargetHeight = await page.locator('.lab-rail button, .lab-rail input[type="range"]').evaluateAll((els) =>
    Math.min(...els.filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.getBoundingClientRect().height)),
  );
  assert(minTargetHeight >= 44, `Mobile touch target smaller than 44px (${minTargetHeight})`);
  await shot(page, 'mobile-lab-controls-open');

  // Mobile PNG export
  const mobileAudit = await audit(page);
  await triggerAndValidateExport(page, 'export-04-mobile.png', mobileAudit.width, mobileAudit.height);

  // Return to experience & confirm native vertical scroll works
  await page.getByRole('button', { name: 'Return to experience' }).click();
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
  assert(await page.evaluate(() => window.scrollY > 800));
  assert.deepEqual(errors, []);
  report.checks.mobile = {
    noHorizontalOverflow: true,
    touchDragAndCancel: true,
    minTouchTargetPx: minTargetHeight,
    exportDimensions: `${mobileAudit.width}x${mobileAudit.height}`,
  };
}

async function verifyAlternateStates(browser, baseUrl) {
  // 1. Reduced motion
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await load(page, baseUrl, '#laboratory');
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
      const initial = await audit(page);
      assert.equal(initial.animating, false);
      assert.equal(initial.time, 0);
      await setSlider(page, 'Dispersion', 60);
      await page.waitForFunction(() => Math.abs((window.matterExperienceAudit?.dispersion ?? 0) - 0.60) < 0.02);
      assert.equal((await audit(page)).time, 0);
      await shot(page, 'lab-reduced-motion');
    } finally {
      await context.close();
    }
  }

  // 2. WebGL2 fallback
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
          return kind === 'webgl2' ? null : get.call(this, kind, ...args);
        };
      });
      await page.goto(`${baseUrl}#laboratory`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'fallback');
      assert(await page.locator('.tour-poster').evaluate((node) => node.complete && node.naturalWidth > 0));
      assert(await page.getByRole('button', { name: 'Export PNG' }).isDisabled());
      await shot(page, 'lab-fallback');
    } finally {
      await context.close();
    }
  }

  // 3. Interaction recording
  {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      await load(page, baseUrl, '#laboratory');
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
      report.recording = await recordExperience(page, output, 'lab-interaction', 5.5, async () => {
        await delay(400);
        await setSlider(page, 'Dispersion', 55);
        await delay(700);
        await page.mouse.move(1060, 540);
        await page.mouse.down();
        await page.mouse.move(1220, 470, { steps: 12 });
        await delay(800);
        await page.mouse.up();
        await delay(700);
        await page.getByRole('button', { name: 'Pause' }).click();
        await delay(600);
        await page.getByRole('button', { name: 'Resume' }).click();
      });
    } finally {
      await context.close();
    }
  }
}

await withVerification(async ({ browser, baseUrl, browserLabel, resources }) => {
  report.browser = { engine: browserLabel, version: browser.version() };
  report.resources = resources;

  {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, acceptDownloads: true });
    try {
      const page = await context.newPage();
      await verifyDesktop(page, baseUrl);
    } finally {
      await context.close();
    }
  }

  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      acceptDownloads: true,
    });
    try {
      const page = await context.newPage();
      await verifyMobile(page, baseUrl);
    } finally {
      await context.close();
    }
  }

  await verifyAlternateStates(browser, baseUrl);
}, { timeoutMs: 240_000 });

report.lease = (await inspectRenderLease()) === null ? 'FREE' : 'HELD';
assert.equal(report.lease, 'FREE');
await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Laboratory verification complete:', join(output, 'report.json'));
