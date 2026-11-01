import { describe, expect, it } from 'vitest';
import { checkEmbeds, embedsIn, whyUnavailable } from './media-embeds.js';

describe('embedded videos', () => {
  it('finds YouTube and Vimeo embeds, lazy ones too, and ignores other iframes', () => {
    const html = `<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&amp;mute=1"></iframe>
      <iframe data-src="https://www.youtube-nocookie.com/embed/aaaaaaaaaaa"></iframe>
      <iframe src="https://player.vimeo.com/video/76979871"></iframe>
      <iframe src="https://maps.google.com/maps?q=Amman"></iframe>`;
    expect(embedsIn(html, 'https://shop.test/').map((e) => [e.provider, e.id])).toEqual([
      ['YouTube', 'dQw4w9WgXcQ'],
      ['YouTube', 'aaaaaaaaaaa'],
      ['Vimeo', '76979871'],
    ]);
  });

  it("reads the service's answer: missing, private or not embeddable; Vimeo's 'only on some sites' is not judged", () => {
    expect(whyUnavailable('YouTube', 200)).toBeNull();
    expect(whyUnavailable('YouTube', 400)).toContain('no such video');
    expect(whyUnavailable('YouTube', 401)).toContain('private');
    expect(whyUnavailable('YouTube', 429)).toBeNull();
    expect(whyUnavailable('Vimeo', 404)).toContain('deleted');
    expect(whyUnavailable('Vimeo', 403)).toBeNull();
  });

  it('asks once per video (two pages, one finding listing both), twice before it counts, and skips what the service could not answer', async () => {
    const asked: string[] = [];
    const answers: Record<string, number[]> = { gone: [404, 404], flaky: [404, 200], fine: [200], busy: [503, 503] };
    const fake = (async (url: string) => {
      const id = /v%3D([\w-]{11})|vimeo\.com%2F(\d+)/.exec(url);
      const key = id?.[1] ?? id?.[2] ?? '';
      asked.push(key);
      const name = { gonegonegon: 'gone', flakyflakyf: 'flaky', finefinefin: 'fine', busybusybus: 'busy' }[key] ?? 'fine';
      return new Response('{}', { status: answers[name]!.shift() ?? 200 });
    }) as unknown as typeof fetch;
    const embed = (id: string, page: string) => embedsIn(`<iframe src="https://www.youtube.com/embed/${id}"></iframe>`, page);
    const r = await checkEmbeds([...embed('gonegonegon', '/a'), ...embed('gonegonegon', '/b'), ...embed('flakyflakyf', '/a'), ...embed('finefinefin', '/a'), ...embed('busybusybus', '/a')], fake);
    expect(r.checked).toBe(4);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ pages: ['/a', '/b'], candidate: { ruleId: 'media-embed-unavailable', severity: 'S2', reproductions: 2, title: 'An embedded YouTube video is unavailable' } });
    expect(r.findings[0]!.candidate.detail).toBe('The page embeds the YouTube video gonegonegon (https://www.youtube.com/embed/gonegonegon); YouTube answers HTTP 404 for it: there is no such video (it was deleted, or the address is wrong). Visitors see "Video unavailable" in its place.');
    expect(asked.filter((x) => x === 'gonegonegon')).toHaveLength(2);
  });
});
