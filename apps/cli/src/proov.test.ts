import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProovClient } from '@proov/client';
import { describe, expect, it, vi } from 'vitest';
import { main, parseArgs } from './proov.js';

describe('parseArgs', () => {
  it('reads flags, env and defaults', () => {
    expect(parseArgs(['ci', 'https://s.shop.sa', '--fail-on', 'S2', '--junit', 'r.xml'], { PROOV_API_URL: 'http://proov:3001' })).toEqual({
      cmd: 'ci',
      target: 'https://s.shop.sa',
      api: 'http://proov:3001',
      preset: 'standard',
      failOn: 'S2',
      timeoutMin: 30,
      junit: 'r.xml',
    });
  });
  it('rejects bad input', () => {
    expect(parseArgs(['ci', 'shop.sa'])).toHaveProperty('error');
    expect(parseArgs(['ci', 'https://a.b', '--fail-on', 'S9'])).toHaveProperty('error');
    expect(parseArgs(['deploy', 'https://a.b'])).toHaveProperty('error');
  });
});

function fakeApi(scan: Record<string, unknown>, findings: unknown[]) {
  return (async (url: string) => {
    if (url.endsWith('/api/scans')) return new Response(JSON.stringify({ scanId: 'scan-1' }));
    if (url.endsWith('/junit.xml')) return new Response('<testsuites/>');
    if (url.endsWith('/export.json')) return new Response('{"schema":"proov.report.v1"}');
    return new Response(JSON.stringify({ scan: { id: 'scan-1', ...scan }, findings, pages: [] }));
  }) as unknown as typeof fetch;
}

describe('proov ci exit codes', () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const bug = { id: 'f', type: 'bug', severity: 'S2', category: 'functional', title: 'Dead checkout button', url: 'u', fixHint: 'h', customerStatus: 'open' };

  it('0 when the gate passes, and writes JUnit + JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'proov-cli-'));
    const c = new ProovClient('http://x', fakeApi({ status: 'done', verdict: 'ready-with-risks' }, [bug]));
    const code = await main(['ci', 'https://a.b', '--junit', join(dir, 'j.xml'), '--json', join(dir, 'r.json')], {}, c);
    expect(code).toBe(0);
    expect(readFileSync(join(dir, 'j.xml'), 'utf8')).toBe('<testsuites/>');
    expect(readFileSync(join(dir, 'r.json'), 'utf8')).toContain('proov.report.v1');
  });
  it('1 when an open bug crosses --fail-on', async () => {
    const c = new ProovClient('http://x', fakeApi({ status: 'done', verdict: 'ready-with-risks' }, [bug]));
    expect(await main(['ci', 'https://a.b', '--fail-on', 'S2'], {}, c)).toBe(1);
  });
  it('2 when the scan fails', async () => {
    const c = new ProovClient('http://x', fakeApi({ status: 'failed', error: 'Could not scan: bot-protection' }, []));
    expect(await main(['ci', 'https://a.b'], {}, c)).toBe(2);
  });
});

