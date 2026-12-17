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
  check(/data-theme=["']?paper/.test(css) && /data-theme=["']?steel/.test(css), 'the built CSS carries the Paper and Steel themes');
  check(!/#ff8a1f|#0d0e11|#08090b/i.test(css), 'the built CSS has no neon orange or pitch-black surfaces left');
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
const rulerBar = (page, n, modifiers) => page.locator('[data-testid="ruler"] button[title^="Bar "]').nth(n - 1).click({ modifiers });
const toastText = (page) => page.getByRole('status').innerText().catch(() => '');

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
const themeOf = (page) => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, localStorage.getItem('riffforge_theme')]);

await run('desktop', { viewport: { width: 1440, height: 900 } }, async (page) => {
  await step('themes', async () => {
    const [first, bg] = await themeOf(page);
    check(first === 'graphite' && bg === 'rgb(27, 28, 31)', `Graphite is the default theme (${first}, ${bg})`);
    await page.getByTestId('theme-paper').click();
    const [paper, paperBg, saved] = await themeOf(page);
    check(paper === 'paper' && paperBg === 'rgb(242, 239, 233)' && saved === 'paper', `the Home header switches to Paper (${paperBg}) and saves it`);
    await page.reload();
    check((await themeOf(page))[0] === 'paper', 'the theme survives a reload');
    await page.getByTestId('theme-steel').click();
    check((await themeOf(page))[1] === 'rgb(33, 34, 36)', 'Steel');
    await page.getByTestId('theme-graphite').click();
  });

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

  await step('tempo from a bar, and a ramp', async () => {
    await rulerBar(page, 3);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-tempo').click();
    const field = page.getByLabel('Tempo from this bar (BPM)', { exact: true });
    await field.fill('170');
    await field.press('Enter');
    await page.getByTestId('tempo-set-from').click();
    check((await page.getByTestId('ruler').innerText()).includes('♩170'), 'Set tempo from bar 3 marks the ruler (♩170)');
    check((await page.getByTestId('tempo-button').innerText()).includes('170'), 'the LCD shows the tempo of the selected bar');
    await rulerBar(page, 4);
    await rulerBar(page, 6, ['Shift']);
    await page.getByTestId('tempo-button').click();
    check(await page.getByTestId('tempo-ramp').isVisible(), 'with bars 4–6 selected the tempo popover offers a ramp');
    await page.getByLabel('Ramp end tempo (BPM)', { exact: true }).fill('200');
    await page.getByLabel('Ramp end tempo (BPM)', { exact: true }).press('Enter');
    await page.getByTestId('tempo-ramp').click();
    await page.keyboard.press('Escape');
    const marks = ((await page.getByTestId('ruler').innerText()).match(/♩\d+/g) ?? []).join(' ');
    check(marks.includes('♩185') && marks.includes('♩200'), `the ramp steps once per bar (${marks})`);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    check(!(await page.getByTestId('ruler').innerText()).includes('♩'), 'undo removes the ramp and the tempo change');
  });

  await step('section markers and notes', async () => {
    await rulerBar(page, 1);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-section').click();
    await page.getByRole('button', { name: 'Section Intro', exact: true }).click();
    await page.keyboard.press('Escape');
    check((await page.getByTestId('section-flag-0').innerText()).toLowerCase().includes('intro'), 'a section marker appears on the ruler');
    await rulerBar(page, 3);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-section').click();
    await page.getByTestId('section-custom').fill('Gallop');
    await page.getByTestId('section-custom').press('Enter');
    await page.getByTestId('bar-note').fill('palm mute loosely');
    await page.getByTestId('bar-note-save').click();
    await page.keyboard.press('Escape');
    check((await page.getByTestId('section-flag-1').innerText()).toLowerCase().includes('gallop'), 'a custom section name works');
    check((await page.getByTestId('bar-note-2').innerText()).includes('palm mute'), 'the bar note shows on the ruler');
    await page.getByTestId('section-flag-0').click();
    check(/Bars 1–2/.test(await page.getByTestId('bar-menu').first().innerText()), 'one click on a section selects its bars');
    const before = await rulerBars(page);
    await page.getByTestId('sections-menu').click();
    await page.getByTestId('sections-duplicate').click();
    check((await rulerBars(page)) === before + 2 && (await page.getByTestId('section-flag-1').innerText()).toLowerCase().includes('intro'), 'Duplicate Intro inserts a copy of the section');
    await page.getByTestId('sections-menu').click();
    await page.getByTestId('sections-item-2').click();
    check(/Bars 5–/.test(await page.getByTestId('bar-menu').first().innerText()), 'the Sections menu jumps to and selects a section');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
    check((await rulerBars(page)) === before && (await page.locator('[data-testid^="section-flag-"]').count()) === 0, 'undo removes the markers, the note and the copy');
  });

  await step('transpose and harmonize', async () => {
    await page.getByTestId('track-name-Rhythm Guitar L').click();
    await rulerBar(page, 1);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-transpose').click();
    check(await page.getByTestId('transpose-dialog').isVisible(), 'Transpose… opens the transpose dialog');
    await page.getByRole('button', { name: 'Increase Semitones by 1', exact: true }).click();
    await page.getByRole('button', { name: 'Increase Semitones by 1', exact: true }).click();
    await page.getByTestId('transpose-apply').click();
    check((await toastText(page)).includes('Transposed Rhythm Guitar L in bar 1 +2'), `transpose reports what it did (${await toastText(page)})`);
    await page.keyboard.press('Control+z');
    const tracks = await page.locator('[data-testid^="track-name-"]').count();
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-harmonize').click();
    check(await page.getByTestId('harmonize-dialog').isVisible(), 'Harmonize… opens the harmonizer');
    await page.getByTestId('harmony-target').selectOption('__new__');
    await page.getByTestId('harmonize-apply').click();
    check((await page.locator('[data-testid^="track-name-"]').count()) === tracks + 1 && (await page.getByTestId('track-name-Rhythm Guitar L Harmony').count()) === 1, 'harmonizing into a new track adds "Rhythm Guitar L Harmony"');
    check(/Harmony on .*: \d+ notes/.test(await toastText(page)), `the harmonizer reports the notes written (${await toastText(page)})`);
    await page.keyboard.press('Control+z');
    check((await page.locator('[data-testid^="track-name-"]').count()) === tracks, 'undo removes the harmony track');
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
    check(await page.getByRole('button', { name: 'Play Ride Bell' }).isVisible(), 'the grid has a Ride Bell row');
    await page.getByTestId('groove-menu').click();
    await page.getByTestId('groove-blast').click();
    check((await toastText(page)).startsWith('Blast Beat on bar'), `the groove menu stamps a blast beat (${await toastText(page)})`);
    await page.getByTestId('choke-mode').click();
    const crash = page.locator('.drum-cell span[title^="Crash · "]').first();
    await crash.scrollIntoViewIfNeeded();
    const box = await crash.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    check((await page.locator('[data-choke]').count()) === 1 && (await crash.getAttribute('title')).includes('choked'), 'choke mode chokes a crash hit');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    check((await page.locator('[data-choke]').count()) === 0, 'a second tap un-chokes it');
    await page.getByTestId('choke-mode').click();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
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

  await step('click-to-seek and DAW-style stop', async () => {
    const position = () => page.getByLabel('Position (bar.beat)').innerText();
    await rulerBar(page, 3);
    check((await position()).startsWith('3.'), 'stopped: a click on bar 3 makes it the start position');
    await page.getByTestId('play').click();
    await page.waitForSelector('[data-playhead-x]', { timeout: 5000 });
    await page.waitForTimeout(300);
    check((await position()).startsWith('3.'), `Play starts at the clicked bar (${await position()})`);
    await rulerBar(page, 1);
    await page.waitForTimeout(250);
    check((await position()).startsWith('1.'), `playing: a click on bar 1 jumps the playhead there (${await position()})`);
    // Drag-select bars 4 → 2 on the ruler: the playhead goes to bar 2 when the drag ends.
    const bars = page.locator('[data-testid="ruler"] button[title^="Bar "]');
    const b4 = await bars.nth(3).boundingBox();
    const b2 = await bars.nth(1).boundingBox();
    await page.mouse.move(b4.x + b4.width / 2, b4.y + b4.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    check((await position()).startsWith('2.') && /Bars 2–4/.test(await page.getByTestId('bar-menu').first().innerText()), `a drag-select of bars 2–4 starts the playhead at bar 2 (${await position()})`);
    await page.getByTestId('stop').click();
    check((await page.getByTestId('play').getAttribute('aria-pressed')) === 'false' && (await position()).startsWith('2.'), 'Stop stops and returns to the selection start');
    await page.getByTestId('stop').click();
    check((await position()).startsWith('1.'), 'Stop again rewinds to bar 1');
  });

  await step('synth keyboard', async () => {
    await page.getByTestId('keyboard-toggle').click();
    check(await page.getByTestId('keyboard-panel').isVisible(), 'the Keyboard button opens the keyboard dock');
    await page.getByTestId('kb-root').selectOption('2');
    await page.getByTestId('kb-scale').selectOption('minor');
    const role = (m) => page.locator(`[data-testid="kb-keys"] [data-midi="${m}"]`).getAttribute('data-role');
    check((await role(62)) === 'root' && (await role(65)) === 'in' && (await role(66)) === 'out', 'D minor: D root, F in key, F# out of key');
    const key = async (m) => {
      const box = await page.locator(`[data-testid="kb-keys"] [data-midi="${m}"]`).boundingBox();
      return { x: box.x + box.width / 2, y: box.y + box.height * 0.85 };
    };
    const f = await key(65);
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      window.__kbLog = [];
      for (const type of ['pointerdown', 'pointerup', 'lostpointercapture', 'gotpointercapture', 'pointercancel']) {
        window.addEventListener(type, (e) => window.__kbLog.push(`${type}:${e.target?.dataset?.midi ?? e.target?.dataset?.testid ?? e.target?.tagName}`), true);
      }
      return el ? `${el.tagName}.${String(el.className).slice(0, 60)} midi=${el.closest('[data-midi]')?.dataset.midi}` : 'none';
    }, f);
    await page.mouse.move(f.x, f.y);
    await page.mouse.down();
    await page.waitForTimeout(50);
    const held = await page.locator('[data-midi="65"]').getAttribute('data-held');
    if (held !== 'true') {
      const geo = await page.evaluate(() => {
        const r = (sel) => { const el = document.querySelector(sel); if (!el) return 'none'; const b = el.getBoundingClientRect(); return `${Math.round(b.top)}..${Math.round(b.bottom)}`; };
        const shell = document.querySelector('.app-shell');
        return `inner ${window.innerWidth}x${window.innerHeight} scrollY ${window.scrollY} shell ${r('.app-shell')} st ${shell?.scrollTop} doc ${document.documentElement.scrollHeight} panel ${r('[data-testid="keyboard-panel"]')} keys ${r('[data-testid="kb-keys"]')} lower ${r('[aria-label="Lower zone"]')}`;
      });
      console.log(`     keyboard geometry: point ${Math.round(f.x)},${Math.round(f.y)} ${geo}`);
      await page.screenshot({ path: 'screens/zz-debug-keyboard.png' }).catch(() => {});
    }
    check(held === 'true', `pressing a key plays it (hit ${hit}; events ${await page.evaluate(() => window.__kbLog.join(' '))}; held ${await page.evaluate(() => [...document.querySelectorAll('[data-held]')].map((e) => e.dataset.midi).join(','))})`);
    const g = await key(67);
    await page.mouse.move(g.x, g.y, { steps: 4 });
    check((await page.locator('[data-midi="67"]').getAttribute('data-held')) === 'true' && (await page.locator('[data-midi="65"]').getAttribute('data-held')) === null, 'sliding to the next key is a glissando');
    await page.mouse.up();
    await page.getByTestId('kb-lock').click();
    const fs = await key(66);
    await page.mouse.move(fs.x, fs.y);
    await page.mouse.down();
    check((await page.locator('[data-midi="66"]').getAttribute('data-held')) === null, 'Lock to Key ignores F#');
    await page.mouse.up();
    await page.getByTestId('kb-lock').click();
    await page.keyboard.down('z');
    check((await page.locator('[data-held="true"]').count()) === 1, 'the Z key plays the low C');
    await page.keyboard.up('z');
    const range = await page.getByTestId('kb-range').innerText();
    await page.getByTestId('kb-oct-up').click();
    check((await page.getByTestId('kb-range').innerText()) !== range, `octave up (${range} → ${await page.getByTestId('kb-range').innerText()})`);
    await page.getByTestId('kb-oct-down').click();
    // Detect from the selection, then the Key Finder dialog.
    await rulerBar(page, 1);
    await rulerBar(page, 4, ['Shift']);
    await page.getByTestId('kb-detect').click();
    check(/bars 1–4: [A-G]/i.test(await toastText(page)), `Detect from selection names a key (${await toastText(page)})`);
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-keyfinder').click();
    check(await page.getByTestId('key-finder').isVisible(), 'Bar menu → Find the key… opens the Key Finder');
    const name = await page.getByTestId('key-name').innerText();
    check(/^[A-G][#b]? /.test(name) && (await page.getByTestId('key-scale-notes').innerText()).split(/\s+/).length === 7, `the Key Finder shows a key and its seven notes (${name})`);
    await page.getByTestId('key-use-keyboard').click();
    check((await page.getByTestId('kb-root').inputValue()) !== '' && (await page.getByTestId('keyboard-panel').isVisible()), 'Use in Synth Keyboard sends the key to the keyboard');
    // Record into a new Keys track while the song plays.
    const tracks = await page.locator('[data-testid^="track-name-"]').count();
    await page.getByTestId('kb-rec').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="play"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 5000 }).catch(() => {});
    const recTracks = await page.locator('[data-testid^="track-name-"]').count();
    check(recTracks === tracks + 1 && (await page.getByTestId('play').getAttribute('aria-pressed')) === 'true', `Rec adds a Keys track and starts playback (${tracks} → ${recTracks} tracks)`);
    await page.waitForTimeout(400);
    await page.keyboard.down('c');
    await page.waitForTimeout(450);
    await page.keyboard.up('c');
    await page.getByTestId('kb-rec').click();
    await page.getByTestId('stop').click();
    await page.getByTestId('track-name-Keys').click();
    await page.getByTestId('bar-menu').first().click();
    await page.getByTestId('bar-keyfinder').click();
    await page.getByTestId('key-scope-track').click();
    check(await page.getByTestId('key-result').isVisible(), 'the played note was written into the Keys track (the Key Finder sees it)');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    check((await page.locator('[data-testid^="track-name-"]').count()) === tracks, 'one undo removes the take (and the track made for it)');
    await page.getByTestId('kb-close').click();
    check((await page.getByTestId('keyboard-panel').count()) === 0, 'the keyboard closes');
    await page.keyboard.press('Shift+K');
    check(await page.getByTestId('keyboard-panel').isVisible(), 'Shift+K toggles the keyboard');
    await page.keyboard.press('Shift+K');
    check((await page.getByTestId('keyboard-panel').count()) === 0, 'Shift+K closes it again');
  });

  await step('sound engine: GM samples or classic synth', async () => {
    await page.getByTestId('track-name-Rhythm Guitar L').click();
    await page.getByTestId('lower-sound').click();
    check(await page.getByTestId('instrument-picker').isVisible(), 'the Sound panel has the instrument picker');
    check((await page.getByTestId('instrument-select').inputValue()) === 'electric_guitar_clean', 'electric guitars default to the clean GM guitar');
    await page.getByTestId('engine-classic').click();
    check(await page.getByTestId('instrument-select').isDisabled(), 'Classic synth turns the instrument picker off');
    await page.getByTestId('engine-sampled').click();
    await page.getByTestId('instrument-select').selectOption('distortion_guitar');
    check((await page.getByTestId('instrument-select').inputValue()) === 'distortion_guitar', 'pick another GM instrument');
    await page.getByTestId('instrument-select').selectOption('electric_guitar_clean');
    await page.getByTestId('lower-edit').click();
  });

  await step('studio settings: theme and score ink', async () => {
    await page.getByTestId('track-name-Rhythm Guitar L').click();
    await page.getByTestId('lower-edit').click();
    await waitTab(page);
    const ink = () => page.evaluate(() => [...document.querySelectorAll('.at-surface svg text')].map((t) => t.getAttribute('fill') || getComputedStyle(t).fill).find(Boolean));
    const dark = await ink();
    await page.getByTestId('settings-menu').click();
    await page.getByTestId('theme-paper').click();
    await page.keyboard.press('Escape');
    await page.waitForFunction((before) => [...document.querySelectorAll('.at-surface svg text')].some((t) => (t.getAttribute('fill') || getComputedStyle(t).fill) !== before), dark, { timeout: 15_000 }).catch(() => undefined);
    const light = await ink();
    if (dark === light) await page.screenshot({ path: 'screens/zz-debug-paper.png' }).catch(() => {});
    const fills = await page.evaluate(() => [...new Set([...document.querySelectorAll('.at-surface svg text')].map((t) => t.getAttribute('fill') || getComputedStyle(t).fill))].join(' '));
    check((await themeOf(page))[0] === 'paper' && dark !== light, `the score is redrawn in Paper's ink (${dark} → ${light}; theme ${(await themeOf(page))[0]}, fills ${fills})`);
    await page.getByTestId('settings-menu').click();
    await page.getByTestId('open-shortcuts').click();
    check(await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).isVisible(), 'Settings → Keyboard shortcuts');
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-menu').click();
    await page.getByTestId('theme-graphite').click();
    await page.keyboard.press('Escape');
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

  await step('phone: section marker and transpose', async () => {
    await page.getByTestId('bar-menu').first().tap();
    await page.getByTestId('bar-section').tap();
    await page.getByRole('button', { name: 'Section Chorus', exact: true }).tap();
    await page.keyboard.press('Escape');
    await page.getByTestId('bar-menu').first().tap();
    await page.getByTestId('bar-transpose').tap();
    check(await page.getByTestId('transpose-dialog').isVisible(), 'Transpose opens as a sheet');
    const minus = await page.getByRole('button', { name: 'Decrease Semitones by 1', exact: true }).boundingBox();
    check(!!minus && Math.min(minus.width, minus.height) >= 40, 'its step buttons are touch-sized');
    await page.getByRole('button', { name: 'Increase Semitones by 12', exact: true }).tap();
    await page.getByTestId('transpose-apply').tap();
    check((await toastText(page)).includes('+12'), 'transposing up an octave from the phone');
    await page.getByTestId('tab-tracks').tap();
    check((await page.getByTestId('section-flag-0').innerText()).toLowerCase().includes('chorus'), 'the section shows on the Tracks ruler');
    await page.getByTestId('tab-edit').tap();
  });

  await step('phone: synth keyboard', async () => {
    await page.getByTestId('keyboard-toggle').tap();
    check(await page.getByTestId('keyboard-panel').isVisible(), 'the header keyboard button slides the keyboard up');
    for (const id of ['kb-oct-down', 'kb-oct-up', 'kb-close', 'kb-rec', 'kb-detect']) {
      const box = await page.getByTestId(id).boundingBox();
      check(!!box && Math.min(box.width, box.height) >= 44, `${id} is at least 44 px (${box ? Math.round(Math.min(box.width, box.height)) : 0})`);
    }
    check((await page.getByTestId('kb-range').innerText()).replace(/\s/g, '') === 'C3–C5', 'phones show C3–C5');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `no horizontal overflow with the keyboard open (${overflow}px)`);
    const header = await page.evaluate(() => {
      const h = document.querySelector('header');
      return h ? h.scrollWidth - h.clientWidth : 1;
    });
    check(header <= 0, 'the header does not overflow');
    const box = await page.locator('[data-testid="kb-keys"] [data-midi="60"]').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 10);
    await page.getByTestId('kb-close').tap();
  });

  await step('more menu and sheets', async () => {
    await page.getByTestId('more-menu').tap();
    check(await page.getByTestId('export-gp').isVisible(), 'the More menu shows the export options');
    const steel = await page.getByTestId('theme-steel').boundingBox();
    check(!!steel && steel.height >= 40, 'the More menu has a touch-sized theme switcher');
    await page.getByTestId('theme-steel').tap();
    check((await themeOf(page))[0] === 'steel', 'switching to Steel from the phone');
    await page.getByTestId('theme-graphite').tap();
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
