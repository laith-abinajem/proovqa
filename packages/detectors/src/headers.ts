import type { Detector } from './types.js';

// Passive security indicators from response headers + cookies. OWASP-mapped, never claims
// exploitability. Only runs when headers are supplied (observe-only).
export const headersDetector: Detector = (_html, ctx) => {
  const h = ctx.headers;
  if (!h) return [];
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) lower[k.toLowerCase()] = v;
  const out = [];

  const missing = (name: string, ruleId: string, title: string) => {
    if (!(name in lower)) {
      out.push({
        detector: 'headers',
        ruleId,
        category: 'security' as const,
        severity: 'S3' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title,
        locator: `response header: ${name}`,
      });
    }
  };

  const isHttps = ctx.url.startsWith('https://');
  if (isHttps) missing('strict-transport-security', 'sec-hsts-missing', 'Missing HSTS header on HTTPS');
  missing('content-security-policy', 'sec-csp-missing', 'Missing Content-Security-Policy header');
  missing('x-content-type-options', 'sec-nosniff-missing', 'Missing X-Content-Type-Options: nosniff');
  if (!('x-frame-options' in lower) && !/frame-ancestors/.test(lower['content-security-policy'] ?? '')) {
    out.push({
      detector: 'headers',
      ruleId: 'sec-clickjacking',
      category: 'security' as const,
      severity: 'S3' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: 'No clickjacking protection (X-Frame-Options or CSP frame-ancestors)',
      locator: 'response header: x-frame-options',
    });
  }

  // Session cookie flags.
  const setCookie = lower['set-cookie'];
  if (setCookie && /session|sid|auth/i.test(setCookie)) {
    if (!/httponly/i.test(setCookie)) {
      out.push({
        detector: 'headers',
        ruleId: 'sec-cookie-httponly',
        category: 'security' as const,
        severity: 'S2' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: 'Session cookie is missing the HttpOnly flag',
        locator: 'response header: set-cookie',
      });
    }
    if (isHttps && !/secure/i.test(setCookie)) {
      out.push({
        detector: 'headers',
        ruleId: 'sec-cookie-secure',
        category: 'security' as const,
        severity: 'S2' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: 'Session cookie is missing the Secure flag',
        locator: 'response header: set-cookie',
      });
    }
  }

  return out;
};
