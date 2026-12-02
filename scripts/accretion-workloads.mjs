import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export const readAudit = (page) => page.evaluate(() => window.accretionAudit);

export function measure(page, warmup = 30) {
  return page.evaluate((count) => window.accretionMeasure(count), warmup);
}

export async function pressure(page, threshold, dragging) {
  await page.waitForFunction(({ threshold, dragging }) => {
    const force = window.accretionAudit?.pointer;
    return force && force.dragging === dragging && force.amount > threshold;
  }, { threshold, dragging }, { timeout: 10_000 });
}

export async function settled(page) {
  await page.waitForFunction(() => {
    const force = window.accretionAudit?.pointer;
    return force && !force.dragging && force.amount === 0 && force.energy === 0;
  }, undefined, { timeout: 10_000 });
}

export async function hover(page) {
  await page.mouse.move(1186,440);
  await pressure(page,0.022,false);
  await measure(page);
  await page.waitForFunction(() => window.accretionAudit?.measurementFrames >= 380);
  const audit = await readAudit(page);
  assert(audit.pointer.amount > 0.018 && audit.pointer.energy === 0, 'Hover should remain subtle and silver.');
  return audit;
}

export async function drag(page) {
  await page.mouse.move(1010,507);
  await page.mouse.down();
  await page.mouse.move(1162,461,{ steps: 12 });
  await pressure(page,0.19,true);
  await measure(page);
  for (let i=0; i<105; i++) {
    const phase = i*0.069;
    await page.mouse.move(1165+53*Math.sin(phase),471+51*Math.cos(phase));
    await delay(22);
  }
  await page.mouse.move(1188,439,{ steps: 5 });
  await pressure(page,0.14,true);
  const audit = await readAudit(page);
  assert(audit.pointer.energy > 0.4, 'Drag should produce localized active energy.');
  return audit;
}

export async function pointerDemo(page) {
  await page.mouse.move(1186,440);
  await pressure(page,0.02,false);
  await delay(460);
  await page.mouse.move(1000,528);
  await page.mouse.down();
  for (let i=0; i<76; i++) {
    const phase = i/75;
    await page.mouse.move(1000+185*phase,528-93*Math.sin(phase*1.65));
    await delay(24);
  }
  await pressure(page,0.13,true);
  await page.mouse.up();
  const after = await readAudit(page);
  assert(after.pointer.amount > 0.08, 'Release must retain transient deformation.');
  await settled(page);
}

export function setRange(page, id, value) {
  return page.evaluate(({ id, value }) => {
    const input = document.getElementById(id);
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, { id, value });
}

export async function spread(page, sampling = true) {
  await setRange(page,'dispersion',1);
  await page.waitForFunction(() => window.accretionAudit?.dispersion === 1);
  if (sampling) {
    await measure(page);
    await page.waitForFunction(() => window.accretionAudit?.measurementFrames >= 380);
  }
  return readAudit(page);
}

export async function reform(page) {
  await spread(page,false);
  await measure(page,0);
  await setRange(page,'dispersion',0);
  await page.waitForFunction(() => window.accretionAudit?.dispersion < 0.015);
  const timing = await readAudit(page);
  assert(timing.dispersion > 0 && timing.measurementFrames > 40, 'Sample the continuous return.');
  await page.waitForFunction(() => window.accretionAudit?.dispersion === 0);
  return timing;
}

export async function cycleDemo(page, saveFrame) {
  await delay(600);
  await spread(page,false);
  await delay(620);
  await setRange(page,'dispersion',0);
  for (const [index, amount] of [0.74,0.43,0.19,0.06].entries()) {
    await page.waitForFunction((end) => window.accretionAudit?.dispersion <= end,amount);
    await saveFrame(page,'return-0' + (index+1),await readAudit(page));
  }
  await page.waitForFunction(() => window.accretionAudit?.dispersion === 0);
  await saveFrame(page,'return-05',await readAudit(page));
}

export async function verifyControls(page) {
  const canvas = page.locator('canvas');
  const play = page.getByRole('checkbox',{ name: 'Animate' });
  const dispersion = page.getByRole('slider',{ name: 'Dispersion' });
  const reset = page.getByRole('button',{ name: 'Reset' });
  await play.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.accretionAudit?.animating === false);
  const paused = await readAudit(page);
  await dispersion.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(() => window.accretionAudit?.dispersion === 1);
  assert.equal((await readAudit(page)).time,paused.time);
  await reset.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.accretionAudit?.time === 0 && window.accretionAudit?.dispersion === 0);
  assert.equal((await readAudit(page)).pointer.amount,0);
  await play.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.accretionAudit?.animating === true);
  await canvas.evaluate((element) => element.addEventListener('pointerdown', (event) => {
    element.dataset.press = String(event.pointerId);
  }));
  for (const end of ['pointercancel','lostpointercapture','blur']) {
    await setRange(page,'dispersion',0.42);
    await page.waitForFunction(() => window.accretionAudit?.dispersion > 0.20);
    await page.mouse.move(1020,515);
    await page.mouse.down();
    await page.mouse.move(1175,463,{ steps: 13 });
    await pressure(page,0.12,true);
    await canvas.evaluate((element,type) => {
      if (type === 'blur') window.dispatchEvent(new Event(type));
      else if (type === 'lostpointercapture') element.releasePointerCapture(Number(element.dataset.press));
      else element.dispatchEvent(new PointerEvent(type,{ pointerId: Number(element.dataset.press) }));
    },end);
    // Loss of capture is delivered when the input stream advances.
    await page.mouse.move(1179,460);
    await page.mouse.up();
    await page.mouse.move(55,50);
    await settled(page);
  }
  await setRange(page,'dispersion',0);
  await page.waitForFunction(() => window.accretionAudit?.dispersion === 0);
  await page.mouse.move(1030,504);
  await page.mouse.down();
  await page.mouse.move(1165,452,{ steps: 12 });
  await pressure(page,0.12,true);
  await play.focus();
  await page.keyboard.press('Space');
  await page.mouse.up();
  await settled(page);
  await reset.click();
  const final = await readAudit(page);
  assert.equal(final.time,0);
  assert.equal(final.dispersion,0);
  assert.equal(final.pointer.energy,0);
  return 'keyboard, pause, reset, combined drag, cancellation, lost capture, blur, repeat';
}

export async function verifyTouch(page) {
  const client = await page.context().newCDPSession(page);
  const send = (type, x, y) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x,y,id: 1 }],
  });
  try {
    await send('touchStart',1000,505);
    await send('touchMove',1130,506);
    await send('touchMove',1170,504);
    await pressure(page,0.11,true);
    await send('touchCancel');
    await settled(page);
    const action = await page.locator('canvas').evaluate((canvas) => getComputedStyle(canvas).touchAction);
    assert.match(action,/pan-y/);
    return 'touch drag and cancellation, native vertical panning allowed';
  } finally {
    await client.detach();
  }
}
