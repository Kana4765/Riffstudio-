#!/usr/bin/env node
/**
 * Fetches the bundled General MIDI instruments (FluidR3_GM, MIDI.js base64-MP3 format) into src/assets/instruments/
 * so Vite can bundle them with `?raw` and the Windows and Android builds play them offline.
 *
 * The instrument list (FluidR3_GM file names and note ranges) is read from src/audio/gmInstruments.ts, the single
 * source of truth. The file names were checked against the FluidR3_GM folder of paulrosen/midi-js-soundfonts
 * (gh-pages). Each file holds all 88 notes (A0–C8, about 2–3 MB); only one note every third semitone inside the
 * instrument's range is kept (about 0.5 MB each), and InstrumentSampler pitch-shifts the notes in between.
 *
 * Runs on `npm install` (postinstall) and before `npm run dev` / `npm run build`. It never fails the install: an
 * instrument that can't be downloaded gets an empty placeholder and plays with the classic synth instead.
 * Existing valid files are kept (no network).
 *
 * Environment:
 *   RIFFFORGE_SKIP_INSTRUMENT_DOWNLOAD=1   only make sure (placeholder) files exist; no network
 *   RIFFFORGE_FORCE_INSTRUMENT_DOWNLOAD=1  re-download even if valid files are present
 *   RIFFFORGE_INSTRUMENT_SOURCE=<dir>      read <dir>/<file>-mp3.js from disk instead of downloading
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = resolve(ROOT, 'src/assets/instruments');
const TIMEOUT_MS = 90_000;
const STEP = 3;
/** A downloaded file is usable when it has at least this share of the notes we keep. */
const MIN_SHARE = 0.8;

const SAMPLE_PATTERN = /["']([A-G][b#]?-?\d+)["']\s*:\s*["'](data:audio\/mp3;base64,[^"']+)["']/g;
const SEMITONES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

/** Instruments from src/audio/gmInstruments.ts: `{ id, file, range: [lo, hi] }`. */
export function readInstrumentList(root = ROOT) {
  const src = readFileSync(resolve(root, 'src/audio/gmInstruments.ts'), 'utf8');
  const list = [];
  for (const m of src.matchAll(/\{\s*id:\s*'(\w+)'[^}]*?file:\s*'(\w+)',\s*range:\s*\[(\d+),\s*(\d+)\]/g)) {
    list.push({ id: m[1], file: m[2], range: [Number(m[3]), Number(m[4])] });
  }
  return list;
}

export function keptNotes([lo, hi]) {
  const out = [];
  for (let m = lo; m <= hi; m += STEP) out.push(m);
  if (out[out.length - 1] !== hi) out.push(hi);
  return out;
}

function noteToMidi(name) {
  const m = /^([A-G][b#]?)(-?\d+)$/.exec(name);
  return m && SEMITONES[m[1]] !== undefined ? (Number(m[2]) + 1) * 12 + SEMITONES[m[1]] : null;
}

export function samplesOf(text) {
  const out = new Map();
  for (const match of text.matchAll(SAMPLE_PATTERN)) {
    const midi = noteToMidi(match[1]);
    if (midi !== null) out.set(midi, { name: match[1], data: match[2] });
  }
  return out;
}

function mirrors(file) {
  return [
    `https://paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/${file}-mp3.js`,
    `https://cdn.jsdelivr.net/gh/paulrosen/midi-js-soundfonts@gh-pages/FluidR3_GM/${file}-mp3.js`,
    `https://raw.githubusercontent.com/paulrosen/midi-js-soundfonts/gh-pages/FluidR3_GM/${file}-mp3.js`,
  ];
}

function isValid(text, inst) {
  const s = samplesOf(text);
  const want = keptNotes(inst.range);
  return want.filter((n) => s.has(n)).length >= Math.ceil(want.length * MIN_SHARE);
}

export function slim(text, inst) {
  const s = samplesOf(text);
  const entries = keptNotes(inst.range)
    .filter((n) => s.has(n))
    .map((n) => `"${s.get(n).name}": "${s.get(n).data}"`)
    .join(',\n');
  return `// FluidR3_GM ${inst.file} (MIDI.js format), one note every ${STEP} semitones in MIDI ${inst.range[0]}-${inst.range[1]}.
// FluidR3_GM by Frank Wen (MIT). Fetched by scripts/fetch-instruments.mjs.
if (typeof(MIDI) === 'undefined') var MIDI = {};
if (typeof(MIDI.Soundfont) === 'undefined') MIDI.Soundfont = {};
MIDI.Soundfont.${inst.file} = {
${entries}
};
`;
}

function placeholder(inst) {
  return `// RiffForge placeholder: ${inst.file} could not be downloaded during install, so tracks using it play with the
// classic synth. Run \`npm run fetch-instruments\` with internet access to fetch it.
if (typeof(MIDI) === 'undefined') var MIDI = {};
if (typeof(MIDI.Soundfont) === 'undefined') MIDI.Soundfont = {};
MIDI.Soundfont.${inst.file} = {};
`;
}

function log(msg) {
  console.log(`[riffforge:instruments] ${msg}`);
}

async function download(url, inst) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!isValid(text, inst)) throw new Error(`unexpected content (${text.length} bytes, ${samplesOf(text).size} samples)`);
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

async function fetchInstrument(inst) {
  const target = resolve(DIR, `${inst.id}-mp3.js`);
  const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (existing && isValid(existing, inst) && !process.env.RIFFFORGE_FORCE_INSTRUMENT_DOWNLOAD) return 'present';
  const local = process.env.RIFFFORGE_INSTRUMENT_SOURCE;
  if (local) {
    const path = resolve(local, `${inst.file}-mp3.js`);
    if (existsSync(path) && isValid(readFileSync(path, 'utf8'), inst)) {
      writeAtomic(target, slim(readFileSync(path, 'utf8'), inst));
      return 'copied';
    }
  }
  if (process.env.RIFFFORGE_SKIP_INSTRUMENT_DOWNLOAD || typeof fetch !== 'function') {
    if (!existing) writeAtomic(target, placeholder(inst));
    return 'skipped';
  }
  for (const url of mirrors(inst.file)) {
    try {
      const text = slim(await download(url, inst), inst);
      writeAtomic(target, text);
      log(`${inst.file}: saved ${samplesOf(text).size} notes (${(text.length / 1024).toFixed(0)} KB)`);
      return 'downloaded';
    } catch (err) {
      log(`${inst.file}: ${url} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!existing || !isValid(existing, inst)) writeAtomic(target, placeholder(inst));
  log(`WARNING: could not download ${inst.file}; it plays with the classic synth until \`npm run fetch-instruments\` succeeds.`);
  return 'failed';
}

async function main() {
  const list = readInstrumentList();
  if (list.length === 0) throw new Error('no instruments found in src/audio/gmInstruments.ts');
  const results = [];
  // A few at a time: fast, but gentle on the mirror.
  for (let i = 0; i < list.length; i += 4) results.push(...(await Promise.all(list.slice(i, i + 4).map(fetchInstrument))));
  const count = (s) => results.filter((r) => r === s).length;
  log(`${list.length} instruments: ${count('present')} present, ${count('downloaded') + count('copied')} fetched, ${count('failed')} failed, ${count('skipped')} skipped`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    // Never break `npm install`.
    log(`unexpected error: ${err instanceof Error ? err.stack : String(err)}`);
    try {
      for (const inst of readInstrumentList()) {
        const target = resolve(DIR, `${inst.id}-mp3.js`);
        if (!existsSync(target)) writeAtomic(target, placeholder(inst));
      }
    } catch {
      // ignore
    }
  });
}
