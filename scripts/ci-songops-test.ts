/**
 * Unit tests for the song operations (src/utils/songOps.ts, src/utils/tabEditing.ts) and the MIDI import
 * (src/utils/midiImport.ts): bar copy / paste / duplicate / clear / delete, fast entry, tempo changes and ramps,
 * section markers, transpose, harmonizer, drum grooves and chokes.
 *   npx tsx scripts/ci-songops-test.ts
 */
import { findTuningPreset } from '../src/constants/presets';
import { createDemoSong } from '../src/data/demoSong';
import { isDrumTrack, isPitchedTrack, type PitchedTrack, type Song, type Track } from '../src/types/song';
import {
  clearBars,
  clearTempoChange,
  copyBars,
  createTrack,
  deleteBars,
  duplicateBars,
  grooveHits,
  harmonizeBars,
  harmonizePitch,
  isBarClipboard,
  listSections,
  normalizeSong,
  pasteBars,
  rampTempo,
  sectionAt,
  setBarLabels,
  setTempoFromBar,
  stampGroove,
  toggleChoke,
  transposeBars,
} from '../src/utils/songOps';
import { exportSongToMidi } from '../src/utils/midiExport';
import { describeMidiImport, importMidi, looksLikeMidi } from '../src/utils/midiImport';
import { getBarTempo, notePitch } from '../src/utils/timing';
import type { DrumTrack, TabBeat } from '../src/types/song';
import { planSeek, playStart, positionAt, stopAction, START_OFFSET } from '../src/audio/transportClock';
import { findKey, findSongKey, pitchHistogram, TOO_FEW_MESSAGE } from '../src/utils/keyFinder';
import { keyRange, keyRole, playableNote, clampLowOctave, PC_KEYS, quantizeTake, isBlackKey, lowCMidi } from '../src/utils/keyboardLayout';
import { keyName, relativeKey, spellScale } from '../src/utils/musicTheory';
import {
  GM_INSTRUMENTS,
  defaultInstrument,
  importedSound,
  instrumentForProgram,
  keptNotes,
  nearestSample,
  noteInstrument,
  playbackRateFor,
  trackSound,
} from '../src/audio/gmInstruments';
import { noteNameToMidi } from '../src/audio/DrumSampler';
import { InstrumentSampler, resolveNote } from '../src/audio/InstrumentSampler';
import { readInstrumentList } from './fetch-instruments.mjs';
import { barNoteSpans, keyboardTrack, recordNote } from '../src/utils/songOps';
import { gmProgram } from '../src/utils/midiExport';
import { historyReducer, TAKE_KEY_PREFIX } from '../src/state/historyReducer';
import { getBeatAt, moveCursorHorizontal, repeatPreviousBeat, stampPowerChord, toggleNoteFlag, writeFret, type PendingRhythm } from '../src/utils/tabEditing';

let failures = 0;
function check(cond: boolean, msg: string): void {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures += 1;
}

/** Content of one bar of a track, without ids, for comparisons. */
function barContent(t: Track, bar: number): string {
  if (isDrumTrack(t))
    return JSON.stringify(
      t.hits
        .filter((h) => h.barIndex === bar)
        .map((h) => [h.tickOffset, h.midiNote, h.velocity])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    );
  return JSON.stringify(
    t.beats
      .filter((b) => b.barIndex === bar)
      .sort((a, b) => a.position - b.position)
      .map((b) => [b.position, b.duration, b.dotted, b.tuplet ?? 0, b.isRest, b.notes.map((n) => [n.stringIndex, n.fret, n.palmMute, n.hammerOn, n.bend, n.slide, n.harmonic, n.tied ?? false])]),
  );
}
const track = (s: Song, name: string) => s.tracks.find((t) => t.name === name) as Track;
const idsUnique = (s: Song) => {
  const ids = s.tracks.flatMap((t) => (isDrumTrack(t) ? t.hits.map((h) => h.id) : t.beats.map((b) => b.id)));
  return new Set(ids).size === ids.length;
};
const valid = (s: Song) => JSON.stringify(normalizeSong(JSON.parse(JSON.stringify(s)))) !== undefined;

const demo = createDemoSong();
const names = demo.tracks.map((t) => t.name);
const bars = demo.bars.length;

// 1. Copy bars 1–2 of every track and paste them over the end of the song: the song grows.
{
  const clip = copyBars(demo, 0, 1);
  check(isBarClipboard(JSON.parse(JSON.stringify(clip))), 'a clipboard survives JSON (localStorage)');
  const { song, pastedTracks, bars: n } = pasteBars(demo, clip, bars - 1, 'replace');
  check(n === 2 && pastedTracks === demo.tracks.length, `paste reports 2 bars into ${demo.tracks.length} tracks (${n}, ${pastedTracks})`);
  check(song.bars.length === bars + 1, `pasting past the end adds bars (${bars} → ${song.bars.length})`);
  check(
    names.every((nm) => barContent(track(song, nm), bars - 1) === barContent(track(demo, nm), 0) && barContent(track(song, nm), bars) === barContent(track(demo, nm), 1)),
    'every track gets the copied content in the target bars',
  );
  check(names.every((nm) => barContent(track(song, nm), 0) === barContent(track(demo, nm), 0)), 'the source bars are unchanged');
  check(idsUnique(song) && valid(song), 'pasted notes get fresh ids and the song stays valid');
}

// 2. Insert mode shifts the rest of the song right.
{
  const clip = copyBars(demo, 2, 2);
  const { song } = pasteBars(demo, clip, 1, 'insert');
  check(song.bars.length === bars + 1, 'insert adds the copied bars');
  check(names.every((nm) => barContent(track(song, nm), 1) === barContent(track(demo, nm), 2)), 'the inserted bar holds the copy');
  check(names.every((nm) => barContent(track(song, nm), 2) === barContent(track(demo, nm), 1)), 'the old bar 2 moved to bar 3');
  check(song.bars.every((b, i) => b.index === i), 'bar indexes stay consecutive');
}

