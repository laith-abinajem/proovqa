// The Proov inbox address of a test account: where the site sends its sign-in codes and links.
// One address per site and role, the same every time (the customer registers the test account
// with it once). Shared by the API, the worker and the dashboard, so it lives here with no deps.

/** FNV-1a (32-bit) as 8 hex characters: a short stable id for role names without Latin letters. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function inboxAddress(projectId: string, role: string, domain: string): string {
  const slug = role
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `qa-${projectId.replace(/-/g, '').slice(0, 8)}-${slug || shortHash(role)}@${domain}`;
}
