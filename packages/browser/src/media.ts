// Videos and sound files that do not play (page pass, full pages). Whether a Chromium decodes
// H.264 and AAC depends on how it was built (a licence matter; Playwright's build says it does,
// others do not), so only what holds in every browser is judged:
// - the file's address: missing (HTTP 4xx/5xx), or answering with a web page instead of the file
//   (a site that sends its index.html for every unknown address) — asked twice;
// - an open format (WebM, Ogg, MP3, WAV, FLAC) the browser says it plays that still fails to load
//   — loaded twice; MP4, MOV and AAC playback is not judged;
// - a video set to play by itself that is not muted: Chrome, Safari and Firefox start one only
//   when it is muted (until the visitor has used the site) — read from the element's muted
//   property, as React sets it (a muted attribute is often missing from React's markup).
// Streams (blob: addresses from a player library) are not judged. Reads only. AI-free.

import type { Page } from 'playwright';
import { isPrivateOrReservedHost } from '@proov/safety';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

interface MediaElement {
  i: number;
  kind: 'video' | 'audio';
  name: string;
  src: string;
  type: string;
  /** What this browser says about the format: '' (cannot), 'maybe' or 'probably'. */
  canPlay: string;
  autoplay: boolean;
  muted: boolean;
}

/** The page's own video and audio elements (at most 10), each marked data-proov-media. */
const findMedia = inPage((): MediaElement[] => {
  const EXT: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', ogg: 'audio/ogg', oga: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', mov: 'video/quicktime', opus: 'audio/ogg; codecs=opus' };
  const out: MediaElement[] = [];
  for (const el of Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[]) {
    const source = el.getAttribute('src') ? null : (el.querySelector('source[src]') as HTMLSourceElement | null);
    const raw = el.getAttribute('src') ?? source?.getAttribute('src') ?? '';
    if (!raw || /^(blob|data|mediastream):/i.test(raw)) continue;
    const src = new URL(raw, location.href).href;
    const ext = (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(new URL(src).pathname)?.[1] ?? '').toLowerCase();
    const type = source?.type || EXT[ext] || '';
    el.setAttribute('data-proov-media', String(out.length));
    const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
    out.push({ i: out.length, kind: el.tagName === 'AUDIO' ? 'audio' : 'video', name, src, type, canPlay: type ? el.canPlayType(type) : '', autoplay: el.autoplay, muted: el.muted || el.defaultMuted });
    if (out.length >= 10) break;
  }
  return out;
});

/** Loads one element's metadata (it may be set not to preload): its error code, or 0 when it loaded. */
const loadOnce = inPage(
  (i: number) =>
    new Promise<number>((resolve) => {
      const el = document.querySelector(`[data-proov-media="${i}"]`) as HTMLMediaElement | null;
      if (!el) return resolve(-1);
      const done = (code: number) => {
        clearTimeout(timer);
        resolve(code);
      };
      const timer = setTimeout(() => done(-1), 8000);
      el.addEventListener('loadedmetadata', () => done(0), { once: true });
      el.addEventListener('error', () => done(el.error?.code ?? -1), { once: true });
      // A <source> child reports its failure on itself, not on the element.
      el.querySelector('source')?.addEventListener('error', () => done(el.error?.code ?? 4), { once: true });
      el.preload = 'metadata';
      el.load();
    }),
);

const ERROR_MEANING: Record<number, string> = {
  2: 'a network error while loading it',
  3: 'the file is damaged (it could not be decoded)',
  4: 'the address or the format is not supported',
};

/** The file's address as a browser would fetch it: its HTTP status and type, or null. */
async function askFile(page: Page, src: string, allowPrivate: boolean): Promise<{ status: number; type: string } | null> {
  try {
    const u = new URL(src);
    if (!/^https?:$/.test(u.protocol) || (!allowPrivate && isPrivateOrReservedHost(u.hostname))) return null;
    const res = await page.request.get(src, { headers: { range: 'bytes=0-1023' }, timeout: 10_000, maxRedirects: 5, failOnStatusCode: false });
    return { status: res.status(), type: (res.headers()['content-type'] ?? '').split(';')[0]!.trim().toLowerCase() };
  } catch {
    return null;
  }
}

/** Formats every Chromium build plays the same way (no licensed codecs). */
const OPEN_FORMAT = /^(video\/webm|video\/ogg|audio\/ogg|audio\/webm|audio\/mpeg|audio\/wav|audio\/x-wav|audio\/flac)\b/;

const what = (m: MediaElement) => (m.kind === 'audio' ? 'sound file' : 'video');

/** The page's videos and sound files: missing, a web page instead of the file, or a supported
 *  format that does not load; and videos set to play by themselves that are not muted. */
/** What the page's videos and sound files did, and how many of them were looked at (`checked`: none means not tested). */
export async function checkMedia(page: Page, opts: { allowPrivate?: boolean } = {}): Promise<{ candidates: DetectorCandidate[]; checked: number }> {
  const out: DetectorCandidate[] = [];
  const media = await page.evaluate(findMedia);
  let checked = 0;
  for (const m of media) {
    const base = { detector: 'media', category: 'functional' as const, oracle: 'purpose' as const, locator: m.name };
    const broken = (why: string, reproductions: number, deterministic: boolean) =>
      out.push({
        ...base,
        ruleId: 'media-wont-play',
        severity: 'S2',
        deterministic,
        reproductions,
        title: m.kind === 'audio' ? 'A sound file does not play' : 'A video does not play',
        detail: `The page's ${what(m)} (${m.name}) uses ${m.src}: ${why}.`,
      });
    const file = await askFile(page, m.src, !!opts.allowPrivate);
    // Only a file whose address answered was looked at; one Proov could not ask is not checked.
    if (file) checked++;
    if (file && (file.status >= 400 || file.type === 'text/html')) {
      const again = await askFile(page, m.src, !!opts.allowPrivate);
      const same = !!again && again.status === file.status && again.type === file.type;
      broken(file.status >= 400 ? `the address answers HTTP ${file.status}` : `the address answers with a web page (text/html, HTTP ${file.status}), not the ${what(m)}`, same ? 2 : 1, true);
      continue;
    }
    // An open format this browser plays that still fails is broken everywhere; MP4 / AAC playback
    // depends on the build, and is not judged.
    if (m.canPlay && OPEN_FORMAT.test(m.type)) {
      const first = await page.evaluate(loadOnce, m.i);
      if (first > 0) {
        const second = await page.evaluate(loadOnce, m.i);
        broken(`the browser could not play it — error ${first}: ${ERROR_MEANING[first] ?? 'unknown'} (it says it plays ${m.type})`, second === first ? 2 : 1, false);
        continue;
      }
    }
    if (m.kind === 'video' && m.autoplay && !m.muted) {
      out.push({
        ...base,
        ruleId: 'media-autoplay-not-muted',
        severity: 'S4',
        deterministic: true,
        observation: true,
        title: 'A video set to play by itself is not muted, so browsers do not start it',
        detail: `${m.name} has autoplay but is not muted. Chrome, Safari and Firefox start a video by itself only when it is muted, until the visitor has used the site; add muted (and playsinline for iPhones).`,
      });
    }
  }
  return { candidates: out, checked };
}
