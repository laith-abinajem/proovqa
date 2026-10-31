// Serves a bug zoo site (bugzoo/<name>/) over HTTP for the end-to-end tests: extensionless paths
// map to .html (/about serves about.html), expected.json and anything outside the folder are 404.

import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export function zooDir(name: string): string {
  return fileURLToPath(new URL(`../../../bugzoo/${name}/`, import.meta.url));
}

export async function serveZoo(name: string): Promise<{ base: string; close: () => Promise<void> }> {
  const dir = zooDir(name);
  const server: Server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!)).replace(/^(\.\.[/\\])+/, '');
    let file = join(dir, path === '/' ? 'index.html' : path);
    if (!extname(file) && existsSync(file + '.html')) file += '.html';
    if (!file.startsWith(dir) || !existsSync(file) || file.endsWith('expected.json')) {
      res.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
      return;
    }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}
