#!/usr/bin/env node
/**
 * CI smoke test for the real production web bundle (dist/).
 * Serves dist with the app's Content-Security-Policy from tauri.conf.json, opens the 5-track demo in headless
 * Chromium and checks that alphaTab actually renders the tablature (an SVG appears and "Rendering" goes away).
 *
 *   node scripts/ci-smoke-test.mjs [fixed|nonce] [screenshot.png]
 *
 * "fixed" serves the policy exactly as Tauri now sends it and must pass.
 * "nonce" adds a style-src nonce, which is what Tauri did before `dangerousDisableAssetCspModification`. It shows
 * the failure we fixed, and the script exits 0 either way in that mode.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const mode = process.argv[2] ?? 'fixed';
const shot = process.argv[3] ?? `ci-smoke-${mode}.png`;
const root = resolve('dist');
const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
let directives = Object.entries(conf.app.security.csp).map(([k, v]) => `${k} ${v}`);
if (mode === 'nonce') directives = directives.map((d) => (d.startsWith('style-src') ? `${d} 'nonce-riffforgeci'` : d));
const csp = directives.join('; ');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.sf2': 'application/octet-stream',
  '.sf3': 'application/octet-stream',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    console.log(`[smoke:${mode}]   404 ${url.pathname}`);
    return void res.writeHead(404).end('not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(4173, '127.0.0.1', r));
console.log(`[smoke:${mode}] CSP: ${csp}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
const problems = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

let ok = false;
try {
  await page.goto('http://127.0.0.1:4173/index.html');
  await page.getByRole('button', { name: /Full Rock\/Metal Band/ }).click();
  await page.waitForFunction(
    () => !!document.querySelector('.at-surface svg') && !document.body.innerText.includes('Rendering'),
    null,
    { timeout: 30_000 },
  );
  // Give lazily rendered partials a moment, then inspect what was drawn.
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const texts = [...document.querySelectorAll('.at-surface svg text')].map((t) => (t.textContent ?? '').trim()).filter(Boolean);
    const fonts = [...document.fonts].map((f) => `${f.family}:${f.status}`);
    return {
      svgs: document.querySelectorAll('.at-surface svg').length,
      texts,
      fonts,
      surfaceHeight: document.querySelector('.at-surface')?.getBoundingClientRect().height ?? 0,
    };
  });
  const frets = new Set(info.texts.filter((t) => /^\d{1,2}$/.test(t)));
  const musicFontLoaded = info.fonts.some((f) => /alphatab|bravura/i.test(f) && f.endsWith(':loaded'));
  console.log(`[smoke:${mode}] rendered: ${info.svgs} SVG partial(s), ${info.texts.length} text nodes, surface ${Math.round(info.surfaceHeight)}px tall`);
  console.log(`[smoke:${mode}] fonts: ${info.fonts.join(', ')}`);
  console.log(`[smoke:${mode}] fret numbers drawn: ${[...frets].sort((a, b) => Number(a) - Number(b)).join(' ')}`);
  console.log(`[smoke:${mode}] title/text sample: ${info.texts.filter((t) => !/^\d+$/.test(t)).slice(0, 8).join(' | ')}`);
  // Rhythm Guitar L riff: open D chugs (0) and power chords on frets 1, 3, 5, 7, 8.
  ok = info.svgs > 0 && musicFontLoaded && ['0', '1', '3', '5', '7', '8'].every((f) => frets.has(f));
} catch (err) {
  console.log(`[smoke:${mode}] tablature did NOT render: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
}
// Guitar Pro round trip through the real UI: open a GP8 file from the Home page, then export it again.
if (ok && mode === 'fixed' && existsSync('gp-samples')) {
  const sample = ['guitarpro8_custom-beaming.gp', 'guitarpro7_serenade.gp'].map((f) => `gp-samples/${f}`).find((f) => existsSync(f));
  if (sample) {
    try {
      await page.getByRole('button', { name: 'Home' }).click();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Open song or Guitar Pro file/ }).click()]);
      // Pass it the way Android's picker does: a content id with no file extension.
      await chooser.setFiles({ name: 'msf:1000012345', mimeType: 'application/octet-stream', buffer: readFileSync(sample) });
      await page.waitForFunction(() => document.body.innerText.includes('Imported'), null, { timeout: 15_000 });
      const toast = await page.locator('[role=status]').innerText();
      await page.waitForFunction(() => !!document.querySelector('.at-surface svg') && !document.body.innerText.includes('Rendering'), null, { timeout: 30_000 });
      const frets = await page.evaluate(() => [...document.querySelectorAll('.at-surface svg text')].filter((t) => /^\d{1,2}$/.test((t.textContent ?? '').trim())).length);
      console.log(`[smoke:${mode}] GP import via UI: "${toast}" -> ${frets} fret numbers drawn`);
      await page.getByRole('button', { name: 'More' }).click();
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export .gp' }).click()]);
      const path = await download.path();
      const head = path ? readFileSync(path).subarray(0, 2).toString('latin1') : '';
      console.log(`[smoke:${mode}] GP export via UI: ${download.suggestedFilename()} (${path ? readFileSync(path).length : 0} bytes, zip=${head === 'PK'})`);
      ok = frets > 0 && head === 'PK' && download.suggestedFilename().endsWith('.gp');
    } catch (err) {
      console.log(`[smoke:${mode}] Guitar Pro UI flow failed: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      ok = false;
    }
  }
}
// Drum kits: render every built-in kit offline in the real bundle and check each one sounds, and differently.
if (ok && mode === 'fixed') {
  try {
    await page.goto('http://127.0.0.1:4173/index.html?selftest');
    await page.waitForFunction(() => typeof window.__riffforgeSelfTest === 'function', null, { timeout: 15_000 });
    const results = await page.evaluate(() => window.__riffforgeSelfTest());
    const db = (x) => (x > 0 ? (20 * Math.log10(x)).toFixed(0) : '-inf');
    let kitsOk = results.length === 5;
    for (const r of results) {
      const src = r.status.state === 'ready' ? `${r.status.source}, ${r.status.samples} samples` : r.status.state;
      console.log(`[smoke:${mode}] kit ${r.kit.padEnd(7)} (${src}) peak ${r.peak.toFixed(2)}`);
      console.log(`[smoke:${mode}]     ${r.pieces.map((p) => `${p.note}:${db(p.rms)}dB/${(p.zcr * 1000).toFixed(0)}zc/${p.ringMs}ms`).join('  ')}`);
      const expected = 'ready';
      const sounds = r.peak > 0.05 && r.peak < 2 && r.pieces.every((p) => p.rms > 0.002);
      if (r.status.state !== expected || !sounds) {
        console.log(`[smoke:${mode}]     ^ FAILED (status ${r.status.state}, expected ${expected}; every piece audible: ${sounds})`);
        kitsOk = false;
      }
    }
    // Switching kits shouldn't jump in volume: kick + snare loudness within 4 dB of the Rock kit.
    const backbeatDb = (r) => {
      const ks = r.pieces.filter((p) => p.note === 36 || p.note === 38);
      return 10 * Math.log10(ks.reduce((s, p) => s + p.rms * p.rms, 0) / ks.length);
    };
    const rockDb = backbeatDb(results[0]);
    for (const r of results) {
      const diff = backbeatDb(r) - rockDb;
      console.log(`[smoke:${mode}] kit ${r.kit.padEnd(7)} kick+snare loudness ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} dB vs Rock`);
      if (Math.abs(diff) > 4) kitsOk = false;
    }
    for (let i = 0; i < results.length; i++) {
      for (let j = i + 1; j < results.length; j++) {
        const a = results[i].pieces;
        const b = results[j].pieces;
        const d = a.reduce((s, p, k) => s + Math.abs(Math.log(p.rms / b[k].rms)) + Math.abs(Math.log((p.zcr + 1e-4) / (b[k].zcr + 1e-4))), 0) / a.length;
        if (d < 0.15) {
          console.log(`[smoke:${mode}] kits ${results[i].kit} and ${results[j].kit} sound almost the same (difference ${d.toFixed(3)})`);
          kitsOk = false;
        }
      }
    }
    console.log(`[smoke:${mode}] drum kits: ${kitsOk ? 'all 5 render and differ' : 'FAILED'}`);
    ok = kitsOk;
  } catch (err) {
    console.log(`[smoke:${mode}] drum kit self-test failed: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    ok = false;
  }
}
// Mix balance: bounce the demo song offline, every track alone and all together, with each drum kit.
if (ok && mode === 'fixed') {
  try {
    const power = (xs) => 10 * Math.log10(xs.reduce((s, x) => s + 10 ** (x / 10), 0));
    let mixOk = true;
    for (const kit of ['rock', 'metal', 'jazz', 'pop', 'electro']) {
      const m = await page.evaluate((k) => window.__riffforgeMixTest(k), kit);
      const drums = m.stems.find((s) => s.kind === 'drums');
      const guitars = power(m.stems.filter((s) => /Rhythm/.test(s.name)).map((s) => s.loudness));
      const balance = drums.loudness - guitars;
      console.log(
        `[smoke:${mode}] mix ${kit.padEnd(7)} drums ${balance >= 0 ? '+' : ''}${balance.toFixed(1)} dB vs rhythm guitars | ` +
          m.stems.map((s) => `${s.name} ${s.loudness.toFixed(1)}`).join(', ') +
          ` | mix ${m.mixPreLimiter.toFixed(1)} -> ${m.mixPostLimiter.toFixed(1)} after limiter (drums add ${m.drumsPostLimiter.toFixed(1)}), limiter avg ${m.limiterAvgGr.toFixed(1)} dB / p95 ${m.limiterP95Gr.toFixed(1)} dB, peak ${m.peak.toFixed(2)}`,
      );
      // Drums should sit just under the pair of rhythm guitars (rock mix balance), for every kit.
      if (balance < -4 || balance > 0.5) mixOk = false;
    }
    for (const g of [0.6, 0.45, 0.3]) {
      const m = await page.evaluate(([k, mg]) => window.__riffforgeMixTest(k, mg), ['rock', g]);
      console.log(
        `[smoke:${mode}] master ${g}: mix -> ${m.mixPostLimiter.toFixed(1)} after limiter (drums add ${m.drumsPostLimiter.toFixed(1)}), limiter avg ${m.limiterAvgGr.toFixed(1)} dB / p95 ${m.limiterP95Gr.toFixed(1)} dB`,
      );
    }
    console.log(`[smoke:${mode}] mix balance: ${mixOk ? 'drums sit level with the guitars' : 'FAILED'}`);
    ok = mixOk;
  } catch (err) {
    console.log(`[smoke:${mode}] mix test failed: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
    ok = false;
  }
}
await page.screenshot({ path: shot, fullPage: false });
for (const p of problems.slice(0, 15)) console.log(`[smoke:${mode}]   ${p}`);
await browser.close();
server.close();

if (mode === 'fixed' && !ok) {
  console.error(`[smoke:${mode}] FAILED`);
  process.exit(1);
}
console.log(`[smoke:${mode}] ${ok ? 'PASSED' : 'failed as expected for this mode'}`);
