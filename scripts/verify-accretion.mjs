import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { withVerification } from './verification.mjs';
import { inspectRenderLease } from './render-lease.mjs';
import { hover, drag, pointerDemo, readAudit, spread, reform, cycleDemo, verifyControls, verifyTouch } from './accretion-workloads.mjs';


async function recordCanvas(page, seconds, exercise) {
  const recording = page.evaluate(async (duration) => {
    const mimeType = 'video/webm;codecs=vp8';
    if (!MediaRecorder.isTypeSupported(mimeType)) return null;
    function base64(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
    }

    const stream = document.querySelector('canvas').captureStream(30);
    let clip;
    try {
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
      const chunks = [];
      const finished = new Promise((resolve, reject) => {
        recorder.ondataavailable = (event) => chunks.push(event.data);
        recorder.onstop = resolve;
        recorder.onerror = (event) => reject(event.error);
      });
      recorder.start();
      document.body.dataset.recording = 'active';
      const end = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, duration*1000);
      try {
        await finished;
      } finally {
        clearTimeout(end);
      }
      clip = new Blob(chunks, { type: mimeType });
    } finally {
      delete document.body.dataset.recording;
      for (const track of stream.getTracks()) track.stop();
    }

    const url = URL.createObjectURL(clip);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'position:fixed;top:0;left:0;width:16px;height:9px;opacity:0.01;pointer-events:none';
    document.body.append(video);
    const strip = new OffscreenCanvas(1440,540);
    const context = strip.getContext('2d');
    const sampled = [];
    let playbackError;
    try {
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('Recorded video did not decode.')), 5000);
        video.onloadeddata = () => { clearTimeout(deadline); resolve(); };
        video.onerror = () => { clearTimeout(deadline); reject(video.error); };
        video.src = url;
      });
      if (video.videoWidth !== 1920 || video.videoHeight !== 1080) {
        throw new Error('Unexpected recording resolution.');
      }
      const targets = [0.035,0.22,0.40,0.57,0.75,0.91].map((part) => part*duration);
      video.playbackRate = 1;
      try {
        const collected = new Promise((resolve, reject) => {
          const deadline = setTimeout(() => reject(new Error('Normal-speed playback timed out.')), (duration+5)*1000);
          video.onended = () => { clearTimeout(deadline); resolve(); };
          const frame = (_, info) => {
            const index = sampled.length;
            if (index < targets.length && info.mediaTime >= targets[index]) {
              context.drawImage(video,(index%3)*480,Math.floor(index/3)*270,480,270);
              sampled.push(info.mediaTime);
            }
            if (sampled.length === targets.length) {
              clearTimeout(deadline);
              resolve();
            } else {
              video.requestVideoFrameCallback(frame);
            }
          };
          video.requestVideoFrameCallback(frame);
        });
        await Promise.all([video.play(),collected]);
      } catch (error) {
        playbackError = error.message;
      }
      return {
        clip: await base64(clip),
        strip: sampled.length > 0 ? await strip.convertToBlob().then(base64) : null,
        sampled, playbackError,
      };
    } finally {
      video.pause();
      video.remove();
      URL.revokeObjectURL(url);
    }
  },seconds);
  if (exercise) {
    await Promise.all([
      recording,
      page.waitForFunction(() => document.body.dataset.recording === 'active').then(() => exercise(page)),
    ]);
  }
  return recording;
}

