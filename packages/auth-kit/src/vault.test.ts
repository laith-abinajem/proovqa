import { describe, expect, it } from 'vitest';
import { seal, unseal, vaultKeyFrom, VaultKeyMismatch, type SealedSecret } from './vault.js';

const key = vaultKeyFrom('test-vault-key-0123456789abcdef0123');
const owner = '7b1d1f0e-0000-4000-8000-000000000001';

describe('vault', () => {
  it('round-trips a secret, including non-Latin text', () => {
    for (const secret of ['hunter2', 'كلمة-سر-٢٠٢٦', 'p@ss w0rd "quoted" \\ ✓', '']) {
      expect(unseal(seal(secret, key, owner), key, owner)).toBe(secret);
    }
  });

  it('never stores the secret in readable form and uses a fresh data key each time', () => {
    const a = seal('hunter2', key, owner);
    const b = seal('hunter2', key, owner);
    expect(JSON.stringify(a)).not.toContain('hunter2');
    expect(Buffer.from(a.data, 'base64').toString('latin1')).not.toContain('hunter2');
    expect(a.dek).not.toBe(b.dek);
    expect(a.data).not.toBe(b.data);
  });

  it('refuses a different master key with a clear error', () => {
    const other = vaultKeyFrom('another-vault-key-0123456789abcdef');
    expect(other.id).not.toBe(key.id);
    expect(() => unseal(seal('hunter2', key, owner), other, owner)).toThrow(VaultKeyMismatch);
  });

  it('refuses a secret moved to another owner', () => {
    expect(() => unseal(seal('hunter2', key, owner), key, 'another-project')).toThrow();
  });

  it('refuses tampered ciphertext', () => {
    const s = seal('hunter2', key, owner);
    const raw = Buffer.from(s.data, 'base64');
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 1;
    const tampered: SealedSecret = { ...s, data: raw.toString('base64') };
    expect(() => unseal(tampered, key, owner)).toThrow();
  });

  it('derives the same key from the same secret (restarts keep working)', () => {
    expect(vaultKeyFrom('test-vault-key-0123456789abcdef0123').id).toBe(key.id);
    expect(() => vaultKeyFrom('short')).toThrow();
  });
});
