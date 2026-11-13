// Domain ownership verification: the token a site's owner places to prove the site is theirs (02-architecture
// § Ownership & consent). Reading it back, on verifying and before each scan that sends test data, is in the pipeline.

import { randomBytes } from 'node:crypto';

export function generateToken(): string {
  return 'proov-verify-' + randomBytes(16).toString('hex');
}
