// A scan as a Playwright test project the site's developers keep in their repo: a smoke test
// for every page Proov tested (loads, no script error), and one regression test per open,
// confirmed bug Proov can check in code — it fails while the bug is there and passes once it is
// fixed. Bugs that need a person or a flow become `test.fixme` with the steps, so nothing is
// lost. Pages behind a test login are in their own file and run once the developer saves that
// account's session (README). No secrets go into the project.

import { SAUDI_VISITOR } from '@proov/browser';
import { neverReplayed, type Flow, type FlowStep, type Target } from '@proov/replay';
import type { ReportData, ReportFinding } from '@proov/report';
import { strToU8, zipSync } from 'fflate';

/** Pinned like Proov's own (Playwright 1.62, axe-core 4.10). */
const VERSIONS = { playwright: '1.62.1', axe: '4.10.0' };

const q = (s: string) => JSON.stringify(s);

function pathOf(url: string, origin: string): string {
  try {
    const u = new URL(url);
    return u.origin === origin ? `${u.pathname}${u.search}` || '/' : url;
  } catch {
    return url;
  }
}

/** The failing address of a resource finding (second line of its detail). */
const failingUrl = (f: ReportFinding) => (f.actual ?? '').split('\n')[1]?.trim();

/** A test in its own browser context with the settings of a visitor in Saudi Arabia, as the scan
 *  saw the bug (conditions.ts). `body` is indented for the try block. */
function saudiTest(name: string, body: string): string {
  return `  test(${name}, async ({ browser, baseURL }) => {\n    const context = await browser.newContext({ baseURL, locale: ${q(SAUDI_VISITOR.locale)}, timezoneId: ${q(SAUDI_VISITOR.timezoneId)} });\n    const page = await context.newPage();\n    try {\n${body}\n    } finally {\n      await context.close();\n    }\n  });`;
}

/** One regression test for a bug, or null when it needs a person (then it becomes fixme). */
function bugTest(f: ReportFinding, path: string, origin: string): string | null {
  const rule = f.ruleId ?? '';
  const name = q(`${f.title} — ${path}`);
  const open = `    await page.goto(${q(path)});`;
  if (rule === 'seo-title-missing') return `  test(${name}, async ({ page }) => {\n${open}\n    expect(await page.title()).not.toBe('');\n  });`;
  if (rule === 'seo-meta-description-missing') return `  test(${name}, async ({ page }) => {\n${open}\n    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\\S/);\n  });`;
  if (rule === 'seo-h1-missing') return `  test(${name}, async ({ page }) => {\n${open}\n    expect(await page.locator('h1').count()).toBeGreaterThan(0);\n  });`;
  if (rule.startsWith('a11y-') && !rule.startsWith('a11y-review-') && !rule.endsWith('-dark') && rule !== 'a11y-motion-ignores-reduce') {
    const axeRule = rule.slice('a11y-'.length);
    return `  test(${name}, async ({ page }) => {\n${open}\n    const r = await new AxeBuilder({ page }).withRules([${q(axeRule)}]).analyze();\n    expect(r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);\n  });`;
  }
  if (rule === 'net-4xx' || rule === 'net-5xx') {
    // The page must stop loading a failing resource — fixed or no longer used, either passes.
    const url = failingUrl(f);
    if (!url) return null;
    const target = pathOf(url, origin);
    return `  test(${name}, async ({ page }) => {\n    const failed: string[] = [];\n    page.on('response', (r) => {\n      const u = new URL(r.url());\n      if (r.status() >= 400) failed.push(u.pathname + u.search, u.href);\n    });\n${open}\n    await page.waitForLoadState('networkidle');\n    expect(failed).not.toContain(${q(target)});\n  });`;
  }
  if (rule === 'js-uncaught-error') {
    return `  test(${name}, async ({ page }) => {\n    const errors: string[] = [];\n    page.on('pageerror', (e) => errors.push(e.message));\n${open}\n    await page.waitForLoadState('load');\n    expect(errors).toEqual([]);\n  });`;
  }
  if (rule === 'i18n-page-fails-locale') return saudiTest(name, `      const res = await page.goto(${q(path)});\n      expect(res?.status() ?? 0).toBeLessThan(400);`);
  if (rule === 'i18n-script-error-locale') {
    return saudiTest(name, `      const errors: string[] = [];\n      page.on('pageerror', (e) => errors.push(e.message));\n      await page.goto(${q(path)});\n      await page.waitForLoadState('load');\n      expect(errors).toEqual([]);`);
  }
  if (rule === 'i18n-broken-text-locale') {
    // Only when the text never shows with English settings: then "not shown at all" is the fix.
    const label = /^Shows "(.+)" to visitors with Saudi Arabic settings$/s.exec(f.title)?.[1];
    if (!label || !/ and 0 time\(s\) with English settings/.test(f.actual ?? '')) return null;
    return saudiTest(name, `      await page.goto(${q(path)});\n      await page.waitForLoadState('networkidle');\n      await expect(page.locator('body')).not.toContainText(${q(label)});`);
  }
  if (rule === 'responsive-overflow') {
    return `  test(${name}, async ({ page }) => {\n    await page.setViewportSize({ width: 360, height: 800 });\n${open}\n    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);\n    expect(sideways).toBeLessThanOrEqual(1);\n  });`;
  }
  return null;
}

