/**
 * Unit tests for bar copy / paste / duplicate / clear / delete (src/utils/songOps.ts).
 *   npx tsx scripts/ci-songops-test.ts
 */
import { findTuningPreset } from '../src/constants/presets';
import { createDemoSong } from '../src/data/demoSong';
import { isDrumTrack, isPitchedTrack, type PitchedTrack, type Song, type Track } from '../src/types/song';
import { clearBars, copyBars, createTrack, deleteBars, isBarClipboard, normalizeSong, pasteBars } from '../src/utils/songOps';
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
    const t = createTrack({ name: 'G', instrumentType: 'electric-guitar', color: '#ff8a1f', tuningPreset: preset, fxPreset: 'Clean' }) as PitchedTrack;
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

console.log(failures === 0 ? 'ALL SONG OPERATION TESTS PASSED' : `${failures} SONG OPERATION TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