// 3. One-track copy goes into the selected track only.
{
  const src = track(demo, 'Rhythm Guitar L');
  const dst = track(demo, 'Lead Guitar');
  const clip = copyBars(demo, 0, 0, src.id);
  check(clip.scope === 'track' && clip.tracks.length === 1, 'a one-track copy holds one track');
  const { song, pastedTracks } = pasteBars(demo, clip, 2, 'replace', dst.id);
  check(pastedTracks === 1, 'it pastes into one track');
  check(barContent(track(song, 'Lead Guitar'), 2) === barContent(src, 0), 'the target track gets the riff');
  check(
    names.filter((nm) => nm !== 'Lead Guitar').every((nm) => barContent(track(song, nm), 2) === barContent(track(demo, nm), 2)),
    'other tracks are untouched',
  );
  const drums = demo.tracks.find(isDrumTrack) as Track;
  check(pasteBars(demo, clip, 2, 'replace', drums.id).pastedTracks === 0, 'tab cannot be pasted into a drum track');
}

// 4. Notes on strings the target doesn't have are dropped (6-string riff into a 4-string bass).
{
  const guitar = track(demo, 'Rhythm Guitar L');
  const bass = createTrack({ instrumentType: 'bass', name: 'Bass 4', color: '#fff', tuningPreset: '4-Str Bass Standard', fxPreset: 'Bass Grit' });
  const song0: Song = { ...demo, tracks: [...demo.tracks, bass] };
  const clip = copyBars(song0, 0, 0, guitar.id);
  const { song } = pasteBars(song0, clip, 0, 'replace', bass.id);
  const pasted = track(song, 'Bass 4');
  check(isPitchedTrack(pasted) && pasted.beats.every((b) => b.notes.every((n) => n.stringIndex <= 4)), 'notes on strings 5–6 are dropped on a 4-string bass');
}

// 5. Whole-song copies bring the meter along; one-track copies don't.
{
  const odd: Song = { ...demo, bars: demo.bars.map((b, i) => (i === 0 ? { ...b, numerator: 7, denominator: 8 } : b)) };
  const all = pasteBars(odd, copyBars(odd, 0, 0), 3, 'replace').song;
  check(all.bars[3].numerator === 7 && all.bars[3].denominator === 8, 'a whole-song paste copies the 7/8 meter');
  const one = pasteBars(odd, copyBars(odd, 0, 0, odd.tracks[0].id), 3, 'replace', odd.tracks[0].id).song;
  check(one.bars[3].numerator === 4, 'a one-track paste keeps the target meter');
}

// 6. Duplicate = copy + insert right after.
{
  const clip = copyBars(demo, 0, 1);
  const { song } = pasteBars(demo, clip, 2, 'insert');
  check(song.bars.length === bars + 2 && names.every((nm) => barContent(track(song, nm), 2) === barContent(track(demo, nm), 0)), 'duplicating bars 1–2 puts a copy at bars 3–4');
}

// 7. Clear and delete ranges.
{
  const cleared = clearBars(demo, 0, 1, demo.tracks[0].id);
  check(barContent(cleared.tracks[0], 0) === '[]' && barContent(cleared.tracks[0], 1) === '[]', 'clear empties the track in the range');
  check(barContent(cleared.tracks[1], 0) === barContent(demo.tracks[1], 0), 'clear leaves other tracks alone');
  const deleted = deleteBars(demo, 1, 2);
  check(deleted.bars.length === bars - 2, 'deleting two bars removes them');
  check(names.every((nm) => barContent(track(deleted, nm), 1) === barContent(track(demo, nm), 3)), 'later bars move back');
  const all = deleteBars(demo, 0, bars - 1);
  check(all.bars.length === 1 && all.tracks.every((t) => (isDrumTrack(t) ? t.hits.length === 0 : t.beats.length === 0)), 'deleting every bar leaves one empty bar');
}

// ---- fast tab entry and techniques (src/utils/tabEditing.ts)
{
  const empty = (preset: string): PitchedTrack => {
    const t = createTrack({ name: 'G', instrumentType: 'electric-guitar', color: '#b85643', tuningPreset: preset, fxPreset: 'Clean' }) as PitchedTrack;
    return { ...t, beats: [] };
  };
  const eighth: PendingRhythm = { duration: 8, dotted: false, tuplet: false };
  const frets = (t: PitchedTrack, bar: number, pos: number) =>
    (getBeatAt(t, bar, pos)?.notes ?? []).map((n) => `${n.stringIndex}:${n.fret}`).join(' ');

  const std = empty('6-Str Standard E');
  const p5 = stampPowerChord(std, { barIndex: 0, position: 0, stringIndex: 6 }, eighth, 3, false);
  check(!!p5 && frets(p5, 0, 0) === '5:5 6:3', `power chord on G (6th string, fret 3) in E standard: ${p5 && frets(p5, 0, 0)}`);
  const p8 = stampPowerChord(std, { barIndex: 0, position: 0, stringIndex: 6 }, eighth, 3, true);
  check(!!p8 && frets(p8, 0, 0) === '4:5 5:5 6:3', `power chord + octave: ${p8 && frets(p8, 0, 0)}`);
  const onB = stampPowerChord(std, { barIndex: 0, position: 0, stringIndex: 3 }, eighth, 2, true);
  check(!!onB && frets(onB, 0, 0) === '1:5 2:5 3:2', `across the G–B major third the fifth moves up a fret: ${onB && frets(onB, 0, 0)}`);
  const dropD = empty(findTuningPreset('6-Str Drop D') ? '6-Str Drop D' : '6-Str Standard E');
  const pd = stampPowerChord(dropD, { barIndex: 0, position: 0, stringIndex: 6 }, eighth, 0, true);
  check(!!pd && frets(pd, 0, 0) === '4:0 5:0 6:0', `drop D gives the one-finger shape: ${pd && frets(pd, 0, 0)}`);
  check(stampPowerChord(std, { barIndex: 0, position: 0, stringIndex: 1 }, eighth, 3, false) === null, 'no power chord from the highest string');
  check(stampPowerChord(std, { barIndex: 0, position: 0, stringIndex: 6 }, eighth, 24, false) === null, 'no power chord when the fifth is off the fretboard');

  const one = writeFret(std, { barIndex: 0, position: 0, stringIndex: 6 }, 0, eighth);
  const pm = toggleNoteFlag(one, { barIndex: 0, position: 0, stringIndex: 6 }, 'palmMute');
  const r1 = repeatPreviousBeat(pm, { barIndex: 0, position: 1, stringIndex: 6 });
  check(!!r1 && frets(r1, 0, 1) === '6:0' && getBeatAt(r1, 0, 1)?.notes[0].palmMute === true, 'repeat copies the previous beat with its palm mute');
  check(repeatPreviousBeat(std, { barIndex: 0, position: 0, stringIndex: 6 }) === null, 'nothing to repeat at the very start');
  let chug = pm;
  let cur = { barIndex: 0, position: 1, stringIndex: 6 };
  const song = createDemoSong();
  for (let i = 0; i < 9; i++) {
    const next = repeatPreviousBeat(chug, cur);
    if (!next) break;
    chug = next;
    cur = moveCursorHorizontal(chug, song.bars.slice(0, 2), cur, 1);
  }
  check(chug.beats.filter((b) => b.barIndex === 0).length === 8 && chug.beats.filter((b) => b.barIndex === 1).length === 2, `repeat + advance fills 4/4 with eighths and carries into the next bar (${chug.beats.length} beats)`);

  const at = { barIndex: 0, position: 0, stringIndex: 6 };
  const sizes: unknown[] = [];
  let t = one;
  for (let i = 0; i < 5; i++) {
    t = toggleNoteFlag(t, at, 'bend');
    sizes.push(getBeatAt(t, 0, 0)?.notes[0].bend);
  }
  check(sizes.join(',') === 'half,full,oneHalf,pre,false', `B cycles the bend sizes: ${sizes.join(',')}`);
  const ph = toggleNoteFlag(toggleNoteFlag(one, at, 'harmonic'), at, 'pinchHarmonic');
  const n = getBeatAt(ph, 0, 0)?.notes[0];
  check(!!n && n.pinchHarmonic === true && n.harmonic === false, 'a pinch harmonic replaces a natural harmonic');
  const off = toggleNoteFlag(toggleNoteFlag(one, at, 'vibrato'), at, 'vibrato');
  check(!('vibrato' in (getBeatAt(off, 0, 0)?.notes[0] ?? {})), 'turning a technique off removes it from the note');
}

