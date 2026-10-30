// stdio entry for the Proov MCP server. Register it in an agent, e.g. Claude Code:
//   claude mcp add proov -e PROOV_API_URL=http://localhost:3001 -- <repo>/node_modules/.bin/tsx <repo>/apps/mcp/src/bin.ts
// Launch it directly, not through `pnpm run`: pnpm prints a banner on stdout, which is the protocol channel.
import { createInterface } from 'node:readline';
import { ProovClient } from '@proov/client';
import { handleMessage } from './server.js';

const client = new ProovClient(process.env['PROOV_API_URL'] ?? 'http://localhost:3001', fetch, process.env['PROOV_API_KEY']);
const rl = createInterface({ input: process.stdin });
const send = (m: unknown) => process.stdout.write(JSON.stringify(m) + '\n');
const pending = new Set<Promise<unknown>>();

rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg: Parameters<typeof handleMessage>[1];
  try {
    msg = JSON.parse(line) as Parameters<typeof handleMessage>[1];
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    return;
  }
  const done = handleMessage(client, msg).then(
    (res) => res && send(res),
    (e: unknown) => send({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: (e as Error).message } }),
  );
  pending.add(done);
  void done.finally(() => pending.delete(done));
});
// Answer every request already received before exiting when the client closes stdin.
rl.on('close', () => void Promise.allSettled([...pending]).then(() => process.exit(0)));
process.stderr.write(`proov mcp: ready (API ${process.env['PROOV_API_URL'] ?? 'http://localhost:3001'})\n`);
