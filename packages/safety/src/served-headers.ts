// The headers on every page Proov serves itself, the dashboard and the public site alike: Proov must pass its own checks.

/** Pages are single files: their styles and scripts are inline, their fonts come from Google Fonts. */
export const SERVED_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
};

/** A Fastify onSend hook that puts SERVED_HEADERS on every answer. */
export async function sendServedHeaders<T>(_req: unknown, reply: { headers(values: Readonly<Record<string, string>>): unknown }, payload: T): Promise<T> {
  reply.headers(SERVED_HEADERS);
  return payload;
}
