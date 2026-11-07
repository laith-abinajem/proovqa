// The way out for a browser that may not reach private addresses: every request and tunnel, redirects and WebSockets
// included, connects only to the address its name was checked to resolve to, as the guarded fetch does.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { publicLookup } from './guarded-fetch.js';
import { isPrivateOrReservedHost } from './network-guard.js';

export interface EgressProxy {
  /** The proxy's address for the browser, e.g. http://127.0.0.1:41234 */
  url: string;
  close(): Promise<void>;
}

/** Which addresses are refused, and how names are resolved: the guard's own unless a test says otherwise. */
export interface EgressRules {
  blocked: (host: string) => boolean;
  lookup: typeof publicLookup;
}

const STRICT: EgressRules = { blocked: isPrivateOrReservedHost, lookup: publicLookup };

/** Headers about the hop to the proxy, which never go on to the site. */
const HOP_HEADERS = new Set(['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade']);

/** A request refused for its address is said in the worker's log; other failures are the site's, and the browser sees them. */
function noteRefusal(host: string, e: Error & { code?: string }): void {
  if (e.code === 'EPROOVPRIVATE') console.warn(`[egress] refused ${host}: ${e.message}`);
}

/** Host and port of a CONNECT target ("shop.test:443", "[2001:db8::1]:443"), or null. */
function hostPort(target: string): { host: string; port: number } | null {
  const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(target);
  const port = Number(m?.[2]);
  return m && port >= 1 && port <= 65535 ? { host: m[1]!, port } : null;
}

function forward(rules: EgressRules, req: IncomingMessage, res: ServerResponse): void {
  let url: URL;
  try {
    url = new URL(req.url ?? '');
  } catch {
    res.writeHead(400).end('Proov proxy: an absolute http address is needed');
    return;
  }
  if (url.protocol !== 'http:' || rules.blocked(url.hostname)) {
    res.writeHead(403).end(`Proov does not open ${url.hostname}`);
    return;
  }
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP_HEADERS.has(k)));
  const out = request({ host: url.hostname, port: url.port || 80, path: `${url.pathname}${url.search}`, method: req.method, headers, lookup: rules.lookup }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.on('error', (e) => res.destroy(e));
    answer.pipe(res);
  });
  out.on('error', (e) => {
    noteRefusal(url.hostname, e);
    if (!res.headersSent) res.writeHead(502).end(`Proov proxy: ${e.message}`);
    else res.destroy(e);
  });
  req.on('error', () => out.destroy());
  // A browser that stops reading (a page closed, a navigation) frees the site's connection too.
  res.on('close', () => {
    if (!res.writableFinished) out.destroy();
  });
  req.pipe(out);
}

function tunnel(rules: EgressRules, req: IncomingMessage, client: Socket, head: Buffer): void {
  const target = hostPort(req.url ?? '');
  if (!target || rules.blocked(target.host)) {
    client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  let open = false;
  let upstream: Socket;
  try {
    upstream = connect({ host: target.host, port: target.port, lookup: rules.lookup }, () => {
      open = true;
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
  } catch (e) {
    // An address Node will not even try (not a request a browser sends): refused like any other.
    noteRefusal(target.host, e as Error);
    client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }
  // Refused or lost: before the tunnel opens the browser is told so; once open, the tunnel just closes.
  upstream.on('error', (e) => {
    noteRefusal(target.host, e);
    if (open) client.destroy();
    else client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  client.on('error', () => upstream.destroy());
  client.on('close', () => upstream.destroy());
}

/** Starts a proxy on this machine's loopback for browsers to send everything through. */
export async function startEgressProxy(rules: EgressRules = STRICT): Promise<EgressProxy> {
  const server = createServer((req, res) => forward(rules, req, res));
  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => tunnel(rules, req, client, head));
  const sockets = new Set<Socket>();
  server.on('connection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
