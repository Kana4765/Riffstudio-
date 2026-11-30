#!/usr/bin/env node
/**
 * Fetches the recorded General MIDI percussion sets (MIDI.js base64-MP3 format) into src/assets/drumkits/ so
 * Vite can bundle them with `?raw`. The app then runs fully offline in the Windows and Android builds.
 *
 *  - FluidR3_GM  (required) — Rock and Jazz kits, and the fallback for every other recorded kit
 *  - MusyngKite  (optional) — Metal kit
 *  - FatBoy      (optional) — Pop kit
 *
 * Only the drum pieces RiffForge uses (GM notes 35–59) are kept, which keeps the bundle small.
 *
 * Runs automatically on `npm install` (postinstall) and before `npm run dev` / `npm run build`.
 * It never fails the install: a set that can't be downloaded gets an empty placeholder, and the app falls back
 * to FluidR3 (or, if that is missing too, to the procedural drum synth). Running it again replaces placeholders.
 *
 * Environment:
 *   RIFFFORGE_SKIP_DRUM_DOWNLOAD=1   only make sure (placeholder) files exist; no network
 *   RIFFFORGE_DRUMKIT_URL=<url>      try this URL for FluidR3 before the built-in mirrors
 *   RIFFFORGE_FORCE_DRUM_DOWNLOAD=1  re-download even if valid sets are already present
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = resolve(ROOT, 'src/assets/drumkits');
const TIMEOUT_MS = 90_000;
/** GM notes kept: 35 (acoustic bass drum) to 59 (ride 2); RiffForge plays 36, 38, 41, 42, 45, 46, 48, 49, 51, 52. */
const KEEP_MIN = 35;
const KEEP_MAX = 59;
const USED = [36, 38, 41, 42, 45, 46, 48, 49, 51, 52];

/** paulrosen's fork of gleitz/midi-js-soundfonts is the one that includes the channel-10 percussion sets. */
function mirrors(folder) {
  return [
    `https://paulrosen.github.io/midi-js-soundfonts/${folder}/percussion-mp3.js`,
    `https://cdn.jsdelivr.net/gh/paulrosen/midi-js-soundfonts@gh-pages/${folder}/percussion-mp3.js`,
    `https://raw.githubusercontent.com/paulrosen/midi-js-soundfonts/gh-pages/${folder}/percussion-mp3.js`,
  ];
}

const BANKS = [
  { id: 'fluidr3', folder: 'FluidR3_GM', file: 'fluidr3-percussion-mp3.js', extra: process.env.RIFFFORGE_DRUMKIT_URL },
  { id: 'musyngkite', folder: 'MusyngKite', file: 'musyngkite-percussion-mp3.js' },
  { id: 'fatboy', folder: 'FatBoy', file: 'fatboy-percussion-mp3.js' },
];

const SAMPLE_PATTERN = /["']([A-G][b#]?-?\d+)["']\s*:\s*["'](data:audio\/mp3;base64,[^"']+)["']/g;
const SEMITONES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

function noteToMidi(name) {
  const m = /^([A-G][b#]?)(-?\d+)$/.exec(name);
  return m && SEMITONES[m[1]] !== undefined ? (Number(m[2]) + 1) * 12 + SEMITONES[m[1]] : null;
}

function samplesOf(text) {
  const out = new Map();
  SAMPLE_PATTERN.lastIndex = 0;
  let match;
  while ((match = SAMPLE_PATTERN.exec(text)) !== null) {
    const midi = noteToMidi(match[1]);
    if (midi !== null) out.set(midi, { name: match[1], data: match[2] });
  }
  return out;
}

/** A set is usable when at least 8 of the 10 pieces RiffForge plays are present. */
function isValidKit(text) {
  if (!text.includes('MIDI.Soundfont')) return false;
  const s = samplesOf(text);
  return USED.filter((n) => s.has(n)).length >= 8;
}

function slim(text, label) {
  const kept = [...samplesOf(text).entries()].filter(([midi]) => midi >= KEEP_MIN && midi <= KEEP_MAX).sort((a, b) => a[0] - b[0]);
  const entries = kept.map(([, s]) => `"${s.name}": "${s.data}"`).join(',\n');
  return `// ${label} General MIDI percussion (MIDI.js format), GM notes ${KEEP_MIN}-${KEEP_MAX}. Fetched by scripts/fetch-drum-kits.mjs.
if (typeof(MIDI) === 'undefined') var MIDI = {};
if (typeof(MIDI.Soundfont) === 'undefined') MIDI.Soundfont = {};
MIDI.Soundfont.percussion = {
${entries}
};
`;
}

function placeholder(label) {
  return `// RiffForge placeholder: the ${label} drum samples could not be downloaded during install.
// Run \`npm run fetch-drums\` (with internet access) to fetch them; until then another kit's samples are used.
if (typeof(MIDI) === 'undefined') var MIDI = {};
if (typeof(MIDI.Soundfont) === 'undefined') MIDI.Soundfont = {};
MIDI.Soundfont.percussion = {};
`;
}

function log(msg) {
  console.log(`[riffforge:drums] ${msg}`);
}

async function download(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!isValidKit(text)) throw new Error(`unexpected content (${text.length} bytes, ${samplesOf(text).size} samples)`);
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

async function fetchBank(bank) {
  const target = resolve(DIR, bank.file);
  const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (existing && isValidKit(existing) && !process.env.RIFFFORGE_FORCE_DRUM_DOWNLOAD) {
    log(`${bank.folder}: present (${samplesOf(existing).size} samples) - ok`);
    return;
  }
  if (process.env.RIFFFORGE_SKIP_DRUM_DOWNLOAD || typeof fetch !== 'function') {
    if (!existing) writeAtomic(target, placeholder(bank.folder));
    log(`${bank.folder}: download skipped${typeof fetch !== 'function' ? ' (this Node.js has no fetch(); use Node 18+)' : ''}`);
    return;
  }
  for (const url of [bank.extra, ...mirrors(bank.folder)].filter(Boolean)) {
    try {
      log(`${bank.folder}: downloading ${url}`);
      const text = slim(await download(url), bank.folder);
      writeAtomic(target, text);
      log(`${bank.folder}: saved ${samplesOf(text).size} recorded drum samples (${(text.length / 1024).toFixed(0)} KB)`);
      return;
    } catch (err) {
      log(`  failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!existing || !isValidKit(existing)) {
    writeAtomic(target, placeholder(bank.folder));
    log(`WARNING: could not download ${bank.folder}; wrote a placeholder. Run \`npm run fetch-drums\` once you are online.`);
  }
}

async function main() {
  // Sequential: three multi-megabyte downloads in parallel can time out on slow connections.
  for (const bank of BANKS) await fetchBank(bank);
}

main().catch((err) => {
  // Never break `npm install`.
  log(`unexpected error: ${err instanceof Error ? err.stack : String(err)}`);
  for (const bank of BANKS) {
    try {
      const target = resolve(DIR, bank.file);
      if (!existsSync(target)) writeAtomic(target, placeholder(bank.folder));
    } catch {
      // ignore
    }
  }
});
