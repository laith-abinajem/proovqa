// Object storage for evidence (screenshots, reports). Two drivers behind one interface:
//   s3 — SeaweedFS locally (docker-compose), DigitalOcean Spaces / S3 in the cloud
//   fs — a local folder (tests, or when you don't want the storage container running)
// Keys are always tenant/scan-scoped by the caller, e.g. "scans/<scanId>/pages/<n>-mobile.png".

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Client } from 'minio';

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** null only when the object does not exist; an unreachable store throws. */
  get(key: string): Promise<StoredObject | null>;
  /** Throws when the store is not usable (health check). */
  check(): Promise<void>;
  /** Remove an object; removing one that does not exist is not an error. */
  delete(key: string): Promise<void>;
}

/** Reject keys that try to escape the bucket/folder. */
export function safeKey(key: string): string {
  const k = normalize(key).replace(/^[/\\]+/, '');
  if (k.startsWith('..') || k.includes('/../') || k.includes('\\..\\')) throw new Error(`unsafe key: ${key}`);
  return k.replace(/\\/g, '/');
}

export class FsStorage implements Storage {
  constructor(private readonly root: string) {}

  async check(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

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

  async delete(key: string): Promise<void> {
    const p = join(this.root, safeKey(key));
    await Promise.all([rm(p, { force: true }), rm(p + '.type', { force: true })]);
  }
}

export interface S3Options {
  endpoint: string; // http://localhost:9102
  accessKey: string;
  secretKey: string;
  bucket: string;
}

/** The subset of the minio client we use (injectable for tests). */
export interface S3ClientLike {
  bucketExists(bucket: string): Promise<boolean>;
  makeBucket(bucket: string): Promise<void>;
  putObject(bucket: string, key: string, body: Buffer, size: number, meta: Record<string, string>): Promise<unknown>;
  statObject(bucket: string, key: string): Promise<{ metaData: Record<string, string> }>;
  getObject(bucket: string, key: string): Promise<AsyncIterable<unknown>>;
  removeObject(bucket: string, key: string): Promise<void>;
}

const MISSING = new Set(['NoSuchKey', 'NotFound', 'NoSuchObject']);

/** Network blips and storage restarts that are worth another try (writes are idempotent per key). */
export function isTransientStorageError(e: unknown): boolean {
  const err = e as { code?: string; message?: string; statusCode?: number };
  if (err.statusCode !== undefined && err.statusCode >= 500) return true;
  if (err.code && ['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'SlowDown', 'InternalError', 'ServiceUnavailable'].includes(err.code)) return true;
  return /socket hang up|ECONNRESET|ECONNREFUSED|timed? ?out/i.test(err.message ?? '');
}

export async function withRetry<T>(run: () => Promise<T>, delaysMs: number[] = [500, 1500, 4000]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const delay = delaysMs[attempt];
      if (delay === undefined || !isTransientStorageError(e)) throw e;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

export class S3Storage implements Storage {
  private readonly client: S3ClientLike;
  private ready: Promise<void> | null = null;

  constructor(
    private readonly opts: S3Options,
    client?: S3ClientLike,
    private readonly retryDelaysMs: number[] = [500, 1500, 4000],
  ) {
    const u = new URL(opts.endpoint);
    this.client =
      client ??
      (new Client({
        endPoint: u.hostname,
        port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)),
        useSSL: u.protocol === 'https:',
        accessKey: opts.accessKey,
        secretKey: opts.secretKey,
      }) as unknown as S3ClientLike);
  }

  private ensureBucket(): Promise<void> {
    if (!this.ready) {
      this.ready = withRetry(async () => {
        const exists = await this.client.bucketExists(this.opts.bucket);
        if (!exists) await this.client.makeBucket(this.opts.bucket);
      }, this.retryDelaysMs).catch((e: unknown) => {
        // Never cache a failure: storage may simply not be up yet (container still starting).
        this.ready = null;
        throw e;
      });
    }
    return this.ready;
  }

  /** Reachable and the bucket exists (used by the health check). */
  async check(): Promise<void> {
    await this.ensureBucket();
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.ensureBucket();
    const k = safeKey(key);
    await withRetry(() => this.client.putObject(this.opts.bucket, k, body, body.length, { 'Content-Type': contentType }), this.retryDelaysMs);
  }

  async get(key: string): Promise<StoredObject | null> {
    await this.ensureBucket();
    const k = safeKey(key);
    try {
      return await withRetry(async () => {
        const stat = await this.client.statObject(this.opts.bucket, k);
        const stream = await this.client.getObject(this.opts.bucket, k);
        const chunks: Buffer[] = [];
        for await (const c of stream) chunks.push(Buffer.from(c as Buffer));
        return { body: Buffer.concat(chunks), contentType: stat.metaData['content-type'] ?? 'application/octet-stream' };
      }, this.retryDelaysMs);
    } catch (e) {
      // Only "not there" is a null; an outage is an error the caller must see.
      if (MISSING.has((e as { code?: string }).code ?? '')) return null;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    await this.ensureBucket();
    const k = safeKey(key);
    await withRetry(() => this.client.removeObject(this.opts.bucket, k), this.retryDelaysMs);
  }
}

export function createStorage(cfg: {
  driver: 's3' | 'fs';
  fsRoot: string;
  s3: S3Options;
}): Storage {
  return cfg.driver === 'fs' ? new FsStorage(cfg.fsRoot) : new S3Storage(cfg.s3);
}
