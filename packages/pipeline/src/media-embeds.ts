// Embedded videos that no longer play: a YouTube or Vimeo video the page embeds that was deleted,
// made private, or may not be embedded — the visitor sees "Video unavailable" in its place. The
// video service says so through its public oEmbed address (no key, no login):
//   YouTube  https://www.youtube.com/oembed?url=…  200 plays; 400 / 404 no such video (checked
//            2026-11-01: a made-up id answers 400); 401 / 403 private, or embedding turned off.
//   Vimeo    https://vimeo.com/api/oembed.json?url=…  200 plays; 404 deleted or private. 403 means
//            "only on some sites" — this may be one of them, so it is not judged.
// Each embed is asked twice before it counts (a busy service answers 429 or 5xx: not judged).
// AI-free; reads only, and only from the video service.

import type { DetectorCandidate } from '@proov/detectors';

export interface Embed {
  provider: 'YouTube' | 'Vimeo';
  id: string;
  /** The address the page embeds. */
  src: string;
  /** The page that embeds it. */
  page: string;
}

const YOUTUBE = /(?:youtube(?:-nocookie)?\.com\/embed\/|youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/;
const VIMEO = /player\.vimeo\.com\/video\/(\d+)/;

/** The YouTube and Vimeo videos a page embeds (iframes, and lazy ones in data-src). */
export function embedsIn(html: string, page: string): Embed[] {
  const out: Embed[] = [];
  for (const m of html.matchAll(/<iframe\b[^>]*?\b(?:data-)?src\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1]!.replace(/&amp;/g, '&');
    const yt = YOUTUBE.exec(src);
    const vm = VIMEO.exec(src);
    if (yt) out.push({ provider: 'YouTube', id: yt[1]!, src, page });
    else if (vm) out.push({ provider: 'Vimeo', id: vm[1]!, src, page });
  }
  return out;
}

const askUrl = (e: Embed) =>
  e.provider === 'YouTube'
    ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${e.id}`)}`
    : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${e.id}`)}`;

/** Why the service will not play it, from its answer; null when it plays or cannot be judged. */
export function whyUnavailable(provider: Embed['provider'], status: number): string | null {
  if (provider === 'YouTube') {
    if (status === 400 || status === 404) return 'there is no such video (it was deleted, or the address is wrong)';
    if (status === 401 || status === 403) return 'the video is private, or its owner turned off embedding';
    return null;
  }
  return status === 404 ? 'the video was deleted or made private' : null;
}

async function ask(e: Embed, fetchImpl: typeof fetch): Promise<number | null> {
  try {
    const res = await fetchImpl(askUrl(e), { signal: AbortSignal.timeout(10_000), redirect: 'follow' });
    return res.status;
  } catch {
    return null;
  }
}

export interface EmbedCheck {
  /** Distinct videos asked about. */
  checked: number;
  findings: { embed: Embed; pages: string[]; candidate: DetectorCandidate }[];
}

/** Asks the video service about each distinct embedded video (at most `max`). */
export async function checkEmbeds(embeds: Embed[], fetchImpl: typeof fetch, max = 15): Promise<EmbedCheck> {
  const byVideo = new Map<string, { embed: Embed; pages: string[] }>();
  for (const e of embeds) {
    const k = `${e.provider}:${e.id}`;
    const v = byVideo.get(k);
    if (v) {
      if (!v.pages.includes(e.page)) v.pages.push(e.page);
    } else byVideo.set(k, { embed: e, pages: [e.page] });
  }
  const out: EmbedCheck = { checked: 0, findings: [] };
  for (const { embed, pages } of [...byVideo.values()].slice(0, max)) {
    const first = await ask(embed, fetchImpl);
    if (first === null) continue;
    out.checked++;
    const why = whyUnavailable(embed.provider, first);
    if (!why) continue;
    // Asked again: the same answer twice is the service's word, not a moment's trouble.
    const second = await ask(embed, fetchImpl);
    if (second !== first) continue;
    out.findings.push({
      embed,
      pages,
      candidate: {
        detector: 'media',
        ruleId: 'media-embed-unavailable',
        category: 'functional',
        severity: 'S2',
        oracle: 'world',
        deterministic: true,
        reproductions: 2,
        title: `An embedded ${embed.provider} video is unavailable`,
        locator: `iframe[src*="${embed.id}"]`,
        detail: `The page embeds the ${embed.provider} video ${embed.id} (${embed.src}); ${embed.provider} answers HTTP ${first} for it: ${why}. Visitors see "Video unavailable" in its place.`,
      },
    });
  }
  return out;
}
