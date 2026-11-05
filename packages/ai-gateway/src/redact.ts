// Runs on every prompt before it reaches a model: exact secrets a caller names, then patterns for PII, API keys and an address's secret-looking values.
// Patterns lower exposure and can miss a secret (a token inside an address's path, say), so they over-redact where they can and promise nothing.

export interface RedactOptions {
  /** Exact secret values to strip (passwords, tokens, TOTP seeds). */
  knownSecrets?: string[];
}

type Replacement = string | ((match: string) => string);
const PATTERNS: Array<[RegExp, Replacement]> = [
  // a value in an address's query or fragment
  [/[?&#;][\w.%[\]-]{1,60}=[^\s&#;?"'<>]+/g, redactParam],
  // emails
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]'],
  // IBAN (2 letters, 2 digits, 10-30 alnum)
  [/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g, '[IBAN]'],
  // card-like: 13-19 digits with optional spaces/dashes
  [/\b(?:\d[ -]?){13,19}\b/g, '[CARD]'],
  // common API-key / token shapes
  [/\b(?:sk|pk|rk)-[A-Za-z0-9]{16,}\b/g, '[SECRET]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[SECRET]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[SECRET]'],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[SECRET]'],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[SECRET]'],
  // phone-like: 9-15 digits, optional leading + and separators (after cards so cards win first)
  [/(?<!\d)\+?\d[\d\s().-]{7,}\d(?!\d)/g, redactPhone],
];

const SECRET_PARAM = /token|session|secret|pass|pwd|auth|jwt|signature|credential|ticket|saml|(?:sid|sig|key|code|otp|state|nonce|pin|pw)\]?$/i;

// Removed by its name, a token's shape, or an address encoded inside it (?next=%2Freset%3Ftoken%3Dabc); an ordinary value stays (?q=lantern).
function redactParam(match: string): string {
  const eq = match.indexOf('=');
  const value = match.slice(eq + 1);
  const tokenShaped = /^[\w.~+/=%-]{16,}$/.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value);
  const holdsAddress = /%3[DF]/i.test(value);
  return SECRET_PARAM.test(match.slice(1, eq)) || tokenShaped || holdsAddress ? `${match.slice(0, eq + 1)}[SECRET]` : match;
}

// Only treat a numeric run as a phone if it has 9-15 digits; otherwise leave it
// (avoids eating prices, quantities and short ids).
function redactPhone(match: string): string {
  const digits = match.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15 ? '[PHONE]' : match;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redact(input: string, opts: RedactOptions = {}): string {
  let out = input;

  // 1. Exact known secrets first (longest first, so a token containing another is fully removed).
  const secrets = (opts.knownSecrets ?? []).filter((s) => s && s.length >= 4).sort((a, b) => b.length - a.length);
  for (const s of secrets) {
    out = out.replace(new RegExp(escapeRegExp(s), 'g'), '[SECRET]');
  }

  // 2. Patterns.
  for (const [re, rep] of PATTERNS) {
    out = typeof rep === 'string' ? out.replace(re, rep) : out.replace(re, rep);
  }
  return out;
}

/** True if any known secret still appears in the text (used by the canary test). */
export function containsSecret(text: string, knownSecrets: string[]): boolean {
  return knownSecrets.some((s) => s.length >= 4 && text.includes(s));
}
