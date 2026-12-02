// Capture the Laboratory at the priority portrait and short-landscape sizes.
// Usage: node scripts/capture-lab-viewports.mjs <phase>
// Writes geometry, screenshots, and artwork-silhouette bounds under
// evaluation/mat-acc-005/<phase> (or $MATTER_EVIDENCE_ROOT/<phase>).
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { withVerification } from './verification.mjs';

function artworkBounds(buffer, scale) {
  const image = PNG.sync.read(buffer);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let lit = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const index = (y * image.width + x) * 4;
      const luma = 0.2126 * image.data[index] + 0.7152 * image.data[index + 1] + 0.0722 * image.data[index + 2];
      if (luma < 18) continue;
      lit += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (!lit) return null;
  return {
    left: left / scale,
    right: (right + 1) / scale,
    top: top / scale,
    bottom: (bottom + 1) / scale,
    width: (right - left + 1) / scale,
    height: (bottom - top + 1) / scale,
    pixels: lit,
  };
}

const phase = process.argv[2] ?? 'baseline';
const output = join(process.env.MATTER_EVIDENCE_ROOT ?? join('evaluation', 'mat-acc-005'), phase);
await mkdir(output, { recursive: true });

const layouts = [
  { name: '390x844', width: 390, height: 844, dpr: 2 },
  { name: '320x568', width: 320, height: 568, dpr: 2 },
  { name: '430x932', width: 430, height: 932, dpr: 2 },
  { name: '844x390-landscape', width: 844, height: 390, dpr: 1, touch: true },
];

const report = { phase, captures: [] };

await withVerification(async ({ browser, baseUrl }) => {
  for (const layout of layouts) {
    const context = await browser.newContext({
      viewport: { width: layout.width, height: layout.height },
      deviceScaleFactor: layout.dpr,
      isMobile: layout.touch ?? layout.width <= 760,
      hasTouch: layout.touch ?? layout.width <= 760,
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${baseUrl}?audit=1#laboratory`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'live');
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
      await page.evaluate(() => document.fonts.ready);
      await delay(500);
      const measure = () => page.evaluate(() => {
        const rect = (selector) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        };
        const body = document.querySelector('.lab-drawer-body');
        const rail = document.querySelector('.lab-rail');
        return {
          viewport: [innerWidth, innerHeight],
          header: rect('.tour-header'),
          rail: rect('.lab-rail'),
          drawer: rect('#lab-controls-body'),
          guidance: rect('.lab-guidance'),
          actions: rect('.lab-actions'),
          status: rect('.lab-status'),
          drawerScroll: body ? { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, scrollTop: body.scrollTop } : null,
          railScrollHeight: rail?.scrollHeight,
          open: document.querySelector('.lab-studio')?.dataset.open,
          audit: window.matterExperienceAudit,
        };
      });
      await page.screenshot({ path: join(output, `${layout.name}-collapsed.png`), timeout: 60_000 });
      const collapsed = await measure();
      const toggle = page.getByRole('button', { name: 'Controls' });
      if (await toggle.isVisible()) {
        await toggle.click();
        await page.waitForFunction(() => document.querySelector('.lab-studio')?.dataset.open === 'true');
        await delay(600);
        await page.screenshot({ path: join(output, `${layout.name}-expanded.png`), timeout: 60_000 });
        const expanded = await measure();
        // Hide interface chrome without changing layout, so the screenshot shows
        // the complete rendered artwork and not just the unobstructed part.
        await page.evaluate(() => {
          document.querySelectorAll('.tour-header, .lab-rail').forEach((element) => {
            if (element instanceof HTMLElement) element.style.visibility = 'hidden';
          });
        });
        await delay(120);
        const artworkShot = await page.screenshot({ path: join(output, `${layout.name}-artwork.png`), timeout: 60_000 });
        expanded.artwork = artworkBounds(artworkShot, layout.dpr);
        report.captures.push({ name: layout.name, collapsed, expanded, errors });
      } else {
        // No drawer toggle (short landscape): hide chrome and measure the
        // artwork against the rail's right edge without moving the layout.
        await page.evaluate(() => {
          document.querySelectorAll('.tour-header, .lab-rail').forEach((element) => {
            if (element instanceof HTMLElement) element.style.visibility = 'hidden';
          });
        });
        await delay(120);
        const artworkShot = await page.screenshot({ path: join(output, `${layout.name}-artwork.png`), timeout: 60_000 });
        const artwork = artworkBounds(artworkShot, layout.dpr);
        report.captures.push({ name: layout.name, collapsed, expanded: null, artwork, errors });
      }
      console.log(layout.name, JSON.stringify({ collapsed: { rail: collapsed.rail, header: collapsed.header }, expanded: report.captures.at(-1).expanded ? { rail: report.captures.at(-1).expanded.rail, drawerScroll: report.captures.at(-1).expanded.drawerScroll } : null }));
    } finally {
      await context.close();
    }
  }
}, { timeoutMs: 180_000 });

await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('wrote', join(output, 'report.json'));