// ------------------------------------------------------------------------------------------------ Phase 3

{
  // Tempo from a bar, and ramps.
  const base = createDemoSong();
  const bars8 = { ...base, bpm: 120, bars: Array.from({ length: 8 }, (_, i) => ({ index: i, numerator: 4, denominator: 4 as const })) };
  const t1 = setTempoFromBar(bars8, 3, 150);
  check(getBarTempo(t1, 2) === 120 && getBarTempo(t1, 3) === 150 && getBarTempo(t1, 7) === 150, 'tempo from bar 4 holds until the end');
  check(setTempoFromBar(bars8, 0, 98).bpm === 98, 'tempo from bar 1 sets the song tempo');
  check(setTempoFromBar(t1, 3, 120).bars[3].tempoOverride === undefined, 'a change equal to the tempo before it is removed');
  check(clearTempoChange(t1, 3).bars[3].tempoOverride === undefined, 'remove a tempo change');
  const ramp = rampTempo(bars8, 2, 6, 120, 160);
  const tempos = ramp.bars.map((_, i) => getBarTempo(ramp, i)).join(',');
  check(tempos === '120,120,120,130,140,150,160,160', `ramp steps once per bar and holds: ${tempos}`);
  const down = rampTempo(bars8, 0, 3, 140, 110);
  check(down.bpm === 140 && getBarTempo(down, 3) === 110 && getBarTempo(down, 1) === 130, 'ritardando from bar 1');
  check(normalizeSong(JSON.parse(JSON.stringify(ramp))).bars[4].tempoOverride === 140, 'tempo changes survive save / load');

  // Sections and notes.
  let sec = setBarLabels(bars8, 0, { section: 'Intro' });
  sec = setBarLabels(sec, 2, { section: '  Verse  ', note: 'palm mute loosely' });
  sec = setBarLabels(sec, 6, { section: 'Chorus' });
  const list = listSections(sec.bars);
  check(list.map((x) => `${x.name}:${x.start}-${x.end}`).join(' ') === 'Intro:0-1 Verse:2-5 Chorus:6-7', `sections run to the next marker: ${list.map((x) => `${x.name}:${x.start}-${x.end}`).join(' ')}`);
  check(sectionAt(sec.bars, 4)?.name === 'Verse' && sec.bars[2].note === 'palm mute loosely', 'section lookup and bar note');
  check(setBarLabels(sec, 2, { note: null }).bars[2].note === undefined && setBarLabels(sec, 2, { note: null }).bars[2].section === 'Verse', 'removing a note keeps the marker');
  const loaded = normalizeSong(JSON.parse(JSON.stringify(sec)));
  check(loaded.bars[2].section === 'Verse' && loaded.bars[2].note === 'palm mute loosely', 'markers and notes survive save / load');
  const dup = duplicateBars(sec, 2, 5);
  check(dup.song.bars.length === 12 && listSections(dup.song.bars).map((x) => x.name).join(',') === 'Intro,Verse,Verse,Chorus', 'duplicating a section copies its marker');
  const del = deleteBars(sec, 2, 3);
  check(del.bars[2].section === 'Verse' && listSections(del.bars).length === 3, 'deleting the first bars of a section moves its marker on');
  const delAll = deleteBars(sec, 2, 5);
  check(listSections(delAll.bars).map((x) => x.name).join(',') === 'Intro,Chorus', 'deleting a whole section removes its marker');

  // Transpose.
  const gtr = createDemoSong();
  const rhythm = gtr.tracks.find(isPitchedTrack)!;
  const pitchesOf = (t: Track, bar: number) =>
    isPitchedTrack(t)
      ? t.beats
          .filter((b) => b.barIndex === bar && !b.isRest)
          .sort((a, b) => a.position - b.position)
          .flatMap((b) => b.notes.filter((n) => !n.dead).map((n) => notePitch(t, n)).sort((x, y) => x - y))
      : [];
  const up = transposeBars(gtr, [rhythm.id], 0, 0, 3);
  const before = pitchesOf(rhythm, 0);
  const after = pitchesOf(up.song.tracks.find((t) => t.id === rhythm.id)!, 0);
  check(after.length === before.length && after.every((p, i) => p === before[i] + 3), 'transpose +3 raises every note by 3 semitones');
  check(pitchesOf(up.song.tracks.find((t) => t.id === rhythm.id)!, 1).join() === pitchesOf(rhythm, 1).join(), 'transpose leaves other bars alone');
  const downT = transposeBars(gtr, [rhythm.id], 0, 0, -2);
  const afterDown = pitchesOf(downT.song.tracks.find((t) => t.id === rhythm.id)!, 0);
  const lowest = Math.min(...rhythm.tuning);
  const expectedDown = before.map((p) => p - 2).filter((p) => p >= lowest);
  check(
    afterDown.join() === expectedDown.join() && downT.dropped === before.length - expectedDown.length,
    `transpose −2: notes below the lowest string are dropped and counted (${downT.dropped}), the rest move down`,
  );
  const octave = transposeBars(gtr, [rhythm.id], 0, 0, 12);
  check(octave.notes > 0 && octave.dropped === 0 && pitchesOf(octave.song.tracks.find((t) => t.id === rhythm.id)!, 0).every((p, i) => p === before[i] + 12), 'transpose up an octave');

  // Harmonizer.
  check(harmonizePitch(52, 4, 'minor', 3, 'up') === 55, 'E → G: a 3rd above in E minor');
  check(harmonizePitch(54, 4, 'minor', 3, 'up') === 57, 'F# → A: a 3rd above in E minor');
  check(harmonizePitch(55, 4, 'minor', 3, 'up') === 59, 'G → B: a 3rd above in E minor');
  check(harmonizePitch(52, 4, 'minor', 5, 'up') === 59, 'E → B: a 5th above');
  check(harmonizePitch(60, 4, 'minor', 3, 'down') === 57, 'C → A: a 3rd below in E minor');
  check(harmonizePitch(62, 4, 'minor', 3, 'up') === 66 && harmonizePitch(59, 4, 'harmonicMinor', 3, 'up') === 63, 'D → F# in E minor, B → D# in E harmonic minor');
  const lead = createTrack({ instrumentType: 'electric-guitar', name: 'Lead', color: '#b85643', tuningPreset: '6-Str Standard E', fxPreset: 'Clean' }) as PitchedTrack;
  const harm = createTrack({ instrumentType: 'electric-guitar', name: 'Harm', color: '#b85643', tuningPreset: '6-Str Standard E', fxPreset: 'Clean' }) as PitchedTrack;
  const beat = (position: number, stringIndex: number, fret: number, extra: Partial<TabBeat> = {}): TabBeat => ({
    id: `b${position}`,
    barIndex: 0,
    position,
    duration: 8,
    dotted: false,
    isRest: false,
    notes: [{ stringIndex, fret, palmMute: false, hammerOn: false, bend: false, slide: false, harmonic: false, vibrato: position === 3 }],
    ...extra,
  });
  lead.beats = [beat(0, 2, 5), beat(1, 2, 7), beat(2, 1, 3), beat(3, 1, 5)];
  const hsong: Song = { ...createDemoSong(), bars: [{ index: 0, numerator: 4, denominator: 4 }], tracks: [lead, harm] };
  const h = harmonizeBars(hsong, { sourceId: lead.id, targetId: harm.id, start: 0, end: 0, interval: 3, direction: 'up', key: 4, scale: 'minor' });
  const ht = h.song.tracks[1] as PitchedTrack;
  const hp = ht.beats.sort((a, b) => a.position - b.position).map((b) => notePitch(ht, b.notes[0]));
  check(hp.join(',') === '67,69,71,72', `harmonized line in E minor: ${hp.join(',')}`);
  check(ht.beats.every((b) => b.duration === 8) && ht.beats[3].notes[0].vibrato === true, 'the harmony keeps the rhythm and the techniques');
  const maxSpan = Math.max(...ht.beats.map((b) => b.notes[0].fret)) - Math.min(...ht.beats.map((b) => b.notes[0].fret));
  check(maxSpan <= 5, `harmony notes stay in one hand position (span ${maxSpan} frets)`);
  const self = harmonizeBars(hsong, { sourceId: lead.id, targetId: lead.id, start: 0, end: 0, interval: 3, direction: 'up', key: 4, scale: 'minor' });
  check((self.song.tracks[0] as PitchedTrack).beats.every((b) => b.notes.length === 2), 'harmonizing into the same track adds double-stops');

  // Grooves and chokes.
  const bar44 = { index: 0, numerator: 4, denominator: 4 as const };
  const blast = grooveHits('blast', bar44);
  check(blast.filter((x) => x.midiNote === 36).length === 8 && blast.filter((x) => x.midiNote === 38).length === 8, 'blast beat: kick and snare alternate sixteenths');
  const dk = grooveHits('doubleKick', bar44);
  check(dk.filter((x) => x.midiNote === 36).length === 16 && dk.filter((x) => x.midiNote === 38).map((x) => x.tickOffset).join() === '480,1440', '16th double-kick with the backbeat on 2 and 4');
  const skank = grooveHits('skank', bar44);
  check(skank.some((x) => x.midiNote === 53) && skank.filter((x) => x.midiNote === 38).every((x) => x.tickOffset % 480 === 240), 'thrash skank: snare on the "and", ride bell on top');
  const half = grooveHits('halfTime', { index: 0, numerator: 7, denominator: 8 });
  check(half.every((x) => x.tickOffset < 1680) && half.some((x) => x.midiNote === 52), 'a groove stops at the bar line in 7/8');
  const drums = createDemoSong().tracks.find(isDrumTrack) as DrumTrack;
  const stamped = stampGroove(drums, createDemoSong().bars, 1, 2, 'blast');
  check(stamped.hits.filter((x) => x.barIndex === 1).length === blast.length && barContent(stamped, 0) === barContent(drums, 0), 'stamping replaces only the selected bars');
  const crash = { id: 'c', barIndex: 0, tickOffset: 0, midiNote: 49 as const, velocity: 110 };
  check(toggleChoke(crash).choke === true && toggleChoke(toggleChoke(crash)).choke === undefined, 'crash hits can be choked and un-choked');
  check(toggleChoke({ ...crash, midiNote: 38 }).choke === undefined, 'a snare cannot be choked');
  const withChoke = normalizeSong(JSON.parse(JSON.stringify({ ...createDemoSong(), tracks: [{ ...drums, hits: [{ ...crash, choke: true }, { ...crash, id: 'k', midiNote: 36, choke: true }, { ...crash, id: 'b', midiNote: 53 }] }] })));
  const wd = withChoke.tracks[0] as DrumTrack;
  check(wd.hits.length === 3 && wd.hits[0].choke === true && wd.hits[1].choke === undefined, 'chokes survive save / load; only cymbals keep them; ride bell loads');

  // MIDI: EZdrummer chokes on export, and import back.
  const ms = createDemoSong();
  ms.bars[0] = { ...ms.bars[0], section: 'Intro' };
  ms.bars[2] = { ...ms.bars[2], section: 'Verse', tempoOverride: 150 };
  const md = ms.tracks.find(isDrumTrack) as DrumTrack;
  md.hits = md.hits.filter((x) => !(x.barIndex === 1 && (x.midiNote === 49 || x.midiNote === 52 || x.midiNote === 51)));
  md.hits.push(
    { id: 'x1', barIndex: 1, tickOffset: 0, midiNote: 49, velocity: 112, choke: true },
    { id: 'x2', barIndex: 1, tickOffset: 960, midiNote: 52, velocity: 112, choke: true },
    { id: 'x3', barIndex: 1, tickOffset: 1440, midiNote: 51, velocity: 100, choke: true },
    { id: 'x4', barIndex: 1, tickOffset: 480, midiNote: 53, velocity: 96 },
  );
  const mid = exportSongToMidi(ms);
  const bytes = Array.from(mid);
  const has = (seq: number[]) => bytes.some((_, i) => seq.every((v, k) => bytes[i + k] === v));
  check(has([0x99, 54]), 'a choked crash is written as the Toontrack Cymbal 1 mute note (54)');
  check(has([0xa9, 52, 127]) && has([0xa9, 52, 0]) && has([0xa9, 51, 127]), 'a choked China / ride gets note pressure (Toontrack choke) and a reset');
  check(has([0x99, 53]), 'the ride bell is written on GM note 53');
  check(looksLikeMidi(mid), 'exported MIDI is recognised as MIDI');
  const back = importMidi(mid, 'round-trip.mid');
  console.log(`      ${describeMidiImport(back.report)}`);
  const bd = back.song.tracks.find(isDrumTrack) as DrumTrack;
  const chokes = bd.hits.filter((x) => x.choke).map((x) => `${x.barIndex}:${x.tickOffset}:${x.midiNote}`).sort().join(' ');
  check(chokes === '1:0:49 1:1440:51 1:960:52', `MIDI import turns Toontrack mutes and note pressure back into chokes: ${chokes}`);
  check(bd.hits.some((x) => x.barIndex === 1 && x.tickOffset === 480 && x.midiNote === 53), 'MIDI import keeps the ride bell');
  check(bd.hits.length === md.hits.length, `MIDI import keeps every drum hit (${bd.hits.length}/${md.hits.length})`);
  check(back.song.bars[0].section === 'Intro' && back.song.bars[2].section === 'Verse' && getBarTempo(back.song, 2) === 150 && back.song.bpm === ms.bpm, 'MIDI markers and tempo changes come back');
  for (const name of ['Rhythm Guitar L', 'Bass Guitar']) {
    const src = ms.tracks.find((t) => t.name === name)!;
    const got = back.song.tracks.find((t) => t.name === name);
    const a = [0, 1, 2, 3].map((b) => pitchesOf(src, b).join()).join('|');
    const b2 = got ? [0, 1, 2, 3].map((b) => pitchesOf(got, b).join()).join('|') : '';
    check(a === b2, `MIDI round trip keeps the pitches of ${name}`);
  }

  // MIDI import: triplets, channel 10 folding, Toontrack channel-pressure chokes, ergonomic frets.
  const vlq = (v: number) => {
    const out = [v & 0x7f];
    while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80);
    return out;
  };
  const trk = (events: [number, number[]][]) => {
    const body: number[] = [];
    let last = 0;
    for (const [t, data] of events.sort((x, y) => x[0] - y[0])) {
      body.push(...vlq(t - last), ...data);
      last = t;
    }
    body.push(0, 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
  };
  const div = 96;
  const tripletGtr: [number, number[]][] = [[0, [0xff, 0x03, 3, 0x47, 0x74, 0x72]]];
  // Bar 1: eighth-note triplets on beat 1 (E2, G2, A2), then a drop-tuned low D power chord.
  [[0, 40], [32, 43], [64, 45]].forEach(([t, p]) => tripletGtr.push([t, [0x90, p, 100]], [t + 30, [0x80, p, 0]]));
  tripletGtr.push([96, [0x90, 38, 100]], [96, [0x90, 45, 100]], [96, [0x90, 50, 100]], [192, [0x80, 38, 0]], [192, [0x80, 45, 0]], [192, [0x80, 50, 0]]);
  const drumEv: [number, number[]][] = [
    [0, [0x99, 35, 100]], [10, [0x89, 35, 0]],
    [0, [0x99, 57, 120]], [10, [0x89, 57, 0]],
    [48, [0xd9, 127]], [60, [0xd9, 0]],
    [96, [0x99, 40, 100]], [100, [0x89, 40, 0]],
    [96, [0x99, 75, 100]], [100, [0x89, 75, 0]],
  ];
  const conductor: [number, number[]][] = [[0, [0xff, 0x51, 3, 0x07, 0xa1, 0x20]], [0, [0xff, 0x58, 4, 4, 2, 24, 8]]];
  const smf = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, 0, div, ...trk(conductor), ...trk(tripletGtr), ...trk(drumEv)]);
  const imp = importMidi(smf, 'triplets.mid');
  console.log(`      ${describeMidiImport(imp.report)}`);
  const g = imp.song.tracks.find(isPitchedTrack)!;
  const first = g.beats.filter((b) => b.barIndex === 0).sort((a, b) => a.position - b.position);
  check(first.slice(0, 3).every((b) => b.tuplet === 3 && b.duration === 8) && imp.report.tripletBeats === 1, 'triplet eighths are detected');
  check(g.tuningPreset === '6-Str Drop D', `the tuning reaches the lowest note (${g.tuningPreset})`);
  const chord = first[3]?.notes.map((n) => `${n.stringIndex}/${n.fret}`).join(' ');
  check(chord === '4/0 5/0 6/0', `power chord on open strings in drop D: ${chord}`);
  const dr = imp.song.tracks.find(isDrumTrack)!;
  const desc = dr.hits.map((x) => `${x.tickOffset}:${x.midiNote}${x.choke ? 'c' : ''}`).sort().join(' ');
  check(desc === '0:36 0:49c 480:38', `channel 10 folds onto the kit and channel pressure chokes the crash: ${desc}`);
  check(imp.report.drumNotesUnmapped === 1, 'percussion outside the kit is counted');
  check(imp.song.bpm === 120, 'tempo from the tempo map');
}

