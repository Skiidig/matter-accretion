import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Capture the composited page through CDP, then encode in the same managed tab. */
export async function recordExperience(page, output, name, seconds, exercise, { includeFromStart = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let enabled = includeFromStart;
  let origin = performance.now();
  let last = -1000;
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    if (!enabled) return;
    const elapsed = performance.now()-origin;
    if (elapsed-last < 30 || elapsed > seconds*1000) return;
    frames.push({ data, elapsed });
    last = elapsed;
  });

  try {
    await cdp.send('Page.startScreencast',{ format:'jpeg',quality:82,maxWidth:1280,maxHeight:720,everyNthFrame:1 });
    await exercise(() => { if (!enabled) { enabled = true; origin = performance.now(); } });
    await delay(Math.max(0,seconds*1000+25-(performance.now()-origin)));
  } finally {
    await cdp.send('Page.stopScreencast').catch(() => {});
    await cdp.detach();
  }

  assert(frames.length >= 14, 'Not enough composited screenshots for '+name);
  await page.goto('about:blank');
  const encoded = await page.evaluate(async ({ frames, seconds }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    document.body.append(canvas);
    const context = canvas.getContext('2d');
    const strip = new OffscreenCanvas(1440,540);
    const contact = strip.getContext('2d');
    const selected = [0.08,0.23,0.39,0.55,0.72,0.91]
      .map((ratio) => frames.findIndex(({ elapsed }) => elapsed >= ratio*seconds*1000));
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    const mimeType = 'video/webm;codecs=vp8';
    const recorder = new MediaRecorder(stream,{ mimeType,videoBitsPerSecond:7_500_000 });
    const pieces = [];
    recorder.ondataavailable = (event) => pieces.push(event.data);
    const finished = new Promise((resolve,reject) => {
      recorder.onstop = resolve;
      recorder.onerror = (event) => reject(event.error);
    });

    function encode(blob) {
      return new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
    }

    try {
      recorder.start();
      const started = performance.now();
      for (const [i,frame] of frames.entries()) {
        const picture = await createImageBitmap(await fetch('data:image/jpeg;base64,'+frame.data).then((response) => response.blob()));
        const wait = frame.elapsed-(performance.now()-started);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve,wait));
        context.drawImage(picture,0,0,1280,720);
        track.requestFrame();
        const position = selected.indexOf(i);
        if (position >= 0) contact.drawImage(picture,(position%3)*480,Math.floor(position/3)*270,480,270);
        picture.close();
      }
      const tail = seconds*1000-(performance.now()-started);
      if (tail > 0) await new Promise((resolve) => setTimeout(resolve,tail));
      track.requestFrame();
      recorder.stop();
      await finished;
      const clip = new Blob(pieces,{ type:mimeType });
      const url = URL.createObjectURL(clip);
      try {
        const video = document.createElement('video');
        await new Promise((resolve,reject) => {
          const timeout = setTimeout(() => reject(new Error('Could not decode the composited recording.')),5000);
          video.onloadeddata = () => { clearTimeout(timeout); resolve(); };
          video.onerror = () => { clearTimeout(timeout); reject(video.error); };
          video.src = url;
        });
        return {
          clip: await encode(clip),
          strip: await encode(await strip.convertToBlob()),
          size:[video.videoWidth,video.videoHeight],
          selected: selected.map((i) => i >= 0 ? frames[i].elapsed : null),
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    } finally {
      track.stop();
    }
  },{ frames,seconds });

  assert.deepEqual(encoded.size,[1280,720]);
  const clip = Buffer.from(encoded.clip,'base64');
  assert(clip.length > 32_000,'Composited recording is empty.');
  await writeFile(join(output,name+'.webm'),clip);
  await writeFile(join(output,name+'-motion.png'),Buffer.from(encoded.strip,'base64'));
  return { name, seconds, frames: frames.length, size: encoded.size, selectedMs: encoded.selected, bytes: clip.length };
}
