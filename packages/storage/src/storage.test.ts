import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FsStorage, isTransientStorageError, S3Storage, safeKey, type S3ClientLike } from './index.js';

describe('FsStorage', () => {
  it('round-trips an object with its content type', async () => {
    const s = new FsStorage(mkdtempSync(join(tmpdir(), 'proov-')));
    await s.put('scans/abc/pages/1-mobile.png', Buffer.from('png-bytes'), 'image/png');
    const got = await s.get('scans/abc/pages/1-mobile.png');
    expect(got?.body.toString()).toBe('png-bytes');
    expect(got?.contentType).toBe('image/png');
  });

  it('returns null for a missing key', async () => {
    const s = new FsStorage(mkdtempSync(join(tmpdir(), 'proov-')));
    expect(await s.get('nope')).toBeNull();
  });

  it('deletes an object, and deleting a missing one is fine', async () => {
    const s = new FsStorage(mkdtempSync(join(tmpdir(), 'proov-')));
    await s.put('logins/1/landing.jpg', Buffer.from('jpg'), 'image/jpeg');
    await s.delete('logins/1/landing.jpg');
    expect(await s.get('logins/1/landing.jpg')).toBeNull();
    await s.delete('logins/1/landing.jpg');
  });
});

describe('safeKey', () => {
  it('blocks path traversal', () => {
    expect(() => safeKey('../etc/passwd')).toThrow();
    expect(() => safeKey('scans/../../x')).toThrow();
  });
  it('normalises leading slashes', () => {
    expect(safeKey('/scans/a.png')).toBe('scans/a.png');
  });
});

describe('S3Storage resilience', () => {
  const opts = { endpoint: 'http://localhost:9102', accessKey: 'k', secretKey: 's', bucket: 'b' };
  const hangUp = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });

  function fakeClient(script: { bucketFailures?: number; putFailures?: number; missing?: boolean }) {
    let bucketFailures = script.bucketFailures ?? 0;
    let putFailures = script.putFailures ?? 0;
    const store = new Map<string, Buffer>();
    const client: S3ClientLike & { calls: number } = {
      calls: 0,
      async bucketExists() {
        client.calls++;
        if (bucketFailures-- > 0) throw hangUp();
        return true;
      },
      async makeBucket() {},
      async putObject(_b, key, body) {
        if (putFailures-- > 0) throw hangUp();
        store.set(key, body);
        return {};
      },
      async statObject(_b, key) {
        if (script.missing || !store.has(key)) throw Object.assign(new Error('Not Found'), { code: 'NotFound' });
        return { metaData: { 'content-type': 'image/jpeg' } };
      },
      async getObject(_b, key) {
        return (async function* () {
          yield store.get(key)!;
        })();
      },
      async removeObject(_b, key) {
        store.delete(key);
      },
    };
    return client;
  }

  it('does not cache a failed start-up: storage that comes up later works', async () => {
    // 5 failures outlast one call's retries (2 delays → 3 tries), then storage is up.
    const client = fakeClient({ bucketFailures: 5 });
    const s = new S3Storage(opts, client, [1, 1]);
    await expect(s.put('a.jpg', Buffer.from('x'), 'image/jpeg')).rejects.toThrow('socket hang up');
    await s.put('a.jpg', Buffer.from('x'), 'image/jpeg'); // the earlier failure is not remembered
    expect((await s.get('a.jpg'))?.body.toString()).toBe('x');
  });

  it('retries a dropped connection on upload', async () => {
    const s = new S3Storage(opts, fakeClient({ putFailures: 2 }), [1, 1, 1]);
    await s.put('b.jpg', Buffer.from('y'), 'image/jpeg');
    expect((await s.get('b.jpg'))?.body.toString()).toBe('y');
  });

  it('returns null only for a missing object, and throws when storage is down', async () => {
    expect(await new S3Storage(opts, fakeClient({ missing: true }), [1]).get('nope.jpg')).toBeNull();
    await expect(new S3Storage(opts, fakeClient({ bucketFailures: 99 }), [1]).get('x.jpg')).rejects.toThrow('socket hang up');
  });

  it('deletes an object', async () => {
    const s = new S3Storage(opts, fakeClient({}), [1]);
    await s.put('c.jpg', Buffer.from('z'), 'image/jpeg');
    await s.delete('c.jpg');
    expect(await s.get('c.jpg')).toBeNull();
  });

  it('classifies transient errors', () => {
    expect(isTransientStorageError(hangUp())).toBe(true);
    expect(isTransientStorageError(Object.assign(new Error('x'), { statusCode: 503 }))).toBe(true);
    expect(isTransientStorageError(Object.assign(new Error('Access Denied'), { code: 'AccessDenied', statusCode: 403 }))).toBe(false);
  });
});
