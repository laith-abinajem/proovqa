// Duplicates out before anything is read by a model: the same report filed twice (exact, after
// normalising case, spaces, addresses and numbers) and near-copies (64-bit SimHash of word
// 3-grams, within a few bits). Near-copies are found through bands of the hash — reports that
// share one 16-bit band are compared — so a million reports cost about a million comparisons, not
// a million squared. AI-free.

import { createHash } from 'node:crypto';

/** Bits two SimHashes may differ by and still be the same report (of 64). */
export const NEAR_BITS = 3;

/** Text as compared: lower case, addresses and numbers replaced, spaces collapsed. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' url ')
    .replace(/\d+/g, '0')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function exactKey(text: string): string {
  return createHash('sha1').update(normalise(text)).digest('hex');
}

function hash64(s: string): bigint {
  return createHash('sha1').update(s).digest().readBigUInt64BE(0);
}

/** 64-bit SimHash of a text's word 3-grams (single words for very short texts). */
export function simHash(text: string): bigint {
  const words = normalise(text).split(' ').filter(Boolean);
  const grams = words.length >= 3 ? words.slice(0, -2).map((_, i) => words.slice(i, i + 3).join(' ')) : words;
  const votes = new Array<number>(64).fill(0);
  for (const g of grams) {
    const h = hash64(g);
    for (let b = 0; b < 64; b++) votes[b]! += (h >> BigInt(b)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let b = 0; b < 64; b++) if (votes[b]! > 0) out |= 1n << BigInt(b);
  return out;
}

export function bitsApart(a: bigint, b: bigint): number {
  let x = a ^ b;
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
}

export interface DedupeResult {
  /** Ids kept, in order seen. */
  kept: string[];
  /** Duplicate id → the kept id it repeats. */
  duplicateOf: Map<string, string>;
  exact: number;
  near: number;
}

/** Streams (id, text) pairs and keeps the first of every exact or near-identical group. With
 *  NEAR_BITS ≤ 3, two hashes that close agree on at least one of four 16-bit bands. */
export class Deduper {
  private readonly exactSeen = new Map<string, string>();
  private readonly bands = [new Map<number, { id: string; h: bigint }[]>(), new Map(), new Map(), new Map()] as Map<number, { id: string; h: bigint }[]>[];
  readonly result: DedupeResult = { kept: [], duplicateOf: new Map(), exact: 0, near: 0 };

  add(id: string, text: string): boolean {
    const key = exactKey(text);
    const same = this.exactSeen.get(key);
    if (same) {
      this.result.duplicateOf.set(id, same);
      this.result.exact++;
      return false;
    }
    const h = simHash(text);
    const parts = [0, 1, 2, 3].map((i) => Number((h >> BigInt(i * 16)) & 0xffffn));
    for (let i = 0; i < 4; i++) {
      const near = this.bands[i]!.get(parts[i]!)?.find((c) => bitsApart(c.h, h) <= NEAR_BITS);
      if (near) {
        this.result.duplicateOf.set(id, near.id);
        this.result.near++;
        return false;
      }
    }
    this.exactSeen.set(key, id);
    for (let i = 0; i < 4; i++) {
      const list = this.bands[i]!.get(parts[i]!) ?? [];
      list.push({ id, h });
      this.bands[i]!.set(parts[i]!, list);
    }
    this.result.kept.push(id);
    return true;
  }
}
