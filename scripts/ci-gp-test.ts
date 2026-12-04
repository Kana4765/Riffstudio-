/**
 * CI test for Guitar Pro interchange (runs in Node with the real alphaTab):
 *  1. every built-in song/template survives RiffForge -> .gp -> RiffForge with identical notes, drums, tempo, meter
 *  2. real Guitar Pro 7/8 files (alphaTab's own test-data, written by Guitar Pro) import, and the result
 *     renders back through alphaTab via our alphaTex generator
 *  3. repeats with alternate endings are written out in the right order
 *  4. Phase 3: section markers, bar notes, tempo ramps, ride bell and cymbal chokes round-trip
 */
import * as alphaTab from '@coderline/alphatab';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { buildBeats, createDemoSong } from '../src/data/demoSong';
import { TEMPLATES, createBlankProject, createTemplate } from '../src/data/templates';
import { bendTypeOf, isDrumTrack, isPitchedTrack, type Song } from '../src/types/song';
import { generateAlphaTex } from '../src/utils/alphaTexGenerator';
import { describeImport, exportGuitarPro, importGuitarPro, looksLikeJsonProject, unrollRepeats } from '../src/utils/guitarPro';
import { harmonizeBars, normalizeSong, rampTempo, setBarLabels, stampGroove } from '../src/utils/songOps';
import { getBarTempo, layoutBar } from '../src/utils/timing';

let failures = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures += 1;
};

/** Guitar Pro has 8 loudness levels (ppp..fff); compare velocities at that resolution. */
const LEVELS = [24, 38, 52, 66, 82, 98, 112, 124];
const dynLevel = (v: number) => LEVELS.reduce((best, l, i) => (Math.abs(l - v) < Math.abs(LEVELS[best] - v) ? i : best), 0);

function timeline(song: Song): string[] {
  const out: string[] = [];
  song.bars.forEach((bar, i) =>
    out.push(`bar${i} ${bar.numerator}/${bar.denominator} @${getBarTempo(song, i)}${bar.section ? ` [${bar.section}]` : ''}${bar.note ? ` "${bar.note}"` : ''}`),
  );
  song.tracks.forEach((t, ti) => {
    if (isDrumTrack(t)) {
      for (const h of [...t.hits].sort((a, b) => a.barIndex - b.barIndex || a.tickOffset - b.tickOffset || a.midiNote - b.midiNote)) {
        out.push(`t${ti} drum b${h.barIndex} +${h.tickOffset} n${h.midiNote}${h.choke ? ' choke' : ''}`);
      }
      return;
    }
    out.push(`t${ti} ${t.instrumentType} tuning ${t.tuning.join(',')}`);
    for (const bar of song.bars) {
      for (const lb of layoutBar(t, bar).beats) {
        if (!lb.fits || lb.beat.isRest) continue;
        for (const n of [...lb.beat.notes].sort((a, b) => a.stringIndex - b.stringIndex)) {
          out.push(
            `t${ti} b${bar.index} +${lb.startTick} len${lb.ticks} s${n.stringIndex} f${n.fret}` +
              `${n.palmMute ? ' pm' : ''}${n.hammerOn ? ' h' : ''}${bendTypeOf(n.bend) ? ` b-${bendTypeOf(n.bend)}` : ''}${n.slide ? ' sl' : ''}${n.harmonic ? ' nh' : ''}${n.tied ? ' tie' : ''}` +
              `${n.dead ? ' x' : ''}${n.pinchHarmonic ? ' ph' : ''}${n.vibrato ? ' v' : ''}${n.letRing ? ' lr' : ''}${n.tap ? ' tt' : ''}${n.tremolo ? ' tp' : ''}`,
          );
        }
      }
    }
  });
  return out;
}