// ------------------------------------------------------------------------------------------------ click-to-seek

{
  const spt = () => 0.001;
  const stopped = planSeek('stopped', 4, 8, 10, spt);
  check(stopped.kind === 'start-position' && stopped.bar === 4, 'stopped: a click sets the start position (no audio)');
  const paused = planSeek('paused', 5, 8, 10, spt);
  check(paused.kind === 'paused' && paused.pausedAt.barIndex === 5 && paused.pausedAt.tick === 0, 'paused: resume from the clicked bar, tick 0');
  const playing = planSeek('playing', 6, 8, 12.5, spt);
  check(
    playing.kind === 'reschedule' && playing.cursor.bar === 6 && playing.cursor.eventIdx === 0 && playing.cursor.lastScheduledTick === -1 && Math.abs(playing.cursor.barStart - (12.5 + START_OFFSET)) < 1e-9,
    'playing: the clock restarts at the clicked bar tick 0, just ahead of now',
  );
  check(planSeek('playing', 99, 8, 0, spt).kind === 'reschedule' && (planSeek('playing', 99, 8, 0, spt) as { cursor: { bar: number } }).cursor.bar === 7, 'a seek past the end clamps to the last bar');
  check(playStart(3, 8, null, null).bar === 3 && playStart(3, 8, { barIndex: 5, tick: 120 }, null).tick === 120, 'Play starts at the selected bar, or where it was paused');
  check(playStart(1, 8, null, { start: 4, end: 6 }).bar === 4, 'a loop pulls the start inside the loop');
  check(stopAction('playing') === 'stop' && stopAction('paused') === 'stop' && stopAction('stopped') === 'rewind', 'Stop stops; Stop again rewinds to bar 1');
  const markers = [
    { barIndex: 2, startTime: 10, secPerTick: 0.001, ticks: 1920 },
    { barIndex: 6, startTime: 11, secPerTick: 0.001, ticks: 1920 },
  ];
  const before = positionAt(markers, 10.5);
  const after = positionAt(markers, 11.24);
  check(before?.barIndex === 2 && after?.barIndex === 6 && Math.round(after.tickInBar) === 240, 'after a seek the playhead follows the new bar marker');
}