describe('proov ci on a pull-request preview', () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const f = (id: string, severity: string, title: string, ruleId = 'r') => ({ id, ruleId, type: 'bug', severity, category: 'functional', title, url: 'u', fixHint: 'h', customerStatus: 'open' });
  const baseline = [f('a', 'S2', 'Dead checkout button'), f('b', 'S3', 'First-party resource failed (404): https://shop.com/logo.png', 'net-4xx'), f('c', 'S3', 'No sitemap.xml found')];
  const api = (preview: unknown[]) =>
    new ProovClient(
      'http://x',
      (async (url: string, init?: RequestInit) => {
        const key = `${init?.method ?? 'GET'} ${url.replace('http://x', '')}`;
        if (key === 'POST /api/scans') return new Response(JSON.stringify({ scanId: 'pr' }));
        // Newest first: a "This page" scan of one address on the live site came after the full one;
        // it is no baseline (every other page's bug would look new).
        if (key === 'GET /api/scans') return new Response(JSON.stringify([{ id: 'pr', target: 'https://pr-12.shop.dev/', status: 'done' }, { id: 'one', target: 'https://shop.com/account', status: 'done' }, { id: 'base', target: 'https://shop.com/', status: 'done' }]));
        if (key === 'GET /api/scans/one') return new Response(JSON.stringify({ scan: { id: 'one', status: 'done', verdict: 'ready', options: { onlyPage: true, maxPages: 1 } }, findings: [], pages: [] }));
        if (key === 'GET /api/scans/base') return new Response(JSON.stringify({ scan: { id: 'base', status: 'done', verdict: 'not-ready' }, findings: baseline, pages: [] }));
        return new Response(JSON.stringify({ scan: { id: 'pr', status: 'done', verdict: 'not-ready' }, findings: preview, pages: [] }));
      }) as unknown as typeof fetch,
    );

  it('fails only on bugs the change introduced, matched across hosts, and writes a PR comment', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'proov-cli-'));
    const preview = [f('a2', 'S2', 'Dead checkout button'), f('b2', 'S3', 'First-party resource failed (404): https://pr-12.shop.dev/logo.png', 'net-4xx'), f('n', 'S2', 'Form "Contact" on /contact: the server fails (HTTP 500)')];
    const code = await main(['ci', 'https://pr-12.shop.dev', '--baseline', 'https://shop.com', '--new-only', '--fail-on', 'S2', '--summary', join(dir, 'pr.md')], {}, api(preview));
    expect(code).toBe(1);
    const md = readFileSync(join(dir, 'pr.md'), 'utf8');
    expect(md).toContain('❌ failed');
    expect(md).toContain('**1 new**, 1 fixed, 2 already there');
    expect(md).toContain('Form "Contact" on /contact');
    expect(md).toContain('No sitemap.xml found'); // fixed by the change
  });

  it('passes when the only S2 bug was already there before the change', async () => {
    const preview = [f('a2', 'S2', 'Dead checkout button'), f('m', 'S3', 'Page has no <title>')];
    expect(await main(['ci', 'https://pr-12.shop.dev', '--baseline', 'https://shop.com', '--new-only', '--fail-on', 'S2'], {}, api(preview))).toBe(0);
    // Without --new-only, the old S2 bug fails the build.
    expect(await main(['ci', 'https://pr-12.shop.dev', '--baseline', 'https://shop.com', '--fail-on', 'S2'], {}, api(preview))).toBe(1);
  });

  it('--new-only needs a baseline', () => {
    expect(parseArgs(['ci', 'https://a.b', '--new-only'])).toHaveProperty('error');
  });
});

describe('proov ci --change', () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  /** A fake API that keeps the body the scan was started with. */
  function capture() {
    const sent: Record<string, unknown>[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/scans')) {
        sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ scanId: 'scan-1' }));
      }
      return new Response(JSON.stringify({ scan: { id: 'scan-1', status: 'done', verdict: 'ready', verdictReasons: [], target: 'x', error: null, progress: null, scores: null, coverage: null }, findings: [], pages: [] }));
    }) as unknown as typeof fetch;
    return { sent, client: new ProovClient('http://proov.test', f) };
  }

  it('sends what git says changed with the scan', async () => {
    const { sent, client } = capture();
    const run = (_cmd: string, args: string[]) => {
      const k = args.join(' ');
      if (k === 'diff --numstat origin/main...HEAD') return '3\t1\tsrc/a.ts\n';
      if (k === 'diff --name-status origin/main...HEAD') return 'M\tsrc/a.ts\n';
      if (k.startsWith('diff -U2')) return '+x';
      if (k === 'rev-parse --abbrev-ref HEAD') return 'WEB-3-fix\n';
      if (k === 'rev-parse HEAD') return 'abc\n';
      return '';
    };
    expect(await main(['ci', 'https://staging.shop.test', '--change', '--fail-on', 'never'], {}, client, run)).toBe(0);
    expect(sent[0]!['change']).toEqual({ refTexts: ['WEB-3-fix'], files: [{ path: 'src/a.ts', status: 'modified', additions: 3, deletions: 1, patch: '+x' }], branch: 'WEB-3-fix', commit: 'abc' });
  });

  it('when git cannot compare: what was typed is enough; with nothing typed it stops', async () => {
    const fails = () => {
      throw new Error('fatal: bad revision');
    };
    const typed = capture();
    expect(await main(['ci', 'https://staging.shop.test', '--ticket', 'WEB-9', '--fail-on', 'never'], {}, typed.client, fails)).toBe(0);
    expect(typed.sent[0]!['change']).toEqual({ ticket: 'WEB-9' });
    const bare = capture();
    expect(await main(['ci', 'https://staging.shop.test', '--change'], {}, bare.client, fails)).toBe(2);
    expect(bare.sent).toEqual([]);
  });

  it('--base is only for --change', () => {
    expect(parseArgs(['ci', 'https://a.b', '--base', 'dev'])).toHaveProperty('error');
    expect(parseArgs(['ci', 'https://a.b', '--change', '--base', 'dev'])).toMatchObject({ change: true, base: 'dev' });
  });
});
