// Object storage for evidence (screenshots, reports). Two drivers behind one interface:
//   s3 — MinIO locally (docker-compose), DigitalOcean Spaces / S3 in the cloud
//   fs — a local folder (tests, or when you don't want MinIO running)
// Keys are always tenant/scan-scoped by the caller, e.g. "scans/<scanId>/pages/<n>-mobile.png".

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Client } from 'minio';

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
}

/** Reject keys that try to escape the bucket/folder. */
export function safeKey(key: string): string {
  const k = normalize(key).replace(/^[/\\]+/, '');
  if (k.startsWith('..') || k.includes('/../') || k.includes('\\..\\')) throw new Error(`unsafe key: ${key}`);
  return k.replace(/\\/g, '/');
}

export class FsStorage implements Storage {
  constructor(private readonly root: string) {}

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const p = join(this.root, safeKey(key));
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
    await writeFile(p + '.type', contentType);
  }

  async get(key: string): Promise<StoredObject | null> {
    const p = join(this.root, safeKey(key));
    try {
      const [body, contentType] = await Promise.all([readFile(p), readFile(p + '.type', 'utf8')]);
      return { body, contentType };
    } catch {
      return null;
    }
  }
}

export interface S3Options {
  endpoint: string; // http://localhost:9102
  accessKey: string;
  secretKey: string;
  bucket: string;
}

export class S3Storage implements Storage {
  private readonly client: Client;
  private ready: Promise<void> | null = null;

  constructor(private readonly opts: S3Options) {
    const u = new URL(opts.endpoint);
    this.client = new Client({
      endPoint: u.hostname,
      port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)),
      useSSL: u.protocol === 'https:',
      accessKey: opts.accessKey,
      secretKey: opts.secretKey,
    });
  }

  private ensureBucket(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        const exists = await this.client.bucketExists(this.opts.bucket);
        if (!exists) await this.client.makeBucket(this.opts.bucket);
      })();
    }
    return this.ready;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.ensureBucket();
    await this.client.putObject(this.opts.bucket, safeKey(key), body, body.length, { 'Content-Type': contentType });
  }

  async get(key: string): Promise<StoredObject | null> {
    await this.ensureBucket();
    try {
      const k = safeKey(key);
      const stat = await this.client.statObject(this.opts.bucket, k);
      const stream = await this.client.getObject(this.opts.bucket, k);
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(Buffer.from(c as Buffer));
      const meta = stat.metaData as Record<string, string>;
      return { body: Buffer.concat(chunks), contentType: meta['content-type'] ?? 'application/octet-stream' };
    } catch {
      return null;
    }
  }
}

export function createStorage(cfg: {
  driver: 's3' | 'fs';
  fsRoot: string;
  s3: S3Options;
}): Storage {
  return cfg.driver === 'fs' ? new FsStorage(cfg.fsRoot) : new S3Storage(cfg.s3);
}
