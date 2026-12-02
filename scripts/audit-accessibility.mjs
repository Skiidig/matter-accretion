import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { withVerification } from './verification.mjs';

const output = join('evaluation', 'mat-acc-005');
await mkdir(output, { recursive: true });

const report = {
  method: 'computed styles, DOM geometry and keyboard traversal in the managed preview',
  desktop: null,
  mobile: null,
  reducedMotion: null,
  fallback: null,
  checks: {},
};

const contrast = `(() => {
  const parse = (value) => {
    const match = value.match(/rgba?\\(([^)]+)\\)/);
    if (!match) return null;
    const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const background = { r: 8, g: 9, b: 9 };
  const ratio = (foreground) => {
    const fg = parse(foreground);
    if (!fg) return null;
    const composited = {
      r: fg.r * fg.a + background.r * (1 - fg.a),
      g: fg.g * fg.a + background.g * (1 - fg.a),
      b: fg.b * fg.a + background.b * (1 - fg.a),
    };
    const a = luminance(composited);
    const b = luminance(background);
    return Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2));
  };
  const selectors = [
    ['body', 'body'],
    ['tour-mark', '.tour-mark'],
    ['tour-link', '.tour-links a'],
    ['lab-heading', '.lab-rail h1'],
    ['lab-guidance', '.lab-guidance'],
    ['lab-label', '.lab-control label'],
    ['lab-value', '.lab-control__value'],
    ['lab-action', '.lab-action'],
    ['lab-status', '.lab-status'],
    ['lab-return', '.lab-return--desktop'],
  ];
  return selectors.flatMap(([name, selector]) => {
    const node = document.querySelector(selector);
    if (!node) return [];
    const style = getComputedStyle(node);
    return [{
      name,
      color: style.color,
      fontSize: style.fontSize,
      ratio: ratio(style.color),
    }];
  });
})()`;

async function dom(page) {
  return page.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height };
    };
    const visibleMain = [...document.querySelectorAll('main')].find((node) => {
      const style = getComputedStyle(node);
      return style.display !== 'none' && style.visibility !== 'hidden' && node.getBoundingClientRect().height > 0;
    });
    return {
      title: document.title,
      h1: [...document.querySelectorAll('h1')].filter((node) => {
        const style = getComputedStyle(node);
        return style.display !== 'none' && style.visibility !== 'hidden' && node.getBoundingClientRect().height > 0;
      }).map((node) => node.textContent?.trim()),
      visibleMain: visibleMain ? { id: visibleMain.id, label: visibleMain.getAttribute('aria-labelledby') } : null,
      header: rect('header'),
      rail: rect('.lab-rail'),
      canvas: {
        ariaHidden: document.querySelector('canvas')?.getAttribute('aria-hidden'),
        mainHidden: document.querySelector('.tour-main')?.hasAttribute('hidden') ?? null,
      },
      skip: document.querySelector('.tour-skip')?.textContent?.trim(),
      toggle: document.querySelector('.lab-drawer-toggle')
        ? {
            expanded: document.querySelector('.lab-drawer-toggle').getAttribute('aria-expanded'),
            controls: document.querySelector('.lab-drawer-toggle').getAttribute('aria-controls'),
            height: rect('.lab-drawer-toggle')?.height,
          }
        : null,
      sliders: [...document.querySelectorAll('.lab-control input[type="range"]')].map((input) => ({
        id: input.id,
        label: document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim(),
        valueText: input.getAttribute('aria-valuetext'),
        height: input.getBoundingClientRect().height,
        width: input.getBoundingClientRect().width,
        disabled: input.disabled,
      })),
      actions: [...document.querySelectorAll('.lab-actions button, .lab-return--desktop, .lab-return--drawer')].map((button) => ({
        text: button.textContent?.trim(),
        height: button.getBoundingClientRect().height,
        width: button.getBoundingClientRect().width,
        disabled: button.disabled ?? false,
        visible: button.getBoundingClientRect().height > 0,
      })),
      groups: [...document.querySelectorAll('.lab-controls, .lab-actions')].map((group) => group.getAttribute('aria-label')),
      status: {
        role: document.querySelector('.lab-status')?.getAttribute('role'),
        live: document.querySelector('.lab-status')?.getAttribute('aria-live'),
      },
      overflow: {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
      },
      drawer: (() => {
        const body = document.querySelector('.lab-drawer-body');
        if (!body) return null;
        return { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, overflowY: getComputedStyle(body).overflowY };
      })(),
      railScroll: (() => {
        const rail = document.querySelector('.lab-rail');
        if (!rail) return null;
        return { clientHeight: rail.clientHeight, scrollHeight: rail.scrollHeight, overflowY: getComputedStyle(rail).overflowY };
      })(),
    };
  });
}

