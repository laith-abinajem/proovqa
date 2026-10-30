// A response body from a site under test, read only up to a limit: the rest is never downloaded,
// so a site that sends a huge or endless answer cannot fill Proov's memory (an out-of-memory end
// is the one crash nothing can catch). `cut` says whether there was more.

export async function readCapped(res: Response, maxBytes: number): Promise<{ bytes: Uint8Array; cut: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) {
    // No stream: an empty answer, or a fetch-like stand-in that only offers text().
    const all = typeof res.text === 'function' ? new TextEncoder().encode(await res.text()) : new Uint8Array();
    return { bytes: all.subarray(0, maxBytes), cut: all.length > maxBytes };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  let cut = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - size));
        size = maxBytes;
        cut = true;
        break;
      }
      chunks.push(value);
      size += value.length;
    }
  } finally {
    // The rest of the answer is not wanted: the connection is let go now.
    if (cut) await reader.cancel().catch((e: unknown) => console.warn(`[safety] could not stop reading ${res.url}: ${(e as Error).message}`));
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return { bytes, cut };
}

/** readCapped as UTF-8 text (what Response.text() decodes as). */
export async function readCappedText(res: Response, maxBytes: number): Promise<{ text: string; cut: boolean }> {
  const { bytes, cut } = await readCapped(res, maxBytes);
  return { text: new TextDecoder().decode(bytes), cut };
}
