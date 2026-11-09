// A site Proov could not get into is no site that failed its tests: the scan says it could not run, and what to do.
import { isPasswordWall } from '@proov/profiler';

/** Why nothing on the site could be tested, or null: it refused Proov, asked for its own password, or showed only
 *  pages asking for one. `start` is the first page Proov opened; `saved` is what Sites → Access holds. */
export function lockedOut(start: { status: number }, testable: { html: string | null }[], saved: { bypassHeader: boolean; stagingPassword: boolean }): string | null {
  if (testable.length) {
    if (!testable.every((p) => isPasswordWall(p.html ?? ''))) return null;
    return 'the site shows only a page asking for a password, so nothing behind it could be tested. Turn the password page off while Proov scans, or let Proov past it with a bypass header under Sites → Access, then scan again.';
  }
  // The site answered Proov's first check, then gave the first page no answer at all: Proov saw nothing of it.
  if (start.status === 0) {
    return "the first page did not answer in time, though the site had answered Proov's first check, so nothing could be tested. Scan again; if it keeps happening, the site may be slowing down automated visitors, and a bypass header under Sites → Access lets Proov past.";
  }
  if (start.status === 401) {
    return saved.stagingPassword
      ? 'the site asks for a username and password (HTTP 401) and did not accept the staging password saved under Sites → Access. Check it there, then scan again.'
      : 'the site asks for a username and password before it shows anything (HTTP 401). Save them under Sites → Access as the staging password, then scan again.';
  }
  if (start.status === 403) {
    return saved.bypassHeader
      ? 'the site refused Proov (HTTP 403) although the bypass header saved under Sites → Access was sent. Check that the firewall rule lets that header through, then scan again.'
      : 'the site refused Proov (HTTP 403). If a firewall or bot protection blocks it, save its bypass header under Sites → Access, then scan again.';
  }
  return null;
}
