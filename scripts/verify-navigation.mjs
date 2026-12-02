/**
 * MAT-ACC-005B navigation regressions.
 *
 * Covers the two P1 release blockers:
 *  - encoded / malformed / reserved URL fragments must never be used as CSS
 *    selectors, must never empty the React root, and must still navigate when
 *    they decode to an allowlisted section;
 *  - the Laboratory skip link must stay inside the Laboratory, open the mobile
 *    drawer and move focus to a mounted control, using real keyboard input.
 *
 * Runs against the production build through the managed one-tab browser and
 * the shared render lease, like the experience and laboratory suites.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withVerification } from './verification.mjs';

const phase = process.argv[2] ?? 'navigation';
const output = process.env.MATTER_EVIDENCE_ROOT
  ? join(process.env.MATTER_EVIDENCE_ROOT, phase)
  : join('evaluation', 'mat-acc-005d', phase);
await mkdir(output, { recursive: true });

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Same artifact identity as the Experience and Laboratory suites: index.html
// plus every emitted asset under dist/assets.
const files = ['index.html', ...(await readdir('dist/assets')).sort().map((name) => 'assets/' + name)];
const artifacts = await Promise.all(files.map(async (file) => {
  const bytes = await readFile(join('dist', file));
  return { file, bytes: bytes.length, sha256: digest(bytes) };
}));

const report = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  changes: execFileSync('git', ['--no-optional-locks', 'status', '--porcelain', '--', 'src', 'prototype/accretion-lab', 'scripts'], { encoding: 'utf8' }).trim(),
  artifacts,
  cases: [],
  skipLink: [],
  history: [],
};

const fragments = [
  { name: 'plain chapter', hash: '#chapter-02', view: 'experience', chapter: '2', scrolled: true },
  { name: 'encoded chapter', hash: '#%63hapter-02', view: 'experience', chapter: '2', scrolled: true },
  { name: 'encoded hyphen', hash: '#chapter%2D03', view: 'experience', chapter: '3', scrolled: true },
  { name: 'malformed trailing percent', hash: '#chapter-02%', view: 'experience', chapter: '0', scrolled: false },
  { name: 'malformed bare percent', hash: '#100%', view: 'experience', chapter: '0', scrolled: false },
  { name: 'malformed utf8', hash: '#%E0%A4%A', view: 'experience', chapter: '0', scrolled: false },
  { name: 'reserved bracket', hash: '#chapter-02]', view: 'experience', chapter: '0', scrolled: false },
  { name: 'reserved attribute selector', hash: '#chapter-02[data-x]', view: 'experience', chapter: '0', scrolled: false },
  { name: 'empty fragment', hash: '#', view: 'experience', chapter: '0', scrolled: false },
  { name: 'unknown fragment', hash: '#no-such-section', view: 'experience', chapter: '0', scrolled: false },
  { name: 'direct laboratory', hash: '#laboratory', view: 'laboratory', chapter: '5', scrolled: false },
  { name: 'encoded laboratory', hash: '#%6Caboratory', view: 'laboratory', chapter: '5', scrolled: false },
  { name: 'inherited constructor', hash: '#constructor', view: 'experience', chapter: '0', scrolled: false },
  { name: 'inherited proto', hash: '#__proto__', view: 'experience', chapter: '0', scrolled: false },
  { name: 'inherited prototype', hash: '#prototype', view: 'experience', chapter: '0', scrolled: false },
  { name: 'inherited toString', hash: '#toString', view: 'experience', chapter: '0', scrolled: false },
  { name: 'encoded inherited constructor', hash: '#%63onstructor', view: 'experience', chapter: '0', scrolled: false },
  { name: 'encoded inherited proto', hash: '#__pr%6Fto__', view: 'experience', chapter: '0', scrolled: false },
  { name: 'encoded inherited prototype', hash: '#pro%74otype', view: 'experience', chapter: '0', scrolled: false },
  { name: 'encoded inherited toString', hash: '#to%53tring', view: 'experience', chapter: '0', scrolled: false },
];

function listen(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

async function state(page) {
  return page.evaluate(() => ({
    rootChildren: document.getElementById('root')?.childElementCount ?? -1,
    mounted: Boolean(document.querySelector('.experience')),
    view: document.querySelector('.experience')?.getAttribute('data-view') ?? null,
    chapter: document.querySelector('.experience')?.getAttribute('data-chapter') ?? null,
    render: document.querySelector('.experience')?.getAttribute('data-render') ?? null,
    hash: location.hash,
    scrollY: Math.round(scrollY),
    activeId: document.activeElement?.id ?? '',
    headingMounted: Boolean(document.getElementById('lab-studio-title')),
    hashLength: history.length,
  }));
}

async function waitForExperience(page) {
  await page.waitForFunction(() => Boolean(document.querySelector('.experience')));
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render !== 'pending');
}

async function focusSkipLink(page) {
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
  await page.waitForFunction(() => document.activeElement?.id === 'lab-studio-title');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await page.keyboard.press('Shift+Tab');
    if (await page.evaluate(() => document.activeElement?.classList.contains('tour-skip') ?? false)) {
      return page.evaluate(() => ({
        text: document.activeElement?.textContent?.trim() ?? '',
        href: document.activeElement?.getAttribute('href') ?? '',
        visible: (() => {
          const rect = document.activeElement?.getBoundingClientRect();
          return Boolean(rect && rect.width > 0 && rect.height > 0 && rect.top >= -1);
        })(),
      }));
    }
  }
  throw new Error('Skip link was not reachable with Shift+Tab.');
}

await withVerification(async ({ browser, baseUrl, browserLabel }) => {
  report.browser = { engine: browserLabel, version: browser.version() };
  // Prove the served build is the same artifact set fingerprinted from dist.
  await Promise.all(artifacts.map(async (artifact) => {
    const response = await fetch(baseUrl + artifact.file);
    assert(response.ok, `${artifact.file} is not served`);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), artifact.sha256, `${artifact.file} differs from dist`);
  }));

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    const errors = listen(page);

    // 1. Direct initial loads, each a fresh document.
    for (const [index, test] of fragments.entries()) {
      errors.length = 0;
      await page.goto(`${baseUrl}?case=${index}${test.hash}`, { waitUntil: 'domcontentloaded' });
      await waitForExperience(page);
      await page.waitForFunction((expected) => document.querySelector('.experience')?.dataset.view === expected, test.view);
      if (test.view === 'laboratory') {
        await page.waitForFunction(() => document.activeElement?.id === 'lab-studio-title');
      }
      await page.waitForTimeout(250);
      const result = await state(page);
      assert.equal(result.rootChildren, 1, `${test.name}: React root is empty`);
      assert.equal(result.mounted, true, `${test.name}: experience is not mounted`);
      assert.equal(result.view, test.view, `${test.name}: wrong view`);
      if (test.view === 'experience') {
        await page.waitForFunction((expected) => document.querySelector('.experience')?.dataset.chapter === expected, test.chapter);
        if (test.scrolled) assert((await state(page)).scrollY > 0, `${test.name}: did not scroll to the section`);
        else assert.equal((await state(page)).scrollY, 0, `${test.name}: unexpected scroll`);
      }
      assert.deepEqual(errors, [], `${test.name}: page errors`);
      report.cases.push({ ...test, ...result });
    }

    // 2. Subsequent hash changes in one document.
    errors.length = 0;
    await page.goto(`${baseUrl}?case=hash-changes#chapter-01`, { waitUntil: 'domcontentloaded' });
    await waitForExperience(page);
    await page.evaluate(() => { location.hash = '#%63hapter-03'; });
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.chapter === '3');
    await page.evaluate(() => { location.hash = '#chapter-03%'; });
    await page.waitForTimeout(300);
    let after = await state(page);
    assert.equal(after.mounted, true);
    assert.equal(after.rootChildren, 1);
    assert.equal(after.view, 'experience');
    await page.evaluate(() => { location.hash = '#laboratory'; });
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    // A legacy laboratory heading fragment must not unmount the Laboratory.
    await page.evaluate(() => { location.hash = '#lab-studio-title'; });
    await page.waitForTimeout(300);
    after = await state(page);
    assert.equal(after.view, 'laboratory');
    assert.equal(after.headingMounted, true);
    assert.equal(after.hash, '#lab-studio-title');
    assert.deepEqual(errors, [], 'hash changes: page errors');
    report.cases.push({ name: 'subsequent hash changes', ...after });

    // 3. Browser Back and Forward across the Laboratory boundary.
    errors.length = 0;
    await page.goto(`${baseUrl}?case=history#chapter-02`, { waitUntil: 'domcontentloaded' });
    await waitForExperience(page);
    await page.getByRole('link', { name: 'Laboratory', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    assert.equal((await state(page)).hash, '#laboratory');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
    let historyState = await state(page);
    assert.equal(historyState.hash, '#chapter-02');
    assert.equal(historyState.headingMounted, false);
    await page.goForward();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    historyState = await state(page);
    assert.equal(historyState.hash, '#laboratory');
    assert.deepEqual(errors, [], 'history: page errors');
    report.history.push({ cycles: 1, hash: historyState.hash, view: historyState.view });

    // 4. Real keyboard activation of the Laboratory skip link (desktop).
    errors.length = 0;
    await page.goto(`${baseUrl}?case=skip-desktop#laboratory`, { waitUntil: 'domcontentloaded' });
    await waitForExperience(page);
    await page.locator('canvas').evaluate((node) => { window.__skipCanvas = node; });
    const link = await focusSkipLink(page);
    assert.match(link.text, /Skip to laboratory controls/);
    assert.equal(link.href, '#lab-controls-body');
    assert.equal(link.visible, true, 'skip link does not show a visible focus state');
    const before = await state(page);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'lab-density');
    const afterSkip = await state(page);
    assert.equal(afterSkip.view, 'laboratory', 'skip link left the Laboratory');
    assert.equal(afterSkip.hash, before.hash, 'skip link changed the hash');
    assert.equal(afterSkip.hashLength, before.hashLength, 'skip link added a history entry');
    assert.equal(afterSkip.headingMounted, true, 'skip target was unmounted');
    assert.equal(afterSkip.activeId, 'lab-density');
    assert(await page.locator('#lab-density').isVisible());
    assert(await page.locator('canvas').evaluate((node) => node === window.__skipCanvas), 'renderer was recreated');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.id === 'lab-field-strength');
    assert.deepEqual(errors, [], 'skip link: page errors');

    // Complete focus lifecycle: skip link -> leave -> normal re-entry.
    await page.getByRole('link', { name: 'Experience' }).click();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
    await page.getByRole('link', { name: 'Laboratory', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    await page.waitForFunction(() => document.activeElement?.id === 'lab-studio-title');
    const desktopReentry = await state(page);
    assert.equal(desktopReentry.activeId, 'lab-studio-title', 'normal re-entry focused a control');
    const desktopAgain = await focusSkipLink(page);
    assert.match(desktopAgain.text, /Skip to laboratory controls/);
    const desktopHashBefore = await page.evaluate(() => location.hash);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'lab-density');
    assert.equal(await page.evaluate(() => location.hash), desktopHashBefore, 'second skip activation changed the hash');
    assert.equal((await state(page)).view, 'laboratory');
    report.skipLink.push({ viewport: 'desktop', link, before, after: afterSkip });
    report.focusLifecycle = {
      desktop: {
        afterSkip: afterSkip.activeId,
        reentryFocus: desktopReentry.activeId,
        secondSkip: (await state(page)).activeId,
      },
    };

    // 5. The experience skip link still works.
    errors.length = 0;
    await page.goto(`${baseUrl}?case=skip-experience`, { waitUntil: 'domcontentloaded' });
    await waitForExperience(page);
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.activeElement?.classList.contains('tour-skip') ?? false));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#chapter-01'
      && document.querySelector('.experience')?.dataset.chapter === '1');
    assert.equal((await state(page)).view, 'experience');
    assert.deepEqual(errors, [], 'experience skip link: page errors');
    report.cases.push({ name: 'experience skip link', ...(await state(page)) });
  } finally {
    await context.close();
  }

  // 6. The same laboratory skip link on a collapsed mobile control drawer.
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  try {
    const mobilePage = await mobile.newPage();
    const mobileErrors = listen(mobilePage);
    await mobilePage.goto(`${baseUrl}?case=skip-mobile#laboratory`, { waitUntil: 'domcontentloaded' });
    await waitForExperience(mobilePage);
    assert.equal(await mobilePage.locator('.lab-studio').getAttribute('data-open'), 'false');
    assert.equal(await mobilePage.locator('#lab-controls-body').isVisible(), false);
    const mobileLink = await focusSkipLink(mobilePage);
    assert.match(mobileLink.text, /Skip to laboratory controls/);
    const mobileBefore = await state(mobilePage);
    await mobilePage.keyboard.press('Enter');
    await mobilePage.waitForFunction(() => document.activeElement?.id === 'lab-density');
    const mobileAfter = await state(mobilePage);
    assert.equal(mobileAfter.view, 'laboratory');
    assert.equal(mobileAfter.hash, mobileBefore.hash);
    assert.equal(mobileAfter.hashLength, mobileBefore.hashLength);
    assert.equal(await mobilePage.locator('.lab-studio').getAttribute('data-open'), 'true', 'drawer did not open');
    assert(await mobilePage.locator('#lab-density').isVisible());
    assert(await mobilePage.locator('#lab-density').evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    }), 'focused control is outside the viewport');
    assert.deepEqual(mobileErrors, [], 'mobile skip link: page errors');
    report.skipLink.push({ viewport: 'mobile', link: mobileLink, before: mobileBefore, after: mobileAfter });

    // Complete lifecycle on the mobile drawer: skip -> leave -> normal entry.
    await mobilePage.getByRole('button', { name: 'Return to experience' }).click();
    await mobilePage.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'experience');
    await mobilePage.getByRole('link', { name: 'Laboratory', exact: true }).click();
    await mobilePage.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    await mobilePage.waitForFunction(() => document.activeElement?.id === 'lab-studio-title');
    assert.equal(await mobilePage.locator('.lab-studio').getAttribute('data-open'), 'false', 'drawer inherited the previous open state');
    assert.equal(await mobilePage.locator('#lab-controls-body').isVisible(), false, 'controls stayed visible after normal entry');
    const mobileReentry = await state(mobilePage);
    assert.equal(mobileReentry.activeId, 'lab-studio-title', 'normal re-entry focused a control');
    const mobileAgain = await focusSkipLink(mobilePage);
    assert.match(mobileAgain.text, /Skip to laboratory controls/);
    const mobileHashBefore = await mobilePage.evaluate(() => location.hash);
    await mobilePage.keyboard.press('Enter');
    await mobilePage.waitForFunction(() => document.activeElement?.id === 'lab-density');
    assert.equal(await mobilePage.locator('.lab-studio').getAttribute('data-open'), 'true', 'second skip did not open the drawer');
    assert.equal(await mobilePage.evaluate(() => location.hash), mobileHashBefore, 'second mobile skip changed the hash');
    assert.deepEqual(mobileErrors, [], 'mobile focus lifecycle: page errors');
    report.focusLifecycle.mobile = {
      afterFirstSkip: mobileAfter.activeId,
      drawerAfterNormalEntry: 'closed',
      reentryFocus: mobileReentry.activeId,
      secondSkip: (await state(mobilePage)).activeId,
      drawerAfterSecondSkip: 'open',
    };
  } finally {
    await mobile.close();
  }
}, { timeoutMs: 240_000 });

report.ok = true;
await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Navigation verification complete:', join(output, 'report.json'));
