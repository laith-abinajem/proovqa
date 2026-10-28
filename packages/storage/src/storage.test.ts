import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FsStorage, safeKey } from './index.js';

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
