#!/usr/bin/env node
/**
 * Captures every screen of the production bundle (dist/) on a phone and a desktop viewport, for design review.
 * Each step is independent: a step that fails is logged and the tour continues.
 *
 *   node scripts/ci-screenshots.mjs <outDir>
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const outDir = resolve(process.argv[2] ?? 'screens');
mkdirSync(outDir, { recursive: true });
const root = resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.otf': 'font/otf', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(4174, '127.0.0.1', r));

const browser = await chromium.launch();
const report = [];

async function tour(name, contextOptions, steps) {
  const ctx = await browser.newContext(contextOptions);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.goto('http://127.0.0.1:4174/index.html');
  await page.waitForTimeout(800);
  let n = 0;
  for (const [label, action] of steps) {
    n += 1;
    const file = `${name}-${String(n).padStart(2, '0')}-${label}.png`;
    try {
      await action(page);
      await page.waitForTimeout(450);
      await page.screenshot({ path: join(outDir, file) });
      report.push(`ok    ${file}`);
    } catch (err) {
      report.push(`FAIL  ${file}: ${String(err?.message ?? err).split('\n')[0]}`);
      await page.keyboard.press('Escape').catch(() => {});
    }
  }
  for (const e of errors.slice(0, 10)) report.push(`      ${name} ${e}`);
  await ctx.close();
}

const waitTab = (page) =>
  page.waitForFunction(() => !!document.querySelector('.at-surface svg') && !document.body.innerText.includes('Rendering'), null, { timeout: 30_000 });
const click = (page, role, name, opts = {}) => page.getByRole(role, { name, ...opts }).first().click({ timeout: 5000 });
const steps = (await import(resolve('scripts/screens-tour.mjs'))).default({ waitTab, click });

await tour('phone', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }, steps.phone);
await tour('desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, steps.desktop);
await tour('landscape', { viewport: { width: 915, height: 412 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }, steps.landscape ?? []);
await tour('tablet', { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1, hasTouch: true }, steps.tablet ?? steps.desktop);
await tour('small', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }, steps.small ?? []);
await tour('landscape-small', { viewport: { width: 800, height: 360 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }, steps['landscape-small'] ?? []);

writeFileSync(join(outDir, 'report.txt'), report.join('\n') + '\n');
console.log(report.join('\n'));
await browser.close();
server.close();