// ------------------------------------------------------------------------------------------------ key finder

{
  // A small song: a riff in one guitar, a root note bass line.
  const riffSong = (notes: [number, number, number][], bassRoots: number[] = [], bars = 1): Song => {
    const s = createDemoSong();
    const gtr = createTrack({ instrumentType: 'electric-guitar', name: 'Gtr', color: '#b85643', tuningPreset: '6-Str Standard E', fxPreset: 'Clean' }) as PitchedTrack;
    const bass = createTrack({ instrumentType: 'bass', name: 'Bass', color: '#7d5e8a', tuningPreset: '4-Str Bass Standard', fxPreset: 'Clean' }) as PitchedTrack;
    const beat = (track: PitchedTrack, bar: number, pos: number, pitch: number, duration: 1 | 2 | 4 | 8): TabBeat => {
      const string = track.tuning.findIndex((open) => pitch - open >= 0 && pitch - open <= 12);
      return { id: `b${bar}-${pos}-${pitch}`, barIndex: bar, position: pos, duration, dotted: false, isRest: false, notes: [{ stringIndex: string + 1, fret: pitch - track.tuning[string], palmMute: false, hammerOn: false, bend: false, slide: false, harmonic: false }] };
    };
    const per = new Map<number, number>();
    gtr.beats = notes.map(([bar, pitch, dur]) => {
      const pos = per.get(bar) ?? 0;
      per.set(bar, pos + 1);
      return beat(gtr, bar, pos, pitch, dur as 1 | 2 | 4 | 8);
    });
    bass.beats = bassRoots.map((p, i) => beat(bass, i, 0, p, 1));
    return { ...s, bars: Array.from({ length: bars }, (_, i) => ({ index: i, numerator: 4, denominator: 4 as const })), tracks: [gtr, bass] };
  };
  const dMinor = riffSong([[0, 50, 4], [0, 53, 8], [0, 57, 8], [0, 58, 8], [0, 57, 8], [0, 55, 8], [0, 53, 8], [1, 52, 8], [1, 53, 8], [1, 55, 8], [1, 57, 8], [1, 50, 2], [1, 48, 8]], [38, 38], 2);
  const dm = findSongKey(dMinor, { start: 0, end: 1 });
  check(dm.candidates[0]?.name === 'D minor', `D minor riff → ${dm.candidates.map((c) => c.name).join(', ')}`);
  check(dm.scaleNotes.join(' ') === 'D E F G A Bb C' && dm.relative === 'F major' && dm.outOfKey.length === 0, `D minor scale notes, relative F major (${dm.scaleNotes.join(' ')})`);
  const eMinor = riffSong([[0, 40, 8], [0, 40, 8], [0, 43, 8], [0, 40, 8], [0, 45, 8], [0, 40, 8], [0, 47, 8], [0, 46, 8], [1, 40, 4], [1, 50, 4], [1, 48, 4], [1, 47, 4]], [28, 28], 2);
  const em = findSongKey(eMinor, { start: 0, end: 1 });
  check(em.candidates[0]?.name === 'E minor', `E minor riff (with a chromatic Bb) → ${em.candidates[0]?.name}`);
  check(em.outOfKey.includes('A#') || em.outOfKey.includes('Bb'), `the passing note is listed as out of key (${em.outOfKey.join(', ')})`);
  const gMajor = riffSong([[0, 55, 4], [0, 59, 4], [0, 62, 4], [0, 59, 4], [1, 57, 4], [1, 60, 4], [1, 66, 4], [1, 67, 4]], [31, 26], 2);
  const gm = findSongKey(gMajor, { start: 0, end: 1 });
  check(gm.candidates[0]?.name === 'G major', `G major line → ${gm.candidates[0]?.name}`);
  const d5 = riffSong([[0, 38, 1]]);
  d5.tracks[0] = { ...(d5.tracks[0] as PitchedTrack), beats: [{ ...(d5.tracks[0] as PitchedTrack).beats[0], notes: [
    { stringIndex: 2, fret: 3, palmMute: false, hammerOn: false, bend: false, slide: false, harmonic: false },
    { stringIndex: 3, fret: 2, palmMute: false, hammerOn: false, bend: false, slide: false, harmonic: false },
    { stringIndex: 4, fret: 0, palmMute: false, hammerOn: false, bend: false, slide: false, harmonic: false },
  ] }] };
  const pc = findSongKey(d5, { start: 0, end: 0 });
  check(pc.tooFew && pc.candidates.length > 0 && pc.candidates.every((c) => c.name.startsWith('D') || c.name.startsWith('A') || c.name.startsWith('G')), `a D5 power chord is flagged "${TOO_FEW_MESSAGE}" (${pc.candidates.map((c) => c.name).join(', ')})`);
  const only = findSongKey(dMinor, { start: 0, end: 1, trackId: dMinor.tracks[1].id });
  check(only.pitchClasses.join() === '2' && only.tooFew, 'Selected Track Only: just the bass (one pitch class)');
  const muted = findSongKey({ ...dMinor, tracks: dMinor.tracks.map((t) => ({ ...t, muted: true })) }, { start: 0, end: 1 });
  check(muted.candidates.length === 0, 'muted tracks are ignored');
  const h = pitchHistogram(dMinor, { start: 0, end: 1 }).histogram;
  check(h[2] > h[9] && h[2] > h[5], 'the downbeat and bass bonus make D the heaviest pitch class');
  check(findKey(new Array(12).fill(0)).candidates.length === 0, 'no notes, no key');
  check(spellScale(2, 'harmonicMinor').join(' ') === 'D E F G A Bb C#' && spellScale(10, 'major').join(' ') === 'Bb C D Eb F G A' && spellScale(6, 'major').join(' ') === 'F# G# A# B C# D# E#', 'scales are spelled one letter per degree');
  check(spellScale(9, 'minorPentatonic').join(' ') === 'A C D E G' && keyName(4, 'phrygian') === 'E Phrygian' && relativeKey(2, 'dorian').root === 0, 'pentatonic spelling, mode names, parent keys');
}

