import { describe, expect, it } from 'vitest';
import { isArtifactKey, SCAN_SHOT_FOLDERS } from './artifacts.js';

const SCAN = 'scans/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';

describe('the files a scan keeps', () => {
  it('every picture folder the scanner writes, its live picture and its recordings are handed out', () => {
    for (const folder of SCAN_SHOT_FOLDERS) expect(isArtifactKey(`${SCAN}/${folder}/3-desktop.jpg`), folder).toBe(true);
    expect(isArtifactKey(`${SCAN}/live.jpg`)).toBe(true);
    expect(isArtifactKey(`${SCAN}/evidence/2.webm`)).toBe(true);
    expect(isArtifactKey(`${SCAN}/evidence/2-trace.zip`)).toBe(true);
    expect(isArtifactKey('logins/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0/landing.jpg')).toBe(true);
  });

  it('nothing else: another folder, a path that climbs out, another kind of file, a key that is not a scan', () => {
    expect(isArtifactKey(`${SCAN}/secrets/1.jpg`)).toBe(false);
    expect(isArtifactKey(`${SCAN}/pages/../../other/1.jpg`)).toBe(false);
    expect(isArtifactKey(`${SCAN}/pages/1.png`)).toBe(false);
    expect(isArtifactKey(`${SCAN}/live.jpg.exe`)).toBe(false);
    expect(isArtifactKey('scans/not-a-scan/pages/1.jpg')).toBe(false);
    expect(isArtifactKey('vault/keys.json')).toBe(false);
  });
});
