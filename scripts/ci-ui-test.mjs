#!/usr/bin/env node
/**
 * End-to-end UI test of the production bundle (dist/) in headless Chromium, on a desktop and a phone viewport.
 * Drives the real interface the way a user would and fails on any broken interaction or page error.
 *
 *   node scripts/ci-ui-test.mjs
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';
import { lintDesign } from './design-lint.mjs';

const root = resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.otf': 'font/otf', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(4175, '127.0.0.1', r));
const browser = await chromium.launch();
let failures = 0;

function check(cond, msg) {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures += 1;
}

// ------------------------------------------------------------------------------------------------ design guardrails
// Static anti-drift check (DESIGN.md): banned radii, shadows, palettes, gradients, blur, emoji, hover-hiding.
console.log('--- design guardrails');
{
  const problems = lintDesign();
  for (const p of problems) console.log(`     ${p}`);
  check(problems.length === 0, `no banned styling in src/ (${problems.length} violation(s))`);
}
// The locked theme must really drop the default palette and soft radii from the built CSS.
{
  const assets = join(root, 'assets');
  const css = existsSync(assets) ? (await import('node:fs')).readdirSync(assets).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n') : '';
  check(css.length > 0, 'the built stylesheet exists');
  check(!/--color-(?:indigo|purple|violet|blue|slate|gray)-\d/.test(css), 'the built CSS has no default palette variables');
  check(!/\.rounded-(?:xl|2xl)\b/.test(css) && !/\.shadow-2xl\b/.test(css), 'the built CSS has no soft radius or shadow utilities');
}

const tabTexts = (page) => page.evaluate(() => [...document.querySelectorAll('.at-surface svg text')].map((t) => (t.textContent ?? '').trim()));
const waitTab = (page) =>
  page.waitForFunction(() => !!document.querySelector('.at-surface svg') && !document.body.innerText.includes('Rendering'), null, { timeout: 30_000 });
const hasTabText = (page, text) =>
  page
    .waitForFunction((t) => [...document.querySelectorAll('.at-surface svg text')].some((n) => (n.textContent ?? '').trim() === t), text, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
const rulerBars = (page) => page.locator('[data-testid="arrangement"] button[title^="Bar "]').count();
const drumHits = (page) => page.locator('.drum-cell span').count();

async function step(name, fn) {
  try {
    await fn();
  } catch (err) {
    check(false, `${name}: ${String(err?.message ?? err).split('\n')[0]}`);
  }
}

async function run(label, options, flow) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:4175/index.html');
  console.log(`--- ${label}`);
  await flow(page);
  check(errors.length === 0, `${label}: no page errors${errors.length ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`);
  await ctx.close();
}

// ------------------------------------------------------------------------------------------------ desktop
await run('desktop', { viewport: { width: 1440, height: 900 } }, async (page) => {
  await step('open template', async () => {
    await page.getByTestId('template-full-band').click();
    await waitTab(page);
    check(true, 'template opens on the editor with tablature drawn');
  });

  await step('select a note and type a fret', async () => {
    const fives = page.locator('.at-surface svg text').filter({ hasText: /^5$/ });
    const box = await fives.nth(2).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(200);
    const status = await page.getByTestId('tab-toolbar').innerText();
    check(/Bar \d+ · Beat \d+ · String \d/.test(status) && !status.includes('Beat 1 · String 6'), `clicking a note moves the cursor (${status.split('\n').pop()})`);
    const nines = (await tabTexts(page)).filter((t) => t === '9').length;
    await page.keyboard.press('9');
    await page.waitForTimeout(700);
    await waitTab(page);
    const after = (await tabTexts(page)).filter((t) => t === '9').length;
    check(after === nines + 1, `typing 9 writes fret 9 (${nines} → ${after})`);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    await waitTab(page);
    const undone = (await tabTexts(page)).filter((t) => t === '9').length;
    check(undone === nines, `Ctrl+Z undoes it (${undone})`);
  });

  await step('technique toggle', async () => {
    const before = (await tabTexts(page)).filter((t) => t === 'H').length;
    await page.getByRole('button', { name: 'H/P' }).first().click();
    await waitTab(page);
    await page.waitForTimeout(300);
    const after = await page.getByRole('button', { name: 'H/P' }).first().getAttribute('aria-pressed');
    check(after === 'true', `H/P chip turns on for the note under the cursor (H marks ${before})`);
    await page.keyboard.press('Control+z');
  });

  await step('fast entry: auto-advance, power chord, repeat', async () => {
    const status = async () => (await page.getByTestId('tab-toolbar').innerText()).split('\n').find((l) => l.includes('Beat')) ?? '';
    await page.getByTestId('add-bar-end').click();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown');
    await page.getByTestId('auto-advance').click();
    check((await page.getByTestId('auto-advance').getAttribute('aria-pressed')) === 'true', 'the Auto toggle turns auto-advance on');
    const zeros = (await tabTexts(page)).filter((t) => t === '0').length;
    await page.keyboard.press('0');
    await page.waitForTimeout(150);
    check((await status()).includes('Beat 2'), `typing 0 writes a fret and moves on (${await status()})`);
    await page.keyboard.press('1');
    await page.waitForTimeout(200);
    check((await status()).includes('Beat 2'), 'a 1 waits for a possible second digit');
    await page.keyboard.press('2');
    await page.waitForTimeout(150);
    check((await status()).includes('Beat 3'), `1 then 2 writes fret 12 and moves on (${await status()})`);
    await page.keyboard.press('p');
    await page.waitForTimeout(150);
    check((await status()).includes('Beat 4'), 'P stamps a power chord and moves on');
    await page.keyboard.press('/');
    await waitTab(page);
    await page.waitForTimeout(300);
    check((await status()).includes('Beat 5'), '/ repeats the previous beat and moves on');
    const twelves = (await tabTexts(page)).filter((t) => t === '12').length;
    const after = (await tabTexts(page)).filter((t) => t === '0').length;
    check(twelves >= 1 && after >= zeros + 1, `the riff is in the tab (12s: ${twelves}, 0s: ${zeros} → ${after})`);
    await page.getByTestId('auto-advance').click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('x');
    await page.waitForTimeout(150);
    check((await page.getByRole('button', { name: 'X', exact: true }).first().getAttribute('aria-pressed')) === 'true', 'X marks a dead note');
    await page.keyboard.press('b');
    await page.keyboard.press('b');
    await page.waitForTimeout(150);
    check(await page.getByRole('button', { name: 'Bend Full' }).first().isVisible(), 'B pressed twice sets a full bend (½ → Full)');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+N');
    await page.keyboard.press('v');
    await waitTab(page);
    await page.waitForTimeout(300);
    const texts = await tabTexts(page);
    check(texts.some((t) => /P\.H\./.test(t)), 'Shift+N adds a pinch harmonic (P.H. in the tab)');
  });

  await step('custom tuning', async () => {
    const select = page.locator('select[aria-label="Tuning"]').first();
    await select.selectOption('__custom__');
    check(await page.getByTestId('tuning-editor').isVisible(), 'Custom… opens the tuning editor');
    const before = await page.getByTestId('tuning-string-6').innerText();
    await page.getByRole('button', { name: 'String 6 down a semitone' }).click();
    const after = await page.getByTestId('tuning-string-6').innerText();
    check(before !== after, `a string goes down a semitone (${before} → ${after})`);
    await page.getByTestId('tuning-apply').click();
    const label = await select.locator('option:checked').innerText();
    check(/Custom|Drop/.test(label), `the track takes the new tuning (${label})`);
    await page.keyboard.press('Control+z');
  });

  await step('tempo', async () => {
    await page.getByTestId('tempo-button').click();
    await page.getByTestId('bpm-input').fill('150');
    await page.getByTestId('bpm-input').press('Enter');
    await page.keyboard.press('Escape');
    const text = await page.getByTestId('tempo-button').innerText();
    check(text.includes('150'), `tempo can be typed (${text.replace(/\s+/g, ' ')})`);
  });

  await step('bars', async () => {
    const before = await rulerBars(page);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-insert').click();
    const afterInsert = await rulerBars(page);
    check(afterInsert === before + 1, `Insert bar after adds a bar (${before} → ${afterInsert})`);
    await page.getByTestId('add-bar-end').click();
    check((await rulerBars(page)) === before + 2, 'the + at the end of the ruler adds a bar');
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-delete').click();
    check((await rulerBars(page)) === before + 1, 'Delete bar removes the selected bar');
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    check((await rulerBars(page)) === before + 2, 'the toast Undo brings it back');
  });

  await step('copy, paste and duplicate bars', async () => {
    const ruler = page.getByTestId('ruler');
    const barBox = async (n) => page.locator('[data-testid="ruler"] button[title^="Bar "]').nth(n - 1).boundingBox();
    const before = await rulerBars(page);
    // Drag along the ruler from bar 1 to bar 2.
    const b1 = await barBox(1);
    const b2 = await barBox(2);
    await page.mouse.move(b1.x + 10, b1.y + b1.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + 10, b2.y + b2.height / 2, { steps: 4 });
    await page.mouse.up();
    const label = await page.getByTestId('bar-menu').first().innerText();
    check(/Bars 1–2/.test(label), `dragging along the ruler selects bars 1–2 (${label.replace(/\s+/g, ' ')})`);
    await page.keyboard.press('Control+c');
    check((await page.getByRole('status').innerText()).includes('Copied bars 1–2'), 'Ctrl+C copies them');
    const last = await barBox(before);
    await page.mouse.click(last.x + 10, last.y + last.height / 2);
    await page.keyboard.press('Control+v');
    const afterPaste = await rulerBars(page);
    check(afterPaste === before + 1, `Ctrl+V on the last bar pastes 2 bars and extends the song (${before} → ${afterPaste})`);
    check(/Bars \d+–\d+/.test(await page.getByTestId('bar-menu').first().innerText()), 'the pasted bars are selected');
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-duplicate').click();
    check((await rulerBars(page)) === afterPaste + 2, 'Duplicate inserts a copy after the selection');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    check((await rulerBars(page)) === before, 'undo removes the pasted and duplicated bars');
    void ruler;
  });

  await step('add and delete a track', async () => {
    await page.getByTestId('add-track').click();
    await page.getByRole('radio', { name: /Bass/ }).click();
    await page.getByTestId('add-track-confirm').click();
    const added = page.getByTestId('track-name-Bass 6');
    check(await added.isVisible(), 'Add track creates "Bass 6" and selects it');
    await page.getByRole('button', { name: 'Bass 6 options' }).click();
    await page.getByRole('menuitem', { name: 'Delete track' }).click();
    check((await page.getByTestId('track-name-Bass 6').count()) === 0, 'Delete track removes it');
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    check((await page.getByTestId('track-name-Bass 6').count()) === 1, 'Undo restores the track');
  });

  await step('rename track and project', async () => {
    await page.getByTestId('track-name-Lead Guitar').dblclick();
    await page.locator('#rename-input').fill('Solo');
    await page.locator('#rename-input').press('Enter');
    check((await page.getByTestId('track-name-Solo').count()) === 1, 'double-clicking a track header renames it');
    await page.getByTestId('project-title').click();
    await page.locator('#rename-input').fill('UI Test Song');
    await page.locator('#rename-input').press('Enter');
    check((await page.getByTestId('project-title').innerText()).includes('UI Test Song'), 'the project title can be renamed');
  });

  await step('drums', async () => {
    await page.getByTestId('track-name-Drums').click();
    await page.getByTestId('lower-edit').click();
    await page.waitForSelector('[data-testid="drum-toolbar"]');
    const before = await drumHits(page);
    const empty = page.locator('.drum-cell:not(:has(span))').first();
    await empty.click();
    check((await drumHits(page)) === before + 1, `clicking an empty grid cell adds a hit (${before} → ${await drumHits(page)})`);
    await page.keyboard.press('Control+z');
    check((await drumHits(page)) === before, 'undo removes it');
    await page.getByTestId('lower-sound').click();
    await page.getByTestId('kit-metal').click();
    check((await page.getByTestId('kit-metal').getAttribute('aria-pressed')) === 'true', 'choosing the Metal kit selects it');
    check((await page.getByTestId('track-Drums').getAttribute('title'))?.includes('Metal') ?? false, 'the track header shows the new kit');
  });

  await step('mixer', async () => {
    await page.getByTestId('lower-mixer').click();
    const fader = page.getByRole('slider', { name: 'Drums volume' });
    const before = Number(await fader.getAttribute('aria-valuenow'));
    await fader.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const after = Number(await fader.getAttribute('aria-valuenow'));
    check(after === before - 2, `the fader responds to the keyboard (${before} → ${after})`);
    await page.getByRole('button', { name: 'Mute Drums' }).click();
    check((await page.getByRole('button', { name: 'Mute Drums' }).getAttribute('aria-pressed')) === 'true', 'mute toggles');
  });

  await step('transport', async () => {
    await page.getByTestId('play').click();
    const moving = await page
      .waitForSelector('[data-playhead-x]', { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check(moving, 'Play starts playback and the playhead appears');
    await page.getByTestId('play').click();
    check((await page.getByTestId('play').getAttribute('aria-pressed')) === 'false', 'Play again pauses');
    await page.keyboard.press('Home');
    const pos = await page.getByLabel('Position (bar.beat)').innerText();
    check(pos.startsWith('1.'), `Home goes back to bar 1 (${pos})`);
  });

  await step('shortcuts dialog', async () => {
    await page.keyboard.press('Shift+Slash');
    check(await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).isVisible(), '? opens the shortcuts list');
    await page.keyboard.press('Escape');
    check((await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).count()) === 0, 'Escape closes it');
  });

  await step('home', async () => {
    await page.getByTestId('nav-projects').click();
    check(await page.getByText('UI Test Song').first().isVisible(), 'the renamed project is listed under Recent');
    await page.getByTestId('continue').click();
    check(await page.getByTestId('project-title').isVisible(), 'Continue reopens the studio');
  });
});

// ------------------------------------------------------------------------------------------------ phone
await run('phone', { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, async (page) => {
  await step('new empty project', async () => {
    await page.getByTestId('new-empty').tap();
    await page.locator('#np-title').fill('Phone Song');
    await page.getByTestId('create-project').tap();
    check(await page.getByTestId('arrangement').isVisible(), 'Create project opens the Tracks view');
    check((await page.getByTestId('project-title').innerText()).includes('Phone Song'), 'with the chosen title');
  });

  await step('tap a bar twice to edit it', async () => {
    const lane = page.locator('[data-lane]').first();
    const box = await lane.boundingBox();
    await page.touchscreen.tap(box.x + 100, box.y + box.height / 2);
    await page.waitForTimeout(150);
    await page.touchscreen.tap(box.x + 100, box.y + box.height / 2);
    await waitTab(page);
    check(await page.getByTestId('note-keypad').isVisible(), 'the second tap opens the editor with the note keypad');
  });

  await step('write notes with the keypad', async () => {
    // Frets above the bar count, so bar numbers can't be mistaken for them.
    await page.getByRole('button', { name: 'Fret 11', exact: true }).tap();
    check(await hasTabText(page, '11'), 'tapping fret 11 writes an 11 in the tab');
    await page.getByRole('button', { name: 'Insert beat' }).tap();
    check((await page.getByRole('button', { name: 'Fret 13', exact: true }).count()) === 0, 'the fret pad starts at 0–12');
    await page.getByTestId('fret-octave').tap();
    check(await page.getByRole('button', { name: 'Fret 24', exact: true }).isVisible(), 'the +12 key shows frets 12–24 without scrolling');
    await page.getByRole('button', { name: 'Fret 13', exact: true }).tap();
    check(await hasTabText(page, '13'), 'insert + fret 13 writes the next note');
    // Rhythm and technique keys are on screen together: no mode switch.
    check(await page.getByRole('button', { name: '1/16', exact: true }).isVisible(), 'the rhythm keys are visible');
    await page.getByRole('button', { name: 'PM', exact: true }).tap();
    check(await hasTabText(page, 'P.M.'), 'the PM key adds a palm mute');
    const keypad = await page.getByTestId('note-keypad').boundingBox();
    const keys = await page.getByTestId('note-keypad').locator('button').evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => Math.min(r.width, r.height)),
    );
    check(keys.length > 0 && Math.min(...keys) >= 39.5, `every keypad key is at least 40 px (smallest ${Math.min(...keys).toFixed(1)} px)`);
    check(keypad && keypad.width <= 412, 'the keypad fits the phone width');
  });

  await step('more menu and sheets', async () => {
    await page.getByTestId('more-menu').tap();
    check(await page.getByTestId('export-gp').isVisible(), 'the More menu shows the export options');
    await page.getByRole('button', { name: 'Close More' }).tap();
    await page.getByTestId('tempo-button').tap();
    check(await page.getByTestId('bpm-input').isVisible(), 'the tempo display opens the tempo sheet');
    await page.getByRole('button', { name: 'Close Tempo' }).tap();
  });

  await step('other tabs', async () => {
    await page.getByTestId('tab-sound').tap();
    check(await page.getByTestId('pedalboard').isVisible(), 'Sound shows the pedalboard for a guitar');
    await page.getByTestId('tab-mixer').tap();
    check(await page.getByTestId('mixer').isVisible(), 'Mixer shows the channel strips');
    await page.getByTestId('tab-tracks').tap();
    await page.getByTestId('track-name-Drums').tap();
    await page.getByTestId('tab-sound').tap();
    check(await page.getByTestId('kit-picker').isVisible(), 'with Drums selected, the Kit tab shows the kit picker');
  });

  await step('back button', async () => {
    await page.getByTestId('more-menu').tap();
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(300);
    check((await page.getByTestId('export-gp').count()) === 0 && (await page.getByTestId('project-title').isVisible()), 'Back closes the open menu first');
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(300);
    check(await page.getByTestId('home').isVisible(), 'Back again returns to the project list');
    await page.getByTestId('continue').tap();
  });

  await step('back to projects', async () => {
    await page.getByTestId('nav-projects').tap();
    check(await page.getByText('Phone Song').first().isVisible(), 'the project appears under Recent');
  });
});

await browser.close();
server.close();
console.log(failures === 0 ? 'ALL UI CHECKS PASSED' : `${failures} UI CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