// ------------------------------------------------------------------------------------------------ synth keyboard

{
  // A recorded take (new track + notes seconds apart) is one undo step; other edits still split by time.
  const base = createDemoSong();
  let h = historyReducer({ past: [], present: base, future: [], lastKey: null, lastTime: 0 }, { type: 'replace', song: base });
  const rename = (t: string) => (s: typeof base) => ({ ...s, title: t });
  h = historyReducer(h, { type: 'commit', updater: rename('a'), coalesceKey: `${TAKE_KEY_PREFIX}1`, now: 1000 });
  h = historyReducer(h, { type: 'commit', updater: rename('b'), coalesceKey: `${TAKE_KEY_PREFIX}1`, now: 5000 });
  h = historyReducer(h, { type: 'commit', updater: rename('c'), coalesceKey: `${TAKE_KEY_PREFIX}1`, now: 12000 });
  check(h.past.length === 1 && h.present.title === 'c', 'a take merges into one undo step however long it lasts');
  h = historyReducer(h, { type: 'undo' });
  check(h.present === base, 'one undo removes the whole take');
  h = historyReducer(h, { type: 'commit', updater: rename('x'), coalesceKey: 'bpm', now: 1000 });
  h = historyReducer(h, { type: 'commit', updater: rename('y'), coalesceKey: 'bpm', now: 3000 });
  check(h.past.length === 2, 'ordinary coalesce keys still split after a pause');
}

