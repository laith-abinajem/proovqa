// Videos and sound files that do not play — and ones that only look like they might not.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkMedia } from './media.js';
import { BrowserSession } from './session.js';

/** A real, tiny WAV file: a quarter second of silence (8 kHz, 8-bit mono). */
function silentWav(): Buffer {
  const samples = 2000;
  const b = Buffer.alloc(44 + samples, 0x80);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(1, 22); // mono
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples, 40);
  return b;
}

const doc = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const PAGES: Record<string, string> = {
  '/plays': doc('<audio class="jingle" src="/sound.wav" preload="none" controls></audio>'),
  '/missing': doc('<video class="hero" src="/clips/intro.mp4" controls></video>'),
  '/html-instead': doc('<video class="hero"><source src="/clips/promo.webm" type="video/webm"></video>'),
  '/damaged': doc('<audio class="jingle" src="/broken.wav" controls></audio>'),
  '/h264': doc('<video class="hero" src="/clips/real.mp4" controls></video>'),
  '/autoplay-sound': doc('<video class="bg" src="/clips/real.mp4" autoplay loop></video>'),
  '/autoplay-muted': doc('<video class="bg" src="/clips/real.mp4" autoplay muted loop playsinline></video>'),
  // React sets muted as a property: the markup has no muted attribute.
  '/autoplay-react': doc('<video class="bg" src="/clips/real.mp4" autoplay loop></video><script>document.querySelector("video").muted = true</script>'),
  '/stream': doc('<video class="player"></video><script>document.querySelector("video").src = URL.createObjectURL(new MediaSource())</script>'),
};

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  const wav = silentWav();
  server = createServer((req, res) => {
    switch (req.url) {
      case '/sound.wav':
        return res.writeHead(200, { 'content-type': 'audio/wav' }).end(wav);
      case '/broken.wav':
        return res.writeHead(200, { 'content-type': 'audio/wav' }).end(Buffer.from('this is not a sound file at all, just text that pretends'));
      case '/clips/promo.webm':
        // A single-page app's server: every unknown address gets the app's page.
        return res.writeHead(200, { 'content-type': 'text/html' }).end(doc('<div id="app"></div>'));
      case '/clips/real.mp4':
        // Stands in for an MP4: whether it decodes depends on the Chromium build, so it is not judged.
        return res.writeHead(200, { 'content-type': 'video/mp4' }).end(Buffer.alloc(2048));
    }
    const p = PAGES[req.url ?? ''];
    res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(p ?? doc('<h1>Not found</h1>'));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

async function looked(path: string) {
  const ctx = await session.newContext({ allowPrivate: true });
  try {
    const page = await ctx.newPage();
    await page.goto(`${base}${path}`);
    await page.waitForTimeout(300);
    return await checkMedia(page, { allowPrivate: true });
  } finally {
    await ctx.close();
  }
}
const media = async (path: string) => (await looked(path)).candidates;

describe('videos and sound files', () => {
  it('counts a file as looked at once its address answered', async () => {
    expect((await looked('/plays')).checked).toBe(1);
  }, 60_000);

  it('a sound file that plays, an MP4 (its playing is not judged), and a stream are not reported', async () => {
    for (const p of ['/plays', '/h264', '/stream']) expect([p, await media(p)]).toEqual([p, []]);
  }, 60_000);

  it('a missing video and a web page in place of the file: bugs, asked twice', async () => {
    const [missing] = await media('/missing');
    expect(missing).toMatchObject({ ruleId: 'media-wont-play', severity: 'S2', reproductions: 2, locator: 'video.hero', title: 'A video does not play' });
    expect(missing!.detail).toBe(`The page's video (video.hero) uses ${base}/clips/intro.mp4: the address answers HTTP 404.`);
    const [html] = await media('/html-instead');
    expect(html!.detail).toBe(`The page's video (video.hero) uses ${base}/clips/promo.webm: the address answers with a web page (text/html, HTTP 200), not the video.`);
  }, 60_000);

  it('a damaged file in a format the browser plays: a bug, loaded twice', async () => {
    const [c] = await media('/damaged');
    expect(c).toMatchObject({ ruleId: 'media-wont-play', title: 'A sound file does not play', reproductions: 2 });
    expect(c!.detail).toMatch(/the browser could not play it — error [34]: /);
  }, 60_000);

  it('a video set to play by itself with its sound on; muted ones — by attribute or as React sets it — are fine', async () => {
    expect(await media('/autoplay-sound')).toEqual([expect.objectContaining({ ruleId: 'media-autoplay-not-muted', observation: true, locator: 'video.bg' })]);
    expect(await media('/autoplay-muted')).toEqual([]);
    expect(await media('/autoplay-react')).toEqual([]);
  }, 60_000);
});