async function load(page, baseUrl, hash = '') {
  await page.goto(`${baseUrl}?audit=1${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'live');
  await page.evaluate(() => document.fonts.ready);
}

async function auditTouchViewport(browser, baseUrl, config) {
  const context = await browser.newContext({
    viewport: { width: config.width, height: config.height },
    deviceScaleFactor: config.dpr,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await load(page, baseUrl, '#laboratory');
    await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
    const toggle = page.getByRole('button', { name: 'Controls' });
    const hasToggle = await toggle.isVisible();
    if (hasToggle) {
      await toggle.click();
      await page.waitForFunction(() => document.querySelector('.lab-studio')?.dataset.open === 'true');
    }
    const structure = await dom(page);
    const order = [];
    if (hasToggle) await page.getByRole('button', { name: 'Hide controls' }).focus();
    else await page.getByRole('slider', { name: 'Density' }).focus();
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => {
        const active = document.activeElement;
        return {
          tag: active?.tagName,
          id: active?.id,
          text: active?.textContent?.trim().slice(0, 32),
          name: active?.getAttribute('aria-label'),
        };
      }));
    }
    const reachable = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll(
        '.lab-control input[type="range"], .lab-actions button, .lab-return--drawer, .lab-return--desktop',
      )].filter((node) => node.getClientRects().length > 0);
      return nodes.map((node) => {
        node.focus();
        const box = node.getBoundingClientRect();
        const top = Math.max(0, box.top);
        const bottom = Math.min(innerHeight, box.bottom);
        const x = box.left + box.width / 2;
        const y = (top + bottom) / 2;
        const hit = document.elementFromPoint(x, y);
        return {
          id: node.id || node.textContent?.trim(),
          top: box.top,
          bottom: box.bottom,
          visible: bottom > top,
          hit: hit === node || node.contains(hit),
        };
      });
    });
    const overflow = structure.overflow.scrollWidth <= structure.overflow.innerWidth;
    const targets = [...structure.sliders, ...structure.actions.filter((action) => action.visible)];
    const checks = {
      drawer: !hasToggle || (structure.toggle.expanded === 'true' && structure.toggle.controls === 'lab-controls-body'),
      targets: targets.every((target) => target.height >= 44 && target.width >= 44),
      reachable: reachable.every((item) => item.visible && item.hit),
      tabOrder: order.some((item) => item.id?.startsWith('lab-'))
        && order.some((item) => item.text?.includes('Pause'))
        && order.some((item) => item.text?.includes('Export PNG')),
      noOverflow: overflow,
      nativeScroll: structure.drawer?.overflowY === 'auto' || structure.drawer?.overflowY === 'scroll'
        || structure.railScroll?.overflowY === 'auto' || structure.railScroll?.overflowY === 'scroll',
      noErrors: errors.length === 0,
    };
    report[config.name] = { structure, order, reachable, errors, overflow, targets };
    assert(checks.drawer, `${config.name}: drawer state is not announced`);
    assert(checks.targets, `${config.name}: target below 44 px: ${JSON.stringify(targets.filter((target) => target.height < 44 || target.width < 44))}`);
    assert(checks.reachable, `${config.name}: a laboratory control is not reachable: ${JSON.stringify(reachable.filter((item) => !item.visible || !item.hit))}`);
    assert(checks.noOverflow, `${config.name}: page overflows horizontally`);
    assert(checks.noErrors, errors.join('; '));
    return checks;
  } finally {
    await context.close();
  }
}

await withVerification(async ({ browser, baseUrl }) => {
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await load(page, baseUrl, '#laboratory');
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.view === 'laboratory');
      const styles = await page.evaluate(contrast);
      const structure = await dom(page);
      await page.getByRole('link', { name: 'MATTER, opening' }).focus();
      const skip = await page.locator('.tour-skip').evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          top: node.getBoundingClientRect().top,
        };
      });
      await page.getByRole('button', { name: 'Pause' }).focus();
      const actionFocus = await page.getByRole('button', { name: 'Pause' }).evaluate((node) => {
        const style = getComputedStyle(node);
        return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, matches: node === document.activeElement };
      });
      await page.getByRole('slider', { name: 'Density' }).focus();
      const sliderFocus = await page.getByRole('slider', { name: 'Density' }).evaluate((node) => {
        const style = getComputedStyle(node);
        return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, matches: node === document.activeElement };
      });
      report.desktop = { styles, structure, skip, actionFocus, sliderFocus, errors };
      report.checks.desktopTextContrast = styles.every((entry) => entry.ratio === null || entry.ratio >= 4.5);
      report.checks.desktopHeadings = structure.h1.length === 1 && structure.h1[0] === 'Laboratory';
      report.checks.desktopLandmark = structure.visibleMain?.id === 'laboratory';
      report.checks.desktopCanvasHidden = structure.canvas.ariaHidden === 'true' && structure.canvas.mainHidden === true;
      report.checks.desktopFocusVisible = actionFocus.outlineStyle !== 'none' && sliderFocus.outlineStyle !== 'none';
      report.checks.desktopSliderLabels = structure.sliders.every((slider) => slider.label && slider.valueText);
      report.checks.desktopTargets = structure.sliders.every((target) => target.height >= 36 && target.width >= 44)
        && structure.actions.filter((action) => action.visible).every((target) => target.height >= 44 && target.width >= 44);
      report.checks.desktopStatus = structure.status.role === 'status' && structure.status.live === 'polite';
      report.checks.desktopNoErrors = errors.length === 0;
      assert(report.checks.desktopTextContrast, 'Desktop text contrast below 4.5:1');
      assert(report.checks.desktopHeadings && report.checks.desktopLandmark, 'Desktop landmark or heading missing');
      assert(report.checks.desktopFocusVisible, 'Desktop focus ring missing');
      assert(report.checks.desktopSliderLabels, 'Desktop slider label or value text missing');
      assert(report.checks.desktopTargets, 'Desktop target below 44 px: ' + JSON.stringify([...structure.sliders, ...structure.actions.filter((action) => action.visible)].filter((target) => target.height < 44 || target.width < 44)));
      assert(report.checks.desktopNoErrors, errors.join('; '));
    } finally {
      await context.close();
    }
  }

  {
    const checks390 = await auditTouchViewport(browser, baseUrl, { name: 'mobile390', width: 390, height: 844, dpr: 2 });
    Object.assign(report.checks, {
      mobileDrawer: checks390.drawer,
      mobileTargets: checks390.targets,
      mobileReachable: checks390.reachable,
      mobileTabOrder: checks390.tabOrder,
      mobileNoOverflow: checks390.noOverflow,
      mobileNativeScroll: checks390.nativeScroll,
      mobileNoErrors: checks390.noErrors,
    });
  }

  {
    const checks320 = await auditTouchViewport(browser, baseUrl, { name: 'mobile320', width: 320, height: 568, dpr: 2 });
    Object.assign(report.checks, {
      shortTargets: checks320.targets,
      shortReachable: checks320.reachable,
      shortTabOrder: checks320.tabOrder,
      shortNoOverflow: checks320.noOverflow,
      shortNativeScroll: checks320.nativeScroll,
      shortNoErrors: checks320.noErrors,
    });
  }

  {
    const checksLandscape = await auditTouchViewport(browser, baseUrl, { name: 'landscape', width: 844, height: 390, dpr: 1 });
    Object.assign(report.checks, {
      landscapeTargets: checksLandscape.targets,
      landscapeReachable: checksLandscape.reachable,
      landscapeTabOrder: checksLandscape.tabOrder,
      landscapeNoOverflow: checksLandscape.noOverflow,
      landscapeNativeScroll: checksLandscape.nativeScroll,
      landscapeNoErrors: checksLandscape.noErrors,
    });
  }

  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      await load(page, baseUrl, '#laboratory');
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'live');
      const before = await page.evaluate(() => window.matterExperienceAudit);
      await page.getByRole('slider', { name: 'Density' }).fill('70');
      await page.waitForFunction(() => window.matterExperienceAudit?.labControls?.density === 70);
      const after = await page.evaluate(() => window.matterExperienceAudit);
      report.reducedMotion = {
        time: after.time,
        paused: after.paused,
        densityBefore: before.labControls?.density,
        densityAfter: after.labControls?.density,
        animating: after.animating,
      };
      report.checks.reducedMotionStatic = after.time === 0 && after.paused === true;
      report.checks.reducedMotionUsable = after.labControls?.density === 70 && after.animating === false;
      assert(report.checks.reducedMotionStatic, 'Reduced motion did not freeze the field');
      assert(report.checks.reducedMotionUsable, 'Reduced motion left the Laboratory unusable');
    } finally {
      await context.close();
    }
  }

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
      await page.goto(`${baseUrl}?audit=1#laboratory`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('.experience')?.dataset.render === 'fallback');
      const fallback = await page.evaluate(() => ({
        message: document.querySelector('.tour-fallback')?.textContent?.trim(),
        role: document.querySelector('.tour-fallback')?.getAttribute('role'),
        poster: (() => {
          const image = document.querySelector('.tour-poster');
          return image ? { complete: image.complete, naturalWidth: image.naturalWidth } : null;
        })(),
        exportDisabled: document.querySelector('.lab-action--primary')?.disabled,
        slidersDisabled: [...document.querySelectorAll('.lab-control input[type="range"]')].every((input) => input.disabled),
        heading: document.querySelector('.lab-rail h1')?.textContent?.trim(),
      }));
      report.fallback = fallback;
      report.checks.fallbackContent = fallback.role === 'status' && Boolean(fallback.message) && fallback.poster?.naturalWidth > 0;
      report.checks.fallbackControls = fallback.exportDisabled === true && fallback.slidersDisabled === true;
      assert(report.checks.fallbackContent, 'Fallback message or poster missing');
      assert(report.checks.fallbackControls, 'Fallback leaves unusable controls enabled');
    } finally {
      await context.close();
    }
  }
}, { timeoutMs: 180_000 });

await writeFile(join(output, 'accessibility-audit.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.checks, null, 2));
console.log('wrote', join(output, 'accessibility-audit.json'));