function fixme(f: ReportFinding, path: string): string {
  const steps = (f.steps ?? []).map((s) => `    // ${s.replace(/\n/g, ' ')}`).join('\n');
  return `  test.fixme(${q(`${f.title} — ${path}`)}, async () => {\n    // Found by Proov (${f.severity}, ${f.category}). Write this check, or keep it as a reminder:\n${steps}\n  });`;
}

/** The most stable way in the target's locator chain, as Playwright code. */
function locatorCode(t: Target): string {
  if (t.testId) return `page.getByTestId(${q(t.testId)})`;
  if (t.role && t.name) return `page.getByRole(${q(t.role)}, { name: ${q(t.name)}, exact: true })`;
  if (t.label) return `page.getByLabel(${q(t.label)}, { exact: true })`;
  if (t.placeholder) return `page.getByPlaceholder(${q(t.placeholder)}, { exact: true })`;
  if (t.text) return `page.getByText(${q(t.text)}, { exact: true })`;
  return `page.locator(${q(t.css)})`;
}

function stepCode(s: FlowStep, origin: string): string {
  const never = neverReplayed(s);
  if (never) return `    // Proov never replays this step: ${never}`;
  switch (s.kind) {
    case 'goto':
      return `    await page.goto(${q(pathOf(s.url, origin))});`;
    case 'click':
      return `    await ${locatorCode(s.target)}.click();`;
    case 'fill':
      return `    await ${locatorCode(s.target)}.fill(${q(s.value)});`;
    case 'select':
      return `    await ${locatorCode(s.target)}.selectOption(${q(s.value)});`;
    case 'press':
      return `    await page.keyboard.press(${q(s.key)});`;
    case 'expect-text':
      return `    await expect(page.getByText(${q(s.text)}).first()).toBeVisible();`;
    case 'expect-url':
      return `    await expect(page).toHaveURL(new RegExp(${q(s.contains.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))}));`;
    case 'expect-order':
      return `    await expect(page.locator('body')).toContainText(new RegExp(${q(s.texts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*'))}, 'i'));`;
    case 'expect-change':
      return '    // Proov also checks here that the page changed after the last step; this export does not.';
    case 'remember':
      return '    // Proov remembers a field\'s value here; this export does not.';
    case 'expect-remembered':
      return '    // Proov also checks here that the remembered value is still shown; this export does not.';
  }
}

/** The project's files, by path. `siteUrl` is the address the scan tested; `flows` are the
 *  site's recorded flows (each becomes a test). */
