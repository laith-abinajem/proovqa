// Throwaway research script: screenshots of qa.tech public pages. Deleted after use.
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = '/home/laith/ai-qa/docs/research/competitors/qa-tech-ux';
const SCR = process.argv[2];
const mode = process.argv[3] ?? 'pages';
mkdirSync(OUT, { recursive: true });
mkdirSync(join(SCR, 'slices'), { recursive: true });

const pages: Array<[string, string, boolean]> = [
  ['home', 'https://qa.tech/', true],
  ['product', 'https://qa.tech/product', true],
  ['product-pr-testing', 'https://qa.tech/product/pr-testing', true],
  ['solutions-qa-testers', 'https://qa.tech/solutions/qa-testers', true],
  ['pricing', 'https://qa.tech/pricing', true],
  ['product-quality-audit', 'https://qa.tech/product-quality-audit', true],
  ['docs-knowledge-graph', 'https://docs.qa.tech/core-concepts/knowledge-graph', false],
  ['docs-regression-review-agent', 'https://docs.qa.tech/regression-testing/regression-review-agent', false],
];

async function settle(page: import('playwright').Page) {
  const h = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 600) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1200);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

if (mode === 'pages') {
  for (const [name, url, full] of pages) {
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
    } catch (e) {
      console.log('goto timeout', name, String(e).slice(0, 120));
    }
    await settle(page);
    await page.screenshot({ path: join(OUT, `${name}--viewport.png`) });
    if (full) {
      await page.screenshot({ path: join(OUT, `${name}--full.png`), fullPage: true });
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0, i = 0; y < h; y += 900, i++) {
        await page.screenshot({ path: join(SCR, 'slices', `${name}-${String(i).padStart(2, '0')}.png`), fullPage: true, clip: { x: 0, y, width: 1440, height: Math.min(900, h - y) } });
      }
      writeFileSync(join(SCR, 'slices', `${name}.txt`), await page.evaluate(() => document.body.innerText));
    }
    console.log('done', name);
  }
}

if (mode === 'sheet') {
  const dir = join(SCR, 'dl');
  const files = readdirSync(dir).sort();
  for (let s = 0; s * 12 < files.length; s++) {
    const chunk = files.slice(s * 12, s * 12 + 12);
    const html = `<body style="margin:0;background:#888;font:12px sans-serif"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px">${chunk
      .map((f) => `<div style="background:#fff"><div style="padding:2px 4px">${f}</div><img src="file://${join(dir, f)}" style="width:100%;height:330px;object-fit:contain;background:#eee"></div>`)
      .join('')}</div></body>`;
    const sheetPath = join(SCR, `sheet-${s}.html`);
    writeFileSync(sheetPath, html);
    await page.goto(`file://${sheetPath}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SCR, `sheet-${s}.png`), fullPage: true });
  }
}

if (mode === 'hero') {
  mkdirSync(join(SCR, 'hero'), { recursive: true });
  await page.goto('https://qa.tech/', { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const tabs = ['Explore and improve test coverage', 'Verify every change on a PR', 'Run tests, find broken flows', 'Test mobile apps'];
  await page.evaluate((label) => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    let el: HTMLElement | null = btn ?? null;
    while (el && el.getBoundingClientRect().height < 550) el = el.parentElement;
    el?.setAttribute('data-shot', 'hero');
  }, tabs[0]);
  const box = page.locator('[data-shot="hero"]');
  console.log('container', await box.count(), await box.first().boundingBox());
  for (let t = 0; t < tabs.length; t++) {
    await page.locator('button', { hasText: tabs[t] }).first().click();
    for (const wait of [2500, 6000, 12000]) {
      await page.waitForTimeout(wait === 2500 ? 2500 : wait - (wait === 6000 ? 2500 : 6000));
      await box.first().screenshot({ path: join(SCR, 'hero', `tab${t}-${wait}.png`) });
    }
    console.log('tab', t, (await box.first().innerText()).slice(0, 600).replace(/\n+/g, ' | '));
  }
  // feature grid: PR comment, debugging insights, issues table
  for (const [name, text] of [['grid-chat', 'Build tests in plain English'], ['grid-pr', 'Context-aware PR reviews'], ['grid-debug', 'Detailed debugging insights']] as const) {
    await page.evaluate(([n, label]) => {
      const h = [...document.querySelectorAll('h1,h2,h3,h4,h5,p,div,span')].find((e) => e.children.length === 0 && e.textContent?.trim() === label) as HTMLElement | undefined;
      let el: HTMLElement | null = h ?? null;
      while (el && el.getBoundingClientRect().height < 480) el = el.parentElement;
      el?.setAttribute('data-shot', n);
    }, [name, text]);
    const el = page.locator(`[data-shot="${name}"]`);
    if (!(await el.count())) { console.log('missing', name); continue; }
    await el.scrollIntoViewIfNeeded();
    await page.waitForTimeout(3000);
    console.log(name, await el.boundingBox());
    await el.screenshot({ path: join(SCR, 'hero', `${name}.png`) }).catch((e) => console.log('fail', name, String(e).slice(0, 100)));
  }
}

await browser.close();
