// Front-end libraries with published security advisories. A page's libraries are read two ways:
// the version the library reports about itself at runtime (jQuery.fn.jquery, angular.version…),
// and script addresses that carry a version (…/jquery/3.3.1/jquery.min.js, jquery-1.12.4.js).
// Each version is matched against Retire.js's advisory data (library-advisories.ts). Passive:
// nothing on the page is touched.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { ADVISORIES_DATE, LIBRARY_ADVISORIES, type LibraryAdvisory } from './library-advisories.js';

export interface LibrarySeen {
  /** Retire.js id. */
  id: string;
  name: string;
  version: string;
  /** Where the version was read: "runtime" or the script's address. */
  from: string;
}

const VERSION = /^\d+(?:\.\d+)*(?:[-.]?(?:alpha|beta|rc|pre|b|a)[.-]?\d*)?$/i;
/** What §§version§§ stands for in an address pattern; stops before ".min" and ".js". */
const VERSION_IN_URL = '\\d+(?:\\.\\d+)*(?:[-.]?(?:alpha|beta|rc|pre|b|a)[.-]?\\d*)?';

/** Versions the libraries report about themselves, by Retire.js id. Every read is guarded: a
 *  page may define look-alikes or getters that throw. */
const runtimeVersions = inPage(() => {
  const at = (o: unknown, path: string[]): unknown => {
    try {
      return path.reduce<unknown>((v, k) => (v !== null && (typeof v === 'object' || typeof v === 'function') ? (v as Record<string, unknown>)[k] : undefined), o);
    } catch {
      return undefined;
    }
  };
  const w = window as unknown as Record<string, unknown>;
  const jq = at(w, ['jQuery']) ?? (typeof at(w, ['$']) === 'function' ? at(w, ['$']) : undefined);
  // Lodash and Underscore both answer to `_`; only Lodash has flatMapDeep.
  const lodash = typeof at(w, ['_', 'flatMapDeep']) === 'function';
  const underscore = !lodash && typeof at(w, ['_', 'debounce']) === 'function';
  const tiny = at(w, ['tinyMCE', 'majorVersion']);
  const read: Record<string, unknown> = {
    jquery: at(jq, ['fn', 'jquery']),
    'jquery-ui': at(jq, ['ui', 'version']),
    // WordPress loads it as …/jquery-migrate.min.js?ver=… — only the library says its version.
    'jquery-migrate': at(jq, ['migrateVersion']),
    'jquery-mobile': at(jq, ['mobile', 'version']),
    'jquery-validation': at(jq, ['validation', 'version']),
    'jquery.datatables': at(w, ['DataTable', 'version']) ?? at(jq, ['fn', 'dataTable', 'version']),
    bootstrap: at(w, ['bootstrap', 'Tooltip', 'VERSION']) ?? at(jq, ['fn', 'tooltip', 'Constructor', 'VERSION']),
    angularjs: at(w, ['angular', 'version', 'full']),
    lodash: lodash ? at(w, ['_', 'VERSION']) : undefined,
    'underscore.js': underscore ? at(w, ['_', 'VERSION']) : undefined,
    'moment.js': at(w, ['moment', 'version']),
    handlebars: at(w, ['Handlebars', 'VERSION']),
    'mustache.js': at(w, ['Mustache', 'version']),
    vue: at(w, ['Vue', 'version']),
    DOMPurify: at(w, ['DOMPurify', 'version']),
    knockout: at(w, ['ko', 'version']),
    prototypejs: at(w, ['Prototype', 'Version']),
    tinyMCE: typeof tiny === 'string' ? `${tiny}.${String(at(w, ['tinyMCE', 'minorVersion']))}` : undefined,
    ckeditor: at(w, ['CKEDITOR', 'version']),
    'chart.js': at(w, ['Chart', 'version']),
    axios: at(w, ['axios', 'VERSION']),
    'backbone.js': at(w, ['Backbone', 'VERSION']),
    highcharts: at(w, ['Highcharts', 'version']),
    // dojo.version is an object whose text is "1.16.3 (revision)".
    dojo: at(w, ['dojo', 'version']) ? String(at(w, ['dojo', 'version'])).split(' ')[0] : undefined,
    mootools: at(w, ['MooTools', 'version']),
    jszip: at(w, ['JSZip', 'version']),
    ember: at(w, ['Ember', 'VERSION']),
    plupload: at(w, ['plupload', 'VERSION']),
    nextjs: at(w, ['next', 'version']),
  };
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(read)) if (typeof v === 'string' && v.trim() && v.length <= 40) out[id] = v.trim();
  const scripts = new Set<string>();
  for (const s of Array.from(document.scripts)) if (s.src) scripts.add(s.src);
  for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) if (e.initiatorType === 'script') scripts.add(e.name);
  return { runtime: out, scripts: [...scripts].slice(0, 300) };
});

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = LIBRARY_ADVISORIES.map((lib) => ({
  lib,
  uri: [
    ...lib.uri.map((p) => new RegExp(p.replace(/§§version§§/g, VERSION_IN_URL), 'i')),
    // jsDelivr and unpkg: …/npm/bootstrap@3.3.7/dist/…, unpkg.com/vue@2.6.14/…
    ...(lib.npm ? [new RegExp(`/${escapeRe(lib.npm)}@(${VERSION_IN_URL})(?:/|$)`, 'i')] : []),
  ],
  filename: lib.filename.map((p) => new RegExp(`^${p.replace(/§§version§§/g, VERSION_IN_URL)}$`, 'i')),
}));

