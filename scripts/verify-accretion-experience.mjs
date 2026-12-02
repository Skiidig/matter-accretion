import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { recordExperience } from './accretion-experience-video.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { withVerification } from './verification.mjs';
import { inspectRenderLease } from './render-lease.mjs';

const phase = process.argv[2];
assert.match(phase ?? '', /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const full = process.argv.includes('--full');
const output = process.env.MATTER_EVIDENCE_ROOT
  ? join(process.env.MATTER_EVIDENCE_ROOT,phase)
  : join('evaluation','mat-acc-004',phase);
const files = ['index.html',...(await readdir('dist/assets')).sort().map((name) => 'assets/'+name)];
const artifacts = await Promise.all(files.map(async (file) => {
  const bytes = await readFile(join('dist',file));
  return { file, bytes: bytes.length, sha256: digest(bytes) };
}));
const report = {
  commit: execFileSync('git',['rev-parse','HEAD'],{ encoding: 'utf8' }).trim(),
  changes: execFileSync('git',['--no-optional-locks','status','--porcelain','--','src','prototype/accretion-lab','scripts'],{ encoding: 'utf8' }).trim(),
  artifacts,
  captures: [],
};
await mkdir(output,{ recursive: true });

function digest(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

function audit(page) { return page.evaluate(() => window.matterExperienceAudit); }
const ids = ['opening','chapter-01','chapter-02','chapter-03','chapter-04','laboratory-entry'];

async function chapter(page,index,local = 0.48) {
  await page.evaluate(({ id, local }) => {
    const section = document.getElementById(id);
    const top = scrollY+section.getBoundingClientRect().top;
    window.scrollTo({ top: Math.max(0,top+local*section.offsetHeight-0.48*innerHeight), behavior: 'instant' });
  },{ id: ids[index],local });
  await page.waitForFunction((n) => Number(document.querySelector('.experience').dataset.chapter) === n,index);
  await page.waitForFunction((n) => {
    const audit = window.matterExperienceAudit;
    return !audit || audit.chapter === n;
  },index);
}

async function shot(page, name, fullPage = false) {
  const path = join(output,name+'.png');
  await page.screenshot({ path, fullPage, timeout: 60_000 });
  report.captures.push({ name, audit: await audit(page) });
  console.log(path);
}

async function load(page,baseUrl) {
  const errors = [];
  page.on('pageerror',(error) => errors.push(error.message));
  page.on('console',(message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    window.__tourVitals = { lcp: null, cls: 0 };
    new PerformanceObserver((list) => {
      const last = list.getEntries().at(-1);
      if (last) window.__tourVitals.lcp = last.startTime;
    }).observe({ type:'largest-contentful-paint',buffered:true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__tourVitals.cls += entry.value;
    }).observe({ type:'layout-shift',buffered:true });
  });
  const response = await page.goto(baseUrl+'?audit=1',{ waitUntil:'domcontentloaded' });
  assert(response?.ok());
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render !== 'pending'
    && !!document.querySelector('.experience'));
  assert.equal(await page.locator('.experience').getAttribute('data-render'),'live',errors.join('\n'));
  await page.evaluate(() => document.fonts.ready);
  return errors;
}


async function beginMeasurement(page) {
  const previous = (await audit(page)).measurementId;
  await page.evaluate(() => window.matterExperienceMeasure(15));
  await page.waitForFunction((id) => window.matterExperienceAudit?.measurementId > id,previous);
}

async function sample(page, name, exercise) {
  await beginMeasurement(page);
  if (exercise) await exercise();
  else await page.waitForFunction(() => window.matterExperienceAudit?.measurementFrames >= 330);
  const result = await audit(page);
  assert(result.gpuMs.count > 35 || !result.gpuTimer, 'Insufficient GPU samples for '+name);
  (report.performance ??= {})[name] = result;
}

async function smoothScroll(page, top, milliseconds) {
  await page.evaluate(async ({ top, milliseconds }) => {
    const first = scrollY;
    await new Promise((resolve) => {
      const start = performance.now();
      function frame(now) {
        const t = Math.min(1,(now-start)/milliseconds);
        window.scrollTo({ top:first+(top-first)*t, behavior:'instant' });
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  },{ top,milliseconds });
}

async function pointer(page, timing = false) {
  await page.mouse.move(1002,530);
  await page.mouse.down();
  await page.mouse.move(1165,465,{ steps:10 });
  await page.waitForFunction(() => window.matterExperienceAudit?.pointer.dragging
    && window.matterExperienceAudit.pointer.amount > 0.15);
  if (timing) await beginMeasurement(page);
  for (let i=0;i<75;i+=1) {
    const t = i/74;
    await page.mouse.move(1150+55*Math.sin(t*7.2),475-43*Math.cos(t*7.2));
    await delay(26);
  }
  if (timing) {
    const result = await audit(page);
    assert(result.pointer.energy > 0.25);
    assert(result.gpuMs.count > 60 || !result.gpuTimer);
    (report.performance ??= {}).drag = result;
    await shot(page,'desktop-active-influence');
  }
  await page.mouse.up();
  await page.mouse.move(65,80);
  await page.waitForFunction(() => !window.matterExperienceAudit?.pointer.dragging);
}

async function verifyDesktop(page) {
  assert.equal(await page.locator('canvas').count(),1);
  await page.locator('canvas').evaluate((node) => { window.__tourCanvas = node; });
  await chapter(page,3,0.70);
  await page.waitForFunction(() => window.matterExperienceAudit?.chapter === 3
    && window.matterExperienceAudit.dispersion === 1);
  const peak = await audit(page);
  await chapter(page,4,0.26);
  await page.waitForFunction(() => window.matterExperienceAudit?.chapter === 4
    && window.matterExperienceAudit.dispersion < 0.93);
  const returning = await audit(page);
  await chapter(page,4,0.84);
  await page.waitForFunction(() => window.matterExperienceAudit?.chapter === 4
    && window.matterExperienceAudit.dispersion === 0);
  const settled = await audit(page);
  await chapter(page,3,0.30);
  const reverse = await audit(page);
  assert(reverse.dispersion > 0.24 && reverse.dispersion < 1);
  await chapter(page,2,0.48);
  assert((await audit(page)).dispersion < reverse.dispersion);
  report.sync = [peak,returning,settled,reverse].map(({ chapter,local,dispersion,targetDispersion }) => ({
    chapter, local, dispersion, targetDispersion,
  }));

  await page.getByRole('link',{ name:'Skip to the experience' }).focus();
  assert(await page.getByRole('link',{ name:'Skip to the experience' }).evaluate((node) =>
    node.getBoundingClientRect().top >= 0 && getComputedStyle(node).outlineStyle !== 'none'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash === '#chapter-01'
    && document.querySelector('.experience').dataset.chapter === '1');
  await page.getByRole('link',{ name:'Chapter 3: Continuum' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.experience').dataset.chapter === '3');
  await page.getByRole('link',{ name:'Laboratory', exact:true }).click();
  await page.waitForFunction(() => document.querySelector('.experience').dataset.view === 'laboratory');
  assert(await page.getByRole('heading',{ name:'Laboratory',exact:true }).isVisible());
  await page.getByRole('button',{ name:'Return to experience' }).click();
  await page.waitForFunction(() => document.querySelector('.experience').dataset.view === 'experience');
  await page.getByRole('link',{ name:'MATTER, opening' }).click();
  await page.waitForFunction(() => scrollY < 2);
  assert(await page.locator('canvas').evaluate((node) => node === window.__tourCanvas));

  await chapter(page,1);
  await sample(page,'idle');
  await chapter(page,2,0.48);
  await pointer(page,true);
  await chapter(page,3,0.70);
  await page.waitForFunction(() => window.matterExperienceAudit?.dispersion === 1);
  await sample(page,'continuum');
  await chapter(page,2,0.45);
  const max = await page.evaluate(() => document.getElementById('chapter-04').offsetTop+0.36*innerHeight);
  await sample(page,'scroll',()=>smoothScroll(page,max,3400));

  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{ configurable:true,value:true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const stopped = await audit(page);
  await delay(230);
  assert.equal((await audit(page)).frames,stopped.frames);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction((count) => window.matterExperienceAudit?.frames > count+10,stopped.frames);

  await page.setViewportSize({ width:1366,height:768 });
  await page.waitForFunction(() => window.matterExperienceAudit?.width === 1366
    && window.matterExperienceAudit?.height === 768);
  await chapter(page,0);
  await shot(page,'laptop-opening');
  await chapter(page,3,0.65);
  await shot(page,'laptop-continuum');
  assert(await page.locator('canvas').evaluate((node) => node === window.__tourCanvas));

  const canLose = await page.locator('canvas').evaluate((node) => {
    const extension = node.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if (!extension) return false;
    window.__tourLoss = extension;
    extension.loseContext();
    return true;
  });
  if (canLose) {
    await page.waitForFunction(() => document.querySelector('.experience').dataset.render === 'fallback');
    assert(await page.getByRole('status').isVisible());
    await page.evaluate(() => window.__tourLoss.restoreContext());
    await page.waitForFunction(() => document.querySelector('.experience').dataset.render === 'live');
    assert(await page.locator('canvas').evaluate((node) => node === window.__tourCanvas));
  }
  report.contextLifecycle = canLose ? 'lost, poster shown, restored on same canvas' : 'WEBGL_lose_context unavailable';
  report.visibility = 'scripted visibilitychange, frames paused and resumed';
  report.keyboardNavigation = true;
  report.resize = { width:1366,height:768, sameCanvas:true };
}

async function verifyMobile(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await chapter(page,2,0.48);
  const connection = await page.context().newCDPSession(page);
  const touch = (type,x,y) => connection.send('Input.dispatchTouchEvent',{
    type, touchPoints:x === undefined ? [] : [{ x,y,id:1 }],
  });
  try {
    await touch('touchStart',148,357);
    await touch('touchMove',183,356);
    await touch('touchMove',236,355);
    await page.waitForFunction(() => window.matterExperienceAudit?.pointer.dragging
      && window.matterExperienceAudit.pointer.amount > 0.033);
    await touch('touchCancel');
    await page.waitForFunction(() => !window.matterExperienceAudit?.pointer.dragging);

    const before = await page.evaluate(()=>scrollY);
    await touch('touchStart',195,550);
    for (const y of [533,510,475,439,407]) await touch('touchMove',195,y);
    await touch('touchEnd');
    await page.waitForFunction((value) => scrollY > value+35,before);
    report.touch = 'emulated drag, cancel and native vertical scroll';
  } finally {
    await connection.detach();
  }
}

async function alternateStates(browser,baseUrl) {
  for (const state of ['reduced','fallback']) {
    const context = await browser.newContext({
      viewport:{ width:1440,height:900 },deviceScaleFactor:1,
      reducedMotion:state === 'reduced' ? 'reduce' : 'no-preference',
    });
    try {
      const page = await context.newPage();
      if (state === 'fallback') {
        await page.addInitScript(() => {
          const get = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function(kind,...args) {
            return kind === 'webgl2' ? null : get.call(this,kind,...args);
          };
        });
        await page.goto(baseUrl+'?audit=1');
        await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'fallback');
        assert(await page.getByRole('status').isVisible());
        assert(await page.locator('.tour-poster').evaluate((node) => node.complete && node.naturalWidth > 0));
      } else {
        await load(page,baseUrl);
        assert.equal((await audit(page)).time,0);
        await chapter(page,3,0.66);
        await page.waitForFunction(() => window.matterExperienceAudit?.dispersion === 1
          && window.matterExperienceAudit.time === 0);
      }
      assert.equal(await page.locator('main section').count(),6);
      await shot(page,state);
    } finally { await context.close(); }
  }
}

async function recordings(browser,baseUrl) {
  report.recordings = [];
  for (const name of ['opening','scroll','pointer']) {
    const context = await browser.newContext({ viewport:{ width:1920,height:1080 },deviceScaleFactor:1 });
    try {
      const page = await context.newPage();
      if (name === 'opening') {
        report.recordings.push(await recordExperience(page,output,name,4.3,async (start) => {
          await page.goto(baseUrl+'?audit=1',{ waitUntil:'commit' });
          start();
          await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'live');
          await delay(780);
          await smoothScroll(page,1080,1950);
        },{ includeFromStart:false }));
      } else {
        await load(page,baseUrl);
        if (name === 'pointer') {
          await chapter(page,2,0.48);
          report.recordings.push(await recordExperience(page,output,name,6,async () => {
            await delay(470);
            await pointer(page);
          }));
        } else {
          const end = await page.evaluate(() => document.documentElement.scrollHeight-innerHeight);
          report.recordings.push(await recordExperience(page,output,name,10,async () => {
            await delay(570);
            await smoothScroll(page,end,8600);
          }));
        }
      }
    } finally { await context.close(); }
  }
}

await withVerification(async ({ browser, baseUrl, browserLabel, resources }) => {
  report.browser = { engine: browserLabel, version: browser.version() };
  report.resources = resources;
  await Promise.all(artifacts.map(async (artifact) => {
    const response = await fetch(baseUrl+artifact.file);
    assert(response.ok);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())),artifact.sha256);
  }));

  const layouts = [
    { name:'desktop', viewport:{ width:1920,height:1080 }, deviceScaleFactor:1 },
    { name:'mobile', viewport:{ width:390,height:844 }, deviceScaleFactor:2, isMobile:true, hasTouch:true },
  ];
  for (const { name,...settings } of layouts) {
    const context = await browser.newContext(settings);
    try {
      const page = await context.newPage();
      const errors = await load(page,baseUrl);
      {
        await page.waitForFunction(() => {
          const h1 = document.querySelector('h1');
          return h1 && getComputedStyle(h1).opacity === '1';
        });
      }
      await shot(page,name+'-opening');
      for (const [index,local] of [[1,0.48],[2,0.48],[3,0.65],[4,0.56]]) {
        await chapter(page,index,local);
        await shot(page,name+'-chapter-0'+index);
      }
      await chapter(page,5);
      await shot(page,name+'-laboratory');
      if (name === 'desktop') {
        await chapter(page,0);
        await shot(page,'full-page',true);
      }
      if (full) {
        if (name === 'desktop') await verifyDesktop(page);
        else await verifyMobile(page);
        (report.labVitals ??= {})[name] = await page.evaluate(() => window.__tourVitals);
      }
      assert.deepEqual(errors,[]);
    } finally {
      await context.close();
    }
  }
  if (full) {
    await alternateStates(browser,baseUrl);
    await recordings(browser,baseUrl);
  }
},{ timeoutMs: 240_000 });

const sequence = ['opening','chapter-01','chapter-02','chapter-03','chapter-04','laboratory'];
const overview = new PNG({ width:960,height:540*sequence.length });
for (const [i,section] of sequence.entries()) {
  const image = PNG.sync.read(await readFile(join(output,'desktop-'+section+'.png')));
  for (let y=0;y<540;y++) {
    for (let x=0;x<960;x++) {
      const source = 4*(x*2+image.width*y*2);
      const pixel = 4*(x+overview.width*(y+i*540));
      for (let channel=0;channel<3;channel++) {
        const j = source+channel;
        overview.data[pixel+channel] = (image.data[j]+image.data[j+4]+image.data[j+image.width*4]+image.data[j+image.width*4+4])/4;
      }
      overview.data[pixel+3] = 255;
    }
  }
}
await writeFile(join(output,'chapter-overview.png'),PNG.sync.write(overview));
report.lease = (await inspectRenderLease()) === null ? 'FREE' : 'HELD';
assert.equal(report.lease,'FREE');
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
