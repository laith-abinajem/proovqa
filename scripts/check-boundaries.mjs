// Package-boundary guard. Enforces the dependency rules from docs/02-architecture.md
// at the package level: each package may only depend on @proov/* packages it is allowed to.
// Run: `pnpm boundaries`. Fails CI on a forbidden dependency.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

// Allowed @proov/* dependencies per package. '*' = may depend on any @proov package.
// A package not listed here is reported so we remember to add a rule for it.
const POLICY = {
  core: [],
  tokens: [],
  config: [],
  db: ['core'],
  safety: ['core'],
  browser: ['core', 'safety'],
  'auth-kit': ['core', 'safety'],
  payments: ['core'],
  'ai-gateway': ['core'],
  verify: ['core'],
  profiler: ['core'],
  crawler: ['core', 'safety'],
  storage: [],
  notify: [],
  trackers: ['safety'],
  client: [],
  gatekeeper: ['core', 'safety'],
  detectors: ['core', 'browser'],
  inputs: ['core'],
  'api-testing': ['core', 'browser', 'safety'],
  agent: ['core', 'browser', 'safety', 'ai-gateway', 'inputs', 'auth-kit', 'payments'],
  brief: ['core', 'browser', 'safety', 'ai-gateway', 'inputs'],
  verifier: ['core', 'browser', 'safety', 'ai-gateway', 'inputs'],
  replay: ['core', 'browser', 'safety', 'inputs'],
  experience: ['core', 'ai-gateway'],
  report: ['core', 'tokens', 'ai-gateway'],
  pipeline: ['core', 'db', 'detectors', 'browser', 'report', 'crawler', 'gatekeeper', 'profiler', 'safety', 'storage', 'auth-kit', 'inputs', 'api-testing', 'replay', 'experience'],
  ui: ['tokens'],
};
const APP_POLICY = {
  gatekeeper: ['core', 'browser', 'safety'], // no db, no secrets, no ai-gateway
  parser: ['core'],
};
const APPS_ALLOW_ANY = new Set(['web', 'api', 'worker', 'admin', 'marketing', 'mcp', 'cli']);

const violations = [];
const unknown = [];

function depsOf(pkgJsonPath) {
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  return Object.keys(all)
    .filter((d) => d.startsWith('@proov/'))
    .map((d) => d.slice('@proov/'.length));
}

function check(dir, policy, { allowAny = false } = {}) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const pj = join(dir, name, 'package.json');
    if (!existsSync(pj)) continue;
    const deps = depsOf(pj);
    if (allowAny && APPS_ALLOW_ANY.has(name)) continue;
    const allowed = policy[name];
    if (!allowed) {
      unknown.push(`${dir.endsWith('apps') ? 'apps' : 'packages'}/${name}`);
      continue;
    }
    for (const d of deps) {
      if (!allowed.includes(d)) {
        violations.push(`${name} must not depend on @proov/${d} (allowed: ${allowed.join(', ') || 'none'})`);
      }
    }
  }
}

check(join(root, 'packages'), POLICY);
check(join(root, 'apps'), APP_POLICY, { allowAny: true });

if (unknown.length) {
  console.log('⚠ packages with no boundary rule yet (add to scripts/check-boundaries.mjs):');
  for (const u of unknown) console.log('  - ' + u);
}
if (violations.length) {
  console.error('\n✗ package-boundary violations:');
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}
console.log('✓ package boundaries OK');