// ---- 1. round trips
mkdirSync('ci-out', { recursive: true });
const songs: [string, Song][] = [
  ['demo', createDemoSong()],
  ...TEMPLATES.map((t) => [t.id, createTemplate(t.id)] as [string, Song]),
  ['blank 7/8', createBlankProject({ title: 'Odd', bpm: 95, numerator: 7, denominator: 8 })],
];
// Ties + tempo change + triplets + odd meters.
{
  const s = createDemoSong();
  const lead = s.tracks[2];
  if (isPitchedTrack(lead)) lead.beats[0].notes[0] = { ...lead.beats[0].notes[0] };
  const tied = structuredClone(s);
  const t2 = tied.tracks[2];
  if (isPitchedTrack(t2)) {
    const b = t2.beats.find((x) => x.barIndex === 0 && x.position === 2);
    if (b) b.notes = b.notes.map((n) => ({ ...n, tied: true }));
  }
  tied.bars[2] = { ...tied.bars[2], tempoOverride: 160 };
  songs.push(['demo + tie + tempo change', tied]);
}
// Metal articulations: dead notes, pinch harmonics, vibrato, every bend size, pre-bend, let ring, tapping, tremolo.
const metal = createBlankProject({ title: 'Metal articulations', bpm: 150, numerator: 4, denominator: 4 });
{
  const g = metal.tracks.find(isPitchedTrack);
  if (g) {
    g.beats = buildBeats([
      [
        { d: 8, notes: [[6, 0, { dead: true }]] },
        { d: 8, notes: [[6, 0, { palmMute: true }]] },
        { d: 8, notes: [[3, 7, { pinchHarmonic: true, vibrato: true }]] },
        { d: 8, notes: [[3, 9, { bend: 'half' }]] },
        { d: 8, notes: [[3, 9, { bend: 'full', vibrato: true }]] },
        { d: 8, notes: [[3, 9, { bend: 'oneHalf' }]] },
        { d: 8, notes: [[2, 12, { bend: 'pre' }]] },
        { d: 8, notes: [[1, 12, { letRing: true }]] },
      ],
      [
        { d: 8, notes: [[1, 15, { tap: true }]] },
        { d: 8, notes: [[1, 12, { tap: true }]] },
        { d: 4, notes: [[5, 5, { tremolo: true }]] },
        { d: 4, notes: [[5, 7, { tremolo: true, palmMute: true }]] },
        { d: 4, notes: [[6, 0, { dead: true }], [5, 2, { dead: true }]] },
      ],
    ]);
  }
  songs.push(['metal articulations', metal]);
  // The alphaTex we render must parse into the same effects in alphaTab's model.
  if (g) {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(generateAlphaTex(metal, g).tex, new alphaTab.Settings());
    const beats = score.tracks[0].staves[0].bars.slice(0, 2).flatMap((b) => b.voices[0].beats);
    const n = (i: number) => beats[i].notes[0];
    check(n(0).isDead, 'alphaTex: dead note (x)');
    check(n(2).harmonicType === alphaTab.model.HarmonicType.Pinch && n(2).vibrato !== alphaTab.model.VibratoType.None, 'alphaTex: pinch harmonic + vibrato');
    check(n(3).maxBendPoint?.value === 2 && n(4).maxBendPoint?.value === 4 && n(5).maxBendPoint?.value === 6, 'alphaTex: ½, full and 1½ bends');
    check(n(6).bendType === alphaTab.model.BendType.Prebend, `alphaTex: pre-bend (type ${n(6).bendType})`);
    check(n(7).isLetRing, 'alphaTex: let ring');
    check(beats[8].tap && beats[9].tap, 'alphaTex: tapping');
    check(beats[10].isTremolo && beats[11].isTremolo, 'alphaTex: tremolo picking');
  }
}
// Phase 3: sections, bar notes, a tempo ramp, the ride bell, chokes and a harmonized track.
{
  let s = createTemplate(TEMPLATES[0].id);
  s = setBarLabels(s, 0, { section: 'Intro', note: 'let it ring' });
  s = setBarLabels(s, 1, { section: 'Pre-Chorus' });
  s = setBarLabels(s, 2, { section: 'Breakdown', note: 'half-time, chug with the kick' });
  s = rampTempo(s, 0, Math.min(3, s.bars.length - 1), s.bpm, s.bpm + 30);
  const d = s.tracks.find(isDrumTrack);
  if (d) {
    const grooved = stampGroove(d, s.bars, 2, 2, 'skank');
    // The chokes come first so they win over a plain hit at the same spot.
    d.hits = [
      { id: 'ck1', barIndex: 0, tickOffset: 0, midiNote: 49, velocity: 120, choke: true },
      { id: 'ck2', barIndex: 1, tickOffset: 0, midiNote: 52, velocity: 120, choke: true },
      { id: 'ck3', barIndex: 1, tickOffset: 960, midiNote: 51, velocity: 100, choke: true },
      ...grooved.hits,
    ].filter((h, i, all) => all.findIndex((x) => x.barIndex === h.barIndex && x.tickOffset === h.tickOffset && x.midiNote === h.midiNote) === i);
  }
  const src = s.tracks.find(isPitchedTrack);
  const other = s.tracks.filter(isPitchedTrack)[1];
  if (src && other) s = harmonizeBars(s, { sourceId: src.id, targetId: other.id, start: 0, end: 1, interval: 3, direction: 'up', key: 4, scale: 'minor' }).song;
  songs.push(['phase 3 markers, ramps, bell, chokes', s]);
  // The sections and notes reach the notation.
  if (src) {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(generateAlphaTex(s, src).tex, new alphaTab.Settings());
    check(score.masterBars[2].section?.text === 'Breakdown', `alphaTex: section marker (${score.masterBars[2].section?.text})`);
    check(score.tracks[0].staves[0].bars[0].voices[0].beats[0].text === 'let it ring', 'alphaTex: bar note as beat text');
  }
  const gp = importGuitarPro(exportGuitarPro(s), 'p3.gp').song;
  check(gp.bars.map((b) => b.section ?? '').join('|').startsWith('Intro|Pre-Chorus|Breakdown'), 'Guitar Pro: section markers come back');
  const bell = gp.tracks.find(isDrumTrack)?.hits.filter((h) => h.midiNote === 53).length ?? 0;
  check(bell > 0, `Guitar Pro: ride bell hits come back (${bell})`);
  check((gp.tracks.find(isDrumTrack)?.hits.filter((h) => h.choke).length ?? 0) === 3, 'Guitar Pro: crash, China and ride chokes come back');
}
// Projects saved before bend sizes stored `bend: true`: they load as a full-step bend.
{
  const legacy = JSON.parse(JSON.stringify(createDemoSong()));
  for (const t of legacy.tracks) for (const b of t.beats ?? []) for (const nn of b.notes) if (nn.bend) nn.bend = true;
  const loaded = normalizeSong(legacy);
  const bends = loaded.tracks.flatMap((t) => (isPitchedTrack(t) ? t.beats.flatMap((b) => b.notes.map((x) => x.bend)) : [])).filter(Boolean);
  check(bends.length > 0 && bends.every((b) => b === 'full'), `legacy bend: true loads as 'full' (${bends.length} bends)`);
}
for (const [name, song] of songs) {
  const bytes = exportGuitarPro(song);
  writeFileSync(`ci-out/${name.replace(/[^a-z0-9]+/gi, '-')}.gp`, bytes);
  const { song: back, report } = importGuitarPro(bytes, `${name}.gp`);
  const a = timeline(normalizeSong(JSON.parse(JSON.stringify(song))));
  const b = timeline(normalizeSong(back));
  const diff = a.filter((x, i) => x !== b[i]);
  check(a.length === b.length && diff.length === 0, `round trip "${name}": ${bytes.length} bytes, ${a.length} events identical (${describeImport(report)})`);
  if (diff.length) {
    console.log('   first differences:');
    a.forEach((x, i) => {
      if (x !== b[i] && i < 400) console.log(`   - ${x}\n   + ${b[i]}`);
    });
  }
  // Velocities: exact (to Guitar Pro's 8 loudness levels) when a bar uses <= 4 levels (one drum voice each);
  // bars with more levels merge the closest ones, so allow one level of difference there.
  const velA = song.tracks.flatMap((t, ti) => (isDrumTrack(t) ? t.hits.map((h) => ({ ti, h })) : []));
  const velB = new Map(
    back.tracks.flatMap((t, ti) => (isDrumTrack(t) ? t.hits.map((h) => [`${ti}:${h.barIndex}:${h.tickOffset}:${h.midiNote}`, h.velocity] as const) : [])),
  );
  let exactBad = 0;
  let looseBad = 0;
  for (const { ti, h } of velA) {
    const levelsInBar = new Set(velA.filter((x) => x.ti === ti && x.h.barIndex === h.barIndex).map((x) => dynLevel(x.h.velocity))).size;
    const other = velB.get(`${ti}:${h.barIndex}:${h.tickOffset}:${h.midiNote}`);
    const d = other === undefined ? 99 : Math.abs(dynLevel(other) - dynLevel(h.velocity));
    if (levelsInBar <= 4 && d !== 0) exactBad += 1;
    if (d > 1) looseBad += 1;
  }
  check(exactBad === 0 && looseBad === 0, `"${name}": drum velocities kept (${velA.length} hits; ${exactBad} off in <=4-level bars, ${looseBad} off by >1 level)`);
  check(back.title === song.title && back.tracks.map((t) => t.name).join('|') === song.tracks.map((t) => t.name).join('|'), `"${name}": title and track names kept`);
}

