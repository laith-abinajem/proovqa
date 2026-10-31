// Proov as a remote MCP server (Streamable HTTP, protocol 2025-03-26 / 2025-06-18), for AI app
// builders and agents that run in the cloud — Lovable chat connectors, Replit Agent, v0 — so the
// tool that built an app can test it and fix the verified bugs:
//   POST /api/mcp   one JSON-RPC message (or a batch), answered as JSON; notifications get 202
//   GET  /api/mcp   405: no server-sent stream (every answer comes in the POST's reply)
// Signed in with a Proov API key (Authorization: Bearer proov_…), never a browser session. Each
// tool call goes through the API's own routes (in process, with the same key), so the key's
// organization, row-level security and plan limits apply exactly as for any other client.

import { ProovClient } from '@proov/client';
import { handleMessage } from '@proov/mcp';
import type { FastifyInstance } from 'fastify';
import { memberOf, type ApiContext } from '../context.js';

/** Longest a remote client waits for a scan in one call: under the server's request time limit. */
export const REMOTE_WAIT_SECONDS = 240;

type Message = Parameters<typeof handleMessage>[1];

export function registerMcpRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const own = new URL(ctx.cfg.PUBLIC_BASE_URL).origin;

  /** fetch for ProovClient, answered by this API in process (no network, no port). */
  const inProcess = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const sent: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (sent[k] = v));
    const res = await app.inject({
      method: (init?.method ?? 'GET') as 'GET',
      url: u.pathname + u.search,
      headers: sent,
      ...(typeof init?.body === 'string' ? { payload: init.body } : {}),
    });
    const headers = new Headers();
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
    return new Response([204, 304].includes(res.statusCode) ? null : res.rawPayload, { status: res.statusCode, headers });
  }) as typeof fetch;

  app.post('/api/mcp', async (req, reply) => {
    // A web page must not reach this with someone's key (DNS rebinding); agents send no Origin.
    if (req.headers.origin && req.headers.origin !== own) return reply.code(403).send({ error: 'MCP requests come from agents, not from web pages' });
    if (memberOf(req).via !== 'key') return reply.code(403).send({ error: 'connect with a Proov API key (Authorization: Bearer proov_…), not a browser session' });
    const key = /^Bearer (proov_[\w-]{20,})$/.exec(req.headers.authorization ?? '')![1]!;
    const client = new ProovClient('http://proov.internal', inProcess, key);

    const body = req.body as Message | Message[] | null;
    const batch = Array.isArray(body);
    const messages = (batch ? body : [body]).filter((m): m is Message => !!m && typeof m === 'object' && typeof (m as Message).method === 'string');
    if (!messages.length) return reply.code(400).send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request: a JSON-RPC message is expected' } });

    const answers = (
      await Promise.all(
        messages.map((m) => {
          // One HTTP answer must come back before the server's time limit.
          const args = m.method === 'tools/call' && m.params?.['name'] === 'wait_for_scan' ? (m.params['arguments'] as Record<string, unknown> | undefined) : undefined;
          if (args) args['timeoutSeconds'] = Math.min(Number(args['timeoutSeconds'] ?? REMOTE_WAIT_SECONDS) || REMOTE_WAIT_SECONDS, REMOTE_WAIT_SECONDS);
          return handleMessage(client, m).catch((e: unknown) => ({ jsonrpc: '2.0', id: m.id ?? null, error: { code: -32603, message: (e as Error).message } }));
        }),
      )
    ).filter((a): a is Record<string, unknown> => a !== null);
    if (!answers.length) return reply.code(202).send();
    return reply.type('application/json').send(batch ? answers : answers[0]);
  });

  app.get('/api/mcp', async (_req, reply) => reply.code(405).header('allow', 'POST').send({ error: 'Proov answers MCP over POST; there is no event stream' }));
}