export function playwrightProject(data: ReportData, scanId: string, siteUrl: string, flows: Flow[] = []): Record<string, string> {
  let origin = '';
  try {
    origin = new URL(siteUrl).origin;
  } catch {
    // a file scan has no site to point tests at
  }
  const host = origin ? new URL(origin).host : 'site';
  const pages = (data.pages ?? []).filter((p) => p.status !== 'not-tested' && p.httpStatus && p.httpStatus < 400);
  const visitor = pages.filter((p) => !p.role);
  const roles = [...new Set([...pages.flatMap((p) => (p.role ? [p.role] : [])), ...flows.flatMap((f) => (f.role ? [f.role] : []))])];
  const bugs = data.findings.filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open' && f.url);
  const bugTests = bugs.map((f) => bugTest(f, pathOf(f.url, origin), origin) ?? fixme(f, pathOf(f.url, origin)));
  const smoke = (list: typeof pages) =>
    `const pages = ${JSON.stringify(list.map((p) => pathOf(p.url, origin)), null, 2)};\n\nfor (const path of pages) {\n  test(\`\${path} loads without a script error\`, async ({ page }) => {\n    const errors: string[] = [];\n    page.on('pageerror', (e) => errors.push(e.message));\n    const res = await page.goto(path);\n    expect(res?.status() ?? 0).toBeLessThan(400);\n    expect(errors).toEqual([]);\n  });\n}\n`;
  const files: Record<string, string> = {
    'package.json': JSON.stringify(
      {
        name: `proov-tests-${host.replace(/[^a-z0-9.-]/gi, '-')}`,
        private: true,
        scripts: { test: 'playwright test' },
        devDependencies: { '@playwright/test': VERSIONS.playwright, '@axe-core/playwright': VERSIONS.axe },
      },
      null,
      2,
    ),
    'playwright.config.ts': `import { defineConfig, devices } from '@playwright/test';\n\n// Generated by Proov from scan ${scanId}.\nexport default defineConfig({\n  testDir: 'tests',\n  use: { baseURL: process.env.BASE_URL ?? ${q(origin)} },\n  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],\n});\n`,
    'tests/pages.spec.ts': `import { expect, test } from '@playwright/test';\n\n// Every public page Proov tested: it loads and throws no script error.\n${smoke(visitor)}`,
    'tests/bugs.spec.ts': `import AxeBuilder from '@axe-core/playwright';\nimport { expect, test } from '@playwright/test';\n\n// One test per open bug Proov confirmed in scan ${scanId}: each fails while the bug is there\n// and passes once it is fixed. test.fixme = needs a person or a flow to check.\ntest.describe('bugs found by Proov', () => {\n${bugTests.join('\n\n') || "  test('no open bugs', () => {});"}\n});\n`,
    'README.md': [
      `# Tests from Proov — ${host}`,
      '',
      `Generated from Proov scan \`${scanId}\`. Keep them in your repository and run them in CI.`,
      '',
      '```bash',
      'npm install',
      'npx playwright install chromium',
      'npx playwright test            # against the site the scan tested',
      'BASE_URL=http://localhost:3000 npx playwright test   # or your local / staging copy',
      '```',
      '',
      '- `tests/pages.spec.ts` — every public page loads without a script error.',
      ...(flows.length ? [`- \`tests/flows.spec.ts\` — ${flows.length} journey(s) you recorded in Proov, step by step.`] : []),
      `- \`tests/bugs.spec.ts\` — ${bugs.length} open bug(s): ${bugTests.filter((t) => !t.includes('test.fixme')).length} checked in code (they fail until fixed), the rest as \`test.fixme\` with Proov's steps.`,
      ...(roles.length
        ? [
            `- \`tests/logged-in.spec.ts\` — pages behind your test login(s): ${roles.join(', ')}. Save each account's session once:`,
            '',
            '```bash',
            ...roles.map((r) => `npx playwright codegen --save-storage=auth/${r}.json ${origin || '<your site>'}   # log in as "${r}", then close the window`),
            '```',
            '',
            'Never commit `auth/` — it holds a live session.',
          ]
        : []),
    ].join('\n'),
    '.gitignore': 'node_modules/\ntest-results/\nplaywright-report/\nauth/\n',
  };
  if (flows.length) {
    files['tests/flows.spec.ts'] = `import { existsSync } from 'node:fs';\nimport { expect, test } from '@playwright/test';\n\n// The journeys recorded in Proov (Sites → Flows), step by step.\n${flows
      .map((f) => {
        const auth = f.role ? `  test.skip(!existsSync(${q(`auth/${f.role}.json`)}), ${q(`Save the "${f.role}" session first — see README`)});\n  test.use({ storageState: ${q(`auth/${f.role}.json`)} });\n` : '';
        return `test.describe(${q(f.name)}, () => {\n${auth}  test(${q(f.name)}, async ({ page }) => {\n    await page.goto(${q(pathOf(f.startUrl, origin))});\n${f.steps.map((s) => stepCode(s, origin)).join('\n')}\n  });\n});`;
      })
      .join('\n\n')}\n`;
  }
  const pageRoles = [...new Set(pages.flatMap((p) => (p.role ? [p.role] : [])))];
  if (pageRoles.length) {
    files['tests/logged-in.spec.ts'] = `import { existsSync } from 'node:fs';\nimport { expect, test } from '@playwright/test';\n\n// Pages only a logged-in account sees. Each account needs its saved session (README).\n${pageRoles
      .map((r) => {
        const list = pages.filter((p) => p.role === r).map((p) => pathOf(p.url, origin));
        return `test.describe(${q(`logged in as ${r}`)}, () => {\n  test.skip(!existsSync(${q(`auth/${r}.json`)}), ${q(`Save the "${r}" session first — see README`)});\n  test.use({ storageState: ${q(`auth/${r}.json`)} });\n  for (const path of ${JSON.stringify(list)}) {\n    test(\`\${path} loads without a script error\`, async ({ page }) => {\n      const errors: string[] = [];\n      page.on('pageerror', (e) => errors.push(e.message));\n      const res = await page.goto(path);\n      expect(res?.status() ?? 0).toBeLessThan(400);\n      expect(errors).toEqual([]);\n    });\n  }\n});`;
      })
      .join('\n\n')}\n`;
  }
  return files;
}

export function playwrightProjectZip(data: ReportData, scanId: string, siteUrl: string, flows: Flow[] = []): Uint8Array {
  const files = playwrightProject(data, scanId, siteUrl, flows);
  const folder = `proov-tests-${scanId.slice(0, 8)}`;
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, body]) => [`${folder}/${name}`, strToU8(body)])), { level: 6 });
}
