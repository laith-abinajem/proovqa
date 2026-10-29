// Vault — envelope encryption for site credentials (passwords of customers' test accounts).
// Every secret gets its own random data key (AES-256-GCM); the data key is stored wrapped by
// the master key (AES-256-GCM). The master key is derived from VAULT_KEY with HKDF and never
// stored. Both layers are bound to the owning project (additional authenticated data), so a
// sealed secret copied onto another project's row fails to open. Moving the master key to a
// cloud KMS later only changes how the data key is wrapped.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export interface VaultKey {
  /** Short id of the master key, stored with each secret (detects a changed VAULT_KEY). */
  id: string;
  key: Buffer;
}

export interface SealedSecret {
  v: 1;
  kid: string;
  /** Data key wrapped by the master key: iv | tag | ciphertext, base64. */
  dek: string;
  /** Secret encrypted with the data key: iv | tag | ciphertext, base64. */
  data: string;
}

export class VaultKeyMismatch extends Error {
  constructor() {
    super('this secret was saved with a different vault key — enter it again');
  }
}

const derive = (secret: string, info: string) => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('proov-vault'), Buffer.from(info), 32));

export function vaultKeyFrom(secret: string): VaultKey {
  if (secret.length < 16) throw new Error('vault key too short');
  return { id: derive(secret, 'key-id').toString('hex').slice(0, 12), key: derive(secret, 'master-v1') };
}

function encrypt(key: Buffer, plain: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

function decrypt(key: Buffer, packed: string, aad: string): Buffer {
  const buf = Buffer.from(packed, 'base64');
  // iv (12) + tag (16) + ciphertext; an empty secret (email-only login) has no ciphertext.
  if (buf.length < 28) throw new Error('sealed secret is malformed');
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

/** Encrypt a secret for one owner (e.g. the project id). */
export function seal(plain: string, vk: VaultKey, owner: string): SealedSecret {
  const dek = randomBytes(32);
  try {
    return { v: 1, kid: vk.id, dek: encrypt(vk.key, dek, `dek:${owner}`), data: encrypt(dek, Buffer.from(plain, 'utf8'), `data:${owner}`) };
  } finally {
    dek.fill(0);
  }
}

/** Decrypt a secret; throws on a wrong key, a different owner or any tampering. */
export function unseal(s: SealedSecret, vk: VaultKey, owner: string): string {
  if (s.v !== 1) throw new Error(`unknown sealed secret version ${String(s.v)}`);
  if (s.kid !== vk.id) throw new VaultKeyMismatch();
  const dek = decrypt(vk.key, s.dek, `dek:${owner}`);
  try {
    return decrypt(dek, s.data, `data:${owner}`).toString('utf8');
  } finally {
    dek.fill(0);
  }
}