/** Libraries and versions read from script addresses. */
export function librariesFromUrls(urls: string[]): LibrarySeen[] {
  const out: LibrarySeen[] = [];
  for (const raw of urls) {
    let path: string;
    let file: string;
    try {
      const u = new URL(raw);
      path = `${u.origin}${u.pathname}`;
      file = u.pathname.split('/').pop() ?? '';
    } catch {
      continue;
    }
    for (const { lib, uri, filename } of patterns) {
      const m = uri.map((r) => r.exec(path)).find(Boolean) ?? filename.map((r) => r.exec(file)).find(Boolean);
      const version = m?.[1];
      if (version && VERSION.test(version)) out.push({ id: lib.id, name: lib.name, version, from: raw });
    }
  }
  return out;
}

/** Every library the page runs, with its version: runtime first, then script addresses. */
export async function detectLibraries(page: Page): Promise<LibrarySeen[]> {
  const { runtime, scripts } = await page.evaluate(runtimeVersions);
  const out: LibrarySeen[] = [];
  for (const [id, version] of Object.entries(runtime)) {
    const lib = LIBRARY_ADVISORIES.find((l) => l.id === id);
    if (lib && VERSION.test(version)) out.push({ id, name: lib.name, version, from: 'runtime' });
  }
  for (const s of librariesFromUrls(scripts)) if (!out.some((o) => o.id === s.id && o.version === s.version)) out.push(s);
  return out;
}

/** Version tokens: numbers and pre-release words ("1.9.0b1" → 1, 9, 0, "b", 1). */
const tokens = (v: string) => (v.toLowerCase().match(/\d+|[a-z]+/g) ?? []).map((t) => (/^\d+$/.test(t) ? Number(t) : t));

/** Compares two versions; a pre-release sorts before its release (3.0.0-rc1 < 3.0.0). */
export function compareVersions(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i];
    const q = y[i];
    if (p === q) continue;
    if (p === undefined) return typeof q === 'string' ? 1 : -1;
    if (q === undefined) return typeof p === 'string' ? -1 : 1;
    if (typeof p === 'number' && typeof q === 'number') return p - q;
    if (typeof p === 'string' && typeof q === 'string') return p < q ? -1 : 1;
    return typeof p === 'string' ? -1 : 1;
  }
  return 0;
}

/** The advisories that cover this version of the library. */
export function advisoriesFor(id: string, version: string): LibraryAdvisory[] {
  const lib = LIBRARY_ADVISORIES.find((l) => l.id === id);
  if (!lib) return [];
  return lib.vulns.filter((v) => compareVersions(version, v.below) < 0 && (!v.atOrAbove || compareVersions(version, v.atOrAbove) >= 0));
}

const SEVERITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const END_OF_LINE = /(^|\.)999(\.|$)/;
const SEVERITY = { low: 'S4', medium: 'S3', high: 'S2', critical: 'S2' } as const;

/** One finding per library version with advisories. */
export function vulnerableLibraryCandidates(seen: LibrarySeen[]): DetectorCandidate[] {
  const out: DetectorCandidate[] = [];
  const done = new Set<string>();
  for (const s of seen) {
    const key = `${s.id}@${s.version}`;
    if (done.has(key)) continue;
    done.add(key);
    const hits = advisoriesFor(s.id, s.version);
    if (!hits.length) continue;
    const worst = hits.reduce((w, h) => (SEVERITY_RANK[h.severity] > SEVERITY_RANK[w] ? h.severity : w), hits[0]!.severity);
    // Retire.js writes "no fix" as a version like 3.999.999: that line is end of life.
    const noFix = hits.filter((h) => END_OF_LINE.test(h.below));
    const fixes = hits.filter((h) => !END_OF_LINE.test(h.below)).map((h) => h.below);
    const fixedIn = fixes.length ? fixes.reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b)) : null;
    const upgrade = !noFix.length
      ? `fixed in ${fixedIn} or later`
      : fixedIn
        ? `the latest fixes are in ${fixedIn}, and this line is end of life, so move to a supported version`
        : 'this line is end of life and gets no fixes, so move to a supported version';
    const sorted = [...hits].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
    const listed = sorted.slice(0, 5).map((h) => `${h.ids.join(', ') || 'advisory'} (${h.severity})${h.summary ? `: ${h.summary}` : ''}${h.url ? ` ${h.url}` : ''}`);
    out.push({
      detector: 'libraries',
      ruleId: 'sec-vulnerable-library',
      category: 'security',
      severity: SEVERITY[worst],
      oracle: 'world',
      deterministic: true,
      title: `${s.name} ${s.version} has published security flaws`,
      locator: s.from === 'runtime' ? 'page' : s.from,
      detail: `The page runs ${s.name} ${s.version} (${s.from === 'runtime' ? 'read from the library itself' : `from ${s.from}`}), which ${hits.length} published advisor${hits.length === 1 ? 'y covers' : 'ies cover'} — ${upgrade}. ${listed.join(' · ')}${hits.length > 5 ? ` · and ${hits.length - 5} more` : ''}. Whether a flaw can be used depends on how the site calls the library; upgrading removes the question. (Retire.js advisory data, ${ADVISORIES_DATE}.)`,
    });
  }
  return out;
}