{
  const range = keyRange(3, 2);
  check(range[0] === 48 && range[range.length - 1] === 72 && range.length === 25, 'phone range C3–C5 (25 keys)');
  check(keyRange(3, 3)[36] === 84, 'desktop range C3–C6');
  check(clampLowOctave(9, 3) === 5 && clampLowOctave(0, 2) === 2 && clampLowOctave(6, 2) === 6, 'octave buttons stay within C2 and C8');
  check(keyRole(62, 2, 'minor') === 'root' && keyRole(65, 2, 'minor') === 'in' && keyRole(66, 2, 'minor') === 'out', 'D minor: D is the root, F in key, F# out');
  check(keyRole(70, 2, 'minor') === 'in' && keyRole(61, 2, 'harmonicMinor') === 'in' && keyRole(61, 2, 'minor') === 'out', 'Bb is in D minor; C# only in D harmonic minor');
  check(keyRole(66, 9, 'minorPentatonic') === 'out' && keyRole(67, 9, 'minorPentatonic') === 'in', 'A minor pentatonic: G in, F# out');
  check(playableNote(66, 2, 'minor', true) === null && playableNote(66, 2, 'minor', false) === 66 && playableNote(65, 2, 'minor', true) === 65, 'Lock to Key ignores out-of-key notes');
  check(isBlackKey(61) && !isBlackKey(60) && lowCMidi(3) === 48, 'black keys and low C');
  check(PC_KEYS.KeyZ === 0 && PC_KEYS.KeyS === 1 && PC_KEYS.KeyM === 11 && PC_KEYS.KeyQ === 12 && PC_KEYS.KeyI === 24, 'PC keys: Z–M low octave, Q–I an octave up');
  const q = quantizeTake(250, 200, 1920, 120);
  check(q.tick === 240 && q.length === 240 && !q.nextBar, `a take snaps to sixteenths (${q.tick}, ${q.length})`);
  const late = quantizeTake(1900, 30, 1920, 240);
  check(late.nextBar && late.tick === 0 && late.length === 240, 'a note at the very end of a bar lands on the next downbeat');

  // Recording into a synth track.
  const bar = { index: 0, numerator: 4, denominator: 4 as const };
  let keys = keyboardTrack('#4e7896');
  check(keys.instrumentType === 'synth' && keys.tuning.length === 8 && trackSound(keys).instrument === 'acoustic_grand_piano', 'a new Keys track: 8 strings, grand piano');
  keys = recordNote(keys, bar, 240, 62, 240)!;
  keys = recordNote(keys, bar, 480, 65, 480)!;
  keys = recordNote(keys, bar, 480, 69, 480)!;
  const spans = barNoteSpans(keys, bar).map((s) => `${s.start}-${s.end}:${keys.tuning[s.stringIndex - 1] + s.fret}`).sort();
  check(spans.join(' ') === '240-480:62 480-960:65 480-960:69', `recorded notes land on the grid (${spans.join(' ')})`);
  const rhythm = keys.beats.filter((b) => b.barIndex === 0).sort((a, b) => a.position - b.position).map((b) => `${b.duration}${b.isRest ? 'r' : ''}`).join(' ');
  check(rhythm === '8r 8 4', `the bar is rewritten as rest, eighth, quarter chord (${rhythm})`);
  const long = recordNote(keys, bar, 1440, 72, 720)!;
  check(barNoteSpans(long, bar).some((s) => s.start === 1440 && s.end === 1920), 'a note held past the bar line is cut at the bar end');
  const tied = recordNote(keys, bar, 0, 60, 600)!;
  const tiedSpan = barNoteSpans(tied, bar).find((s) => s.start === 0);
  check(tiedSpan?.end === 600 && tied.beats.some((b) => b.notes.some((n) => n.tied)), 'a 5-sixteenth note is written as tied notes');
  check(recordNote(keys, bar, 0, 10, 120) === null, 'a pitch below the instrument is refused');
}