// ---- 2. real Guitar Pro files
const settings = new alphaTab.Settings();
const dir = 'gp-samples';
let files: string[] = [];
try {
  files = readdirSync(dir).filter((f) => /\.(gp|gpx|gp5|gp4|gp3)$/i.test(f));
} catch {
  files = [];
}
// Android's picker hands back names like "msf:1000012345": the format must come from the content.
{
  const demo = createDemoSong();
  const gpBytes = exportGuitarPro(demo);
  check(!looksLikeJsonProject(gpBytes), 'a .gp file is not mistaken for a JSON project');
  const json = new TextEncoder().encode('\uFEFF\n  ' + JSON.stringify(demo));
  check(looksLikeJsonProject(json), 'a JSON project (with BOM and whitespace) is recognised');
  const { song } = importGuitarPro(gpBytes, 'msf:1000012345');
  check(song.tracks.length === demo.tracks.length && song.bars.length === demo.bars.length, 'a .gp file with no extension in its name imports');
}
check(files.length >= 10, `${files.length} real Guitar Pro sample files downloaded`);
for (const f of files) {
  try {
    const { song, report } = importGuitarPro(new Uint8Array(readFileSync(`${dir}/${f}`)), f);
    const normalized = normalizeSong(JSON.parse(JSON.stringify(song)));
    let texOk = 0;
    for (const t of normalized.tracks) {
      if (!isPitchedTrack(t)) continue;
      const tex = generateAlphaTex(normalized, t).tex;
      try {
        alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
        texOk += 1;
      } catch (e) {
        console.log(`   alphaTex for track "${t.name}" did not parse: ${(e as Error).message.slice(0, 160)}\n${tex.slice(0, 400)}`);
        throw e;
      }
    }
    check(normalized.tracks.length > 0 && normalized.bars.length > 0, `import ${f}: ${describeImport(report)}; ${texOk} tab track(s) render`);
  } catch (e) {
    check(false, `import ${f}: ${(e as Error).message}`);
  }
}

// ---- 3. repeats
const rep = files.find((f) => f.includes('repeat-close-alternate-endings'));
if (rep) {
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(readFileSync(`${dir}/${rep}`)), settings);
  const order = unrollRepeats(score.masterBars).join(',');
  check(order === '0,1,3,0,2,3,0,1,3,0,3,4', `alternate endings play in order: ${order}`);
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL GUITAR PRO CHECKS PASSED');
process.exit(failures ? 1 : 0);