const [phase, ...cases] = process.argv.slice(2);
assert.match(phase ?? '', /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
assert(cases.length && cases.every((item) => /^[abc](?:[12])?(?:-(?:idle|later|reduced|fallback|record|hover|drag|pointer|spread|return|cycle|controls|touch))?$/.test(item)));

const output = join('evaluation', 'mat-acc-002', phase);
const dist = join('prototype', 'accretion-lab', 'dist');
const viewport = { width: 1920, height: 1080 };
const artifactNames = ['index.html', 'poster.png', ...(await readdir(join(dist, 'assets'))).sort().map((name) => 'assets/' + name)];
const artifacts = await Promise.all(artifactNames.map(async (name) => {
  const bytes = await readFile(join(dist, name));
  return { name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}));

const report = {
  capturedAt: new Date().toISOString(),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  changes: execFileSync('git', ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal', '--', 'prototype/accretion-lab', 'scripts', 'package.json'], { encoding: 'utf8' }).trim(),
  artifacts, viewport, dpr: 1, cases: [],
};

await mkdir(output, { recursive: true });
await withVerification(async ({ browser, baseUrl, browserLabel, resources }) => {
  report.browser = { executable: browserLabel, version: browser.version() };
  report.resources = resources;
  const frozen = new Map();
  const served = await Promise.all(artifacts.map(async (artifact) => {
    const response = await fetch(baseUrl + artifact.name);
    assert(response.ok, artifact.name + ' is missing from the managed preview.');
    const sha256 = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
    assert.equal(sha256, artifact.sha256, artifact.name + ' served hash differs from the build.');
    return artifact.name;
  }));
  report.served = served;
  for (const item of cases) {
    const [spec, motion] = item.split('-');
    const mode = spec[0];
    const composition = spec[1] ?? '1';
    const params = new URLSearchParams({ mode, composition, capture: '1' });
    if (['idle','record','hover','drag','pointer','spread','return','cycle','controls','touch'].includes(motion)) {
      params.set('idle', '1');
      params.set('live', '1');
    }
    if (motion === 'controls') params.set('controls','1');
    if (motion === 'later') params.set('time', '12');
    if (motion === 'reduced') params.set('idle', '1');
    const context = await browser.newContext({
      viewport, deviceScaleFactor: 1, hasTouch: motion === 'touch',
      reducedMotion: motion === 'reduced' ? 'reduce' : 'no-preference',
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('response', (resource) => {
        if (resource.status() >= 400) errors.push(resource.status() + ' ' + resource.url());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text() + ' ' + message.location().url);
      });
      if (motion === 'fallback') {
        await page.addInitScript(() => {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind === 'webgl2' ? null : getContext.call(this, kind, ...args);
          };
        });
      }
      const response = await page.goto(baseUrl + '?' + params, { waitUntil: 'domcontentloaded' });
      assert(response?.ok(), 'The managed preview must serve the laboratory.');
      await page.waitForFunction(() => document.body.dataset.state !== 'starting');
      if (motion === 'fallback') {
        assert.equal(await page.locator('body').getAttribute('data-state'), 'unavailable');
        assert.match(await page.getByRole('status').textContent(), /WebGL2 is unavailable/);
        await page.waitForFunction(() => document.querySelector('#poster')?.naturalWidth === 1920);
        assert(await page.locator('#poster').isVisible());
        assert.deepEqual(errors, []);
        report.cases.push({ item, fallback: 'poster and status visible' });
        continue;
      }
      assert.equal(await page.locator('body').getAttribute('data-state'), 'ready', await page.locator('#status').textContent());
      if (motion === 'idle') {
        await page.waitForFunction(() => window.accretionAudit?.frames >= 480, undefined, { timeout: 30_000 });
      }
      if (motion === 'controls' || motion === 'touch') {
        const interaction = motion === 'controls' ? await verifyControls(page) : await verifyTouch(page);
        assert.deepEqual(errors, []);
        report.cases.push({ item, interaction });
        continue;
      }
      const audit = motion === 'hover' ? await hover(page)
        : motion === 'drag' ? await drag(page)
        : motion === 'spread' ? await spread(page)
        : motion === 'return' ? await reform(page)
        : await readAudit(page);
      assert.equal(audit.mode, mode);
      assert.equal(audit.composition, Number(composition));
      assert.equal(audit.width, viewport.width);
      assert.equal(audit.height, viewport.height);
      if (motion === 'reduced') assert.equal(audit.frames, 1);
      if (motion === 'idle') assert.equal(audit.animating, true);
      assert.deepEqual(errors, []);
      if (motion === 'record' || motion === 'pointer' || motion === 'cycle') {
        const name = motion === 'record' ? 'idle' : motion;
        const seconds = motion === 'cycle' ? 8 : 6;
        const saveFrame = async (currentPage, frame, pose) => {
          await currentPage.screenshot({ path: join(output, frame + '.png'), timeout: 60_000 });
          (report.reformation ??= []).push({ frame, dispersion: pose.dispersion, time: pose.time });
        };
        const exercise = motion === 'pointer' ? pointerDemo
          : motion === 'cycle' ? (currentPage) => cycleDemo(currentPage,saveFrame) : undefined;
        const result = await recordCanvas(page,seconds,exercise);
        report.recordings ??= {};
        if (result) {
          const clip = Buffer.from(result.clip, 'base64');
          assert(clip.length > 4096, 'Recording is empty.');
          await writeFile(join(output,name+'.webm'),clip);
          if (result.strip) await writeFile(join(output,name+'-playback.png'),Buffer.from(result.strip,'base64'));
          report.recordings[name] = {
            file: name+'.webm', bytes: clip.length, requestedSeconds: seconds, requestedCaptureFps: 30,
            decoded: '1920x1080', playbackRate: 1, inspectedMediaTimes: result.sampled,
            playbackError: result.playbackError ?? null,
          };
        } else {
          report.recordings[name] = { unavailable: 'VP8 recording is unsupported in this browser.' };
        }
      }
      assert.deepEqual(errors, []);
      const path = join(output, item + '.png');
      const bytes = await page.screenshot({ path, timeout: 60_000 });
      const png = PNG.sync.read(bytes);
      assert(png.data.some((value, index) => index % 4 === 0 && value > 38), 'Artwork is blank.');
      if (item === 'c') {
        const close = new PNG({ width: 680, height: 480 });
        PNG.bitblt(png, close, 645, 325, close.width, close.height, 0, 0);
        await writeFile(join(output, 'close-up.png'), PNG.sync.write(close));
      }
      if (item === 'c' || item === 'c-later' || item === 'c-reduced') frozen.set(item, png.data);
      report.cases.push({ item, ...audit });
      console.log(item + ' · ' + path + ' · ' + audit.renderer);
    } finally {
      await context.close();
    }
  }
  if (frozen.has('c') && frozen.has('c-reduced')) {
    assert(frozen.get('c').equals(frozen.get('c-reduced')), 'Reduced motion should match the frozen artwork.');
    report.reducedMatchesStill = true;
  }
  if (frozen.has('c') && frozen.has('c-later')) {
    assert(!frozen.get('c').equals(frozen.get('c-later')), 'The fixed later pose should visibly differ.');
    report.laterDiffersFromStill = true;
  }
}, { accretion: true, timeoutMs: 240_000 });

report.lease = (await inspectRenderLease()) === null ? 'FREE' : 'HELD';
assert.equal(report.lease, 'FREE');
await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
