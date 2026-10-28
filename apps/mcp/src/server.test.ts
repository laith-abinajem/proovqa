import { ProovClient } from '@proov/client';
import { describe, expect, it } from 'vitest';
import { handleMessage, TOOLS } from './server.js';

const done = {
  scan: { id: 's1', status: 'done', verdict: 'not-ready', verdictReasons: ['Blocking check failed: https.'], progress: null },
  findings: [
    { id: 'f1', type: 'bug', severity: 'S2', category: 'functional', title: 'Checkout button does nothing', url: 'https://shop.sa/cart', fixHint: 'Wire the click handler', customerStatus: 'open' },
    { id: 'f2', type: 'bug', severity: 'S4', category: 'seo', title: 'No og:image', url: 'https://shop.sa/', fixHint: 'Add og tags', customerStatus: 'open' },
    { id: 'f3', type: 'needs-review', severity: 'S4', category: 'accessibility', title: 'Check captions', url: 'https://shop.sa/', fixHint: 'x' },
  ],
  pages: [{ url: 'https://shop.sa/', status: 'issues', depth: 'full', findings: 2 }],
};

const client = new ProovClient(
  'http://proov',
  (async (url: string) => {
    if (url.endsWith('/api/scans')) return new Response(JSON.stringify({ scanId: 's1' }));
    if (url.endsWith('/fix-prompt')) return new Response('Fix this website bug found by Proov QA…');
    return new Response(JSON.stringify(done));
  }) as unknown as typeof fetch,
);

const call = (method: string, params?: Record<string, unknown>) => handleMessage(client, { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) });

describe('MCP server', () => {
  it('negotiates the protocol and lists tools', async () => {
    const init = (await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } })) as {
      result: { protocolVersion: string; capabilities: unknown };
    };
    expect(init.result.protocolVersion).toBe('2024-11-05');
    expect(init.result.capabilities).toEqual({ tools: {} });
    const list = (await call('tools/list')) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(await handleMessage(client, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
  });

  it('starts a scan, summarizes verified bugs and filters by severity', async () => {
    const start = (await call('tools/call', { name: 'start_scan', arguments: { url: 'https://shop.sa', preset: 'quick' } })) as { result: { content: { text: string }[] } };
    expect(start.result.content[0]!.text).toContain('s1');
    const wait = (await call('tools/call', { name: 'wait_for_scan', arguments: { scanId: 's1' } })) as { result: { content: { text: string }[] } };
    expect(wait.result.content[0]!.text).toContain('Verdict: not-ready');
    expect(wait.result.content[0]!.text).toContain('2 verified open bug(s), 1 result(s) need a human look');
    const s2 = (await call('tools/call', { name: 'list_findings', arguments: { scanId: 's1', minSeverity: 'S2' } })) as { result: { content: { text: string }[] } };
    expect(s2.result.content[0]!.text).toContain('Checkout button');
    expect(s2.result.content[0]!.text).not.toContain('og:image');
    const fix = (await call('tools/call', { name: 'get_fix_prompt', arguments: { findingId: 'f1' } })) as { result: { content: { text: string }[] } };
    expect(fix.result.content[0]!.text).toContain('Fix this website bug');
  });

  it('reports tool errors as results and unknown methods as protocol errors', async () => {
    const bad = (await call('tools/call', { name: 'start_scan', arguments: {} })) as { result: { isError: boolean; content: { text: string }[] } };
    expect(bad.result.isError).toBe(true);
    expect(bad.result.content[0]!.text).toContain('"url" is required');
    const missing = new ProovClient('http://proov', (async () => new Response(JSON.stringify({ error: 'not found' }), { status: 404 })) as unknown as typeof fetch);
    const gone = (await handleMessage(missing, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'wait_for_scan', arguments: { scanId: 'nope' } } })) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(gone.result.isError).toBe(true);
    expect(gone.result.content[0]!.text).not.toContain('keeps running');
    const unknown = (await call('resources/list')) as { error: { code: number } };
    expect(unknown.error.code).toBe(-32601);
  });
});