// ------------------------------------------------------------------------------------------------ GM instruments

await (async () => {
  check(noteNameToMidi('C4') === 60 && noteNameToMidi('Bb3') === 58 && noteNameToMidi('Db2') === 37 && noteNameToMidi('A0') === 21, 'MIDI.js note names: C4 = 60, flats');
  check(nearestSample([40, 43, 46], 44) === 43 && nearestSample([40, 43, 46], 45) === 46 && nearestSample([40, 43], 41.4) === 40, 'nearest sample');
  check(Math.abs(playbackRateFor(43, 44) - Math.pow(2, 1 / 12)) < 1e-12 && playbackRateFor(60, 60) === 1, 'pitch shift by playbackRate');
  const r = resolveNote([40, 43, 46], 30);
  check(r?.sample === 40 && r.rate < 1, 'below the range: the lowest sample shifted down');
  for (const inst of GM_INSTRUMENTS) {
    const kept = keptNotes(inst);
    const maxGap = Math.max(...kept.slice(1).map((n, i) => n - kept[i]));
    if (maxGap > 3 || kept[0] !== inst.range[0] || kept[kept.length - 1] !== inst.range[1]) check(false, `${inst.id}: kept notes cover its range every 3 semitones`);
  }
  check(true, `${GM_INSTRUMENTS.length} instruments keep a sample at most every 3 semitones`);
  const fromScript = readInstrumentList();
  check(
    fromScript.length === GM_INSTRUMENTS.length && fromScript.every((s: { id: string; file: string; range: number[] }) => GM_INSTRUMENTS.some((i) => i.id === s.id && i.file === s.file && i.range[0] === s.range[0] && i.range[1] === s.range[1])),
    'scripts/fetch-instruments.mjs reads the same list as gmInstruments.ts',
  );
  check(defaultInstrument('bass') === 'electric_bass_finger' && defaultInstrument('electric-guitar') === 'electric_guitar_clean', 'default instruments per track type');
  check(noteInstrument('electric_guitar_clean', true) === 'electric_guitar_muted' && noteInstrument('distortion_guitar', true) === 'distortion_guitar', 'palm mutes on a clean electric use the muted-guitar samples');
  check(instrumentForProgram(0, 'synth') === 'acoustic_grand_piano' && instrumentForProgram(52, 'synth') === 'choir_aahs' && instrumentForProgram(91, 'synth') === 'pad_2_warm', 'GM program → instrument');
  check(importedSound(30, 'electric-guitar') === undefined && importedSound(4, 'synth')?.instrument === 'electric_piano_1', 'imported driven guitars keep the clean samples (the pedals add the drive)');
  const gtr = createTrack({ instrumentType: 'electric-guitar', name: 'G', color: '#b85643', tuningPreset: '6-Str Standard E', fxPreset: 'High-Gain Distortion' }) as PitchedTrack;
  check(gmProgram(gtr) === 30 && gmProgram({ ...gtr, sound: { engine: 'sampled', instrument: 'acoustic_guitar_steel' } }) === 25, 'MIDI export writes the program of the track’s sound');
  check(gmProgram({ ...createTrack({ instrumentType: 'synth', name: 'K', color: '#588568', tuningPreset: '6-Str Standard E', fxPreset: 'Clean' }), sound: { engine: 'sampled', instrument: 'choir_aahs' } } as PitchedTrack) === 52, 'a choir synth track exports GM program 53 (choir aahs)');
  const exported = Array.from(exportSongToMidi({ ...createDemoSong(), tracks: [{ ...gtr, sound: { engine: 'sampled', instrument: 'electric_piano_1' } }] }));
  check(exported.some((b, i) => (b & 0xf0) === 0xc0 && exported[i + 1] === 4), 'the .mid carries the program change');
  const loaded = normalizeSong(JSON.parse(JSON.stringify({ ...createDemoSong(), tracks: [{ ...gtr, sound: { engine: 'classic' } }, { ...gtr, id: 'x', sound: { engine: 'sampled', instrument: 'nope' } }] })));
  check(trackSound(loaded.tracks[0] as PitchedTrack).engine === 'classic' && (loaded.tracks[1] as PitchedTrack).sound === undefined, 'the sound engine is saved; unknown instruments fall back to the default');

  // Fallback: placeholders, missing files and broken loaders never throw; play() returns null (the synth plays).
  const ctx = { decodeAudioData: () => Promise.reject(new Error('bad')) } as unknown as BaseAudioContext;
  const sampler = new InstrumentSampler({
    choir_aahs: async () => 'if (typeof(MIDI) === "undefined") var MIDI = {}; MIDI.Soundfont.choir_aahs = {};',
    pad_2_warm: async () => {
      throw new Error('offline');
    },
    electric_piano_1: async () => '"C4": "data:audio/mp3;base64,AAAA"',
  });
  const results = await Promise.all([sampler.ensure(ctx, 'choir_aahs'), sampler.ensure(ctx, 'pad_2_warm'), sampler.ensure(ctx, 'electric_piano_1'), sampler.ensure(ctx, 'acoustic_grand_piano')]);
  check(results.every((ok) => ok === false), 'placeholder, failed download, undecodable and missing instruments report unavailable');
  check(sampler.status('pad_2_warm') === 'unavailable' && sampler.play(ctx as unknown as AudioContext, {} as AudioNode, 'pad_2_warm', { time: 0, duration: 1, midi: 60, velocity: 1 }) === null, 'an unavailable instrument plays nothing (the classic synth takes over)');
})();

console.log(failures === 0 ? 'ALL SONG OPERATION TESTS PASSED' : `${failures} SONG OPERATION TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
