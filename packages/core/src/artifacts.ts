// The files a scan keeps in storage, named in one place: the scanner writes only these keys, and the server hands out
// only these, each still only to the scan's own organization.

/** The folders a scan keeps its pictures in. */
export const SCAN_SHOT_FOLDERS = ['pages', 'findings', 'forms', 'states', 'journeys', 'change'] as const;
export type ScanShotFolder = (typeof SCAN_SHOT_FOLDERS)[number];

const SCAN = String.raw`^scans\/[0-9a-f-]{36}\/`;
const KEYS = [
  new RegExp(`${SCAN}(${SCAN_SHOT_FOLDERS.join('|')})\\/[\\w.-]+\\.jpg$`, 'i'),
  new RegExp(`${SCAN}live\\.jpg$`, 'i'),
  new RegExp(`${SCAN}evidence\\/\\d+(\\.webm|-trace\\.zip)$`, 'i'),
  /^logins\/[0-9a-f-]{36}\/landing\.jpg$/i,
];

/** A key the scanner writes, so one the server may hand out. */
export function isArtifactKey(key: string): boolean {
  return KEYS.some((k) => k.test(key));
}
