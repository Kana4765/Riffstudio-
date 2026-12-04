import { DRUM_TRACK_COLOR, INSTRUMENT_OPTIONS, TRACK_COLORS, TUNING_PRESETS, type TuningPreset } from '../constants/presets';
import {
  MAX_NUMERATOR,
  PPQ,
  SECTION_MAX,
  clampBpm,
  isChokeable,
  type Bar,
  type DrumHit,
  type DrumMidiNote,
  type DrumTrack,
  type Duration,
  type PitchedInstrumentType,
  type PitchedTrack,
  type Song,
  type TabBeat,
  type TabNote,
  type TimeSigDenominator,
  type Track,
} from '../types/song';
import { decomposeRest } from './alphaTexGenerator';
import {
  CHOKE_PRESSURE_MIN,
  DRUM_FOLD,
  PRESSURE_CHOKE_NOTES,
  TOONTRACK_CRASH2_MUTE,
  TOONTRACK_CRASH_MUTE,
} from './drumMap';
import { cleanLabel, createTrack } from './songOps';
import { barTicks, uid } from './timing';

/**
 * Standard MIDI File import (format 0 and 1, no dependencies).
 *
 *  - Timing is rescaled to 480 PPQ. Each quarter note is snapped to a straight sixteenth grid, or to a sixteenth-
 *    triplet grid when its onsets clearly sit on triplets.
 *  - Time signatures and tempo changes take effect at the bar line where they fall (mid-bar changes move to the
 *    next bar line). Marker events become section markers.
 *  - Channel 10 (and tracks named like a drum kit) fold onto the 11-piece kit. Toontrack cymbal mutes (notes 54
 *    and 58) and note pressure / channel pressure become choked cymbals (see drumMap.ts).
 *  - Pitched parts become tab: chords are spread over the strings from high to low, each note on the string nearest
 *    the hand's current position, leaning toward low frets. Notes that don't fit the tuning are dropped and counted.
 */

export interface MidiImportReport {
  title: string;
  tracks: number;
  bars: number;
  /** Notes and hits moved by more than a 64th to reach the grid. */
  snapped: number;
  /** Quarter notes written as triplets. */
  tripletBeats: number;
  /** Tempo or meter changes that fell inside a bar and were moved to the next bar line. */
  movedChanges: number;
  /** Pitched notes with no playable string/fret (outside the tuning, or more notes than strings). */
  notesDropped: number;
  /** Percussion notes with no kit piece. */
  drumNotesUnmapped: number;
  /** Cymbal hits read as choked. */
  chokes: number;
  /** Tracks with pitch-bend data (bends aren't imported). */
  bendTracks: number;
  sections: number;
}

export function describeMidiImport(r: MidiImportReport): string {
  const parts = [`${r.tracks} track${r.tracks === 1 ? '' : 's'}, ${r.bars} bars`];
  const changed: string[] = [];
  if (r.snapped) changed.push(`snapped ${r.snapped} notes to the grid`);
  if (r.tripletBeats) changed.push(`${r.tripletBeats} triplet beat${r.tripletBeats === 1 ? '' : 's'}`);
  if (r.chokes) changed.push(`${r.chokes} cymbal choke${r.chokes === 1 ? '' : 's'}`);
  if (r.sections) changed.push(`${r.sections} section marker${r.sections === 1 ? '' : 's'}`);
  if (changed.length) parts.push(changed.join(', '));
  const lost: string[] = [];
  if (r.notesDropped) lost.push(`${r.notesDropped} unplayable notes`);
  if (r.drumNotesUnmapped) lost.push(`${r.drumNotesUnmapped} percussion notes outside the kit`);
  if (r.bendTracks) lost.push(`pitch bends on ${r.bendTracks} track${r.bendTracks === 1 ? '' : 's'}`);
  if (r.movedChanges) lost.push(`${r.movedChanges} mid-bar tempo/meter changes moved to the bar line`);
  if (lost.length) parts.push(`lost ${lost.join(', ')}`);
  return parts.join(' · ');
}

/** A Standard MIDI File starts with the "MThd" chunk. */
export function looksLikeMidi(bytes: Uint8Array): boolean {
  return bytes.length >= 14 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
}

export function isMidiFileName(name: string): boolean {
  return /\.(mid|midi|smf)$/i.test(name);
}

// ------------------------------------------------------------------------------------------------ SMF parsing

interface RawNote {
  start: number;
  end: number;
  pitch: number;
  velocity: number;
  channel: number;
}

interface RawTrack {
  name: string;
  notes: RawNote[];
  programs: Map<number, number>;
  /** Note pressure (0xAn) and channel pressure (0xDn) on any channel. */
  pressure: { tick: number; channel: number; note: number | null; value: number }[];
  bendChannels: Set<number>;
}

interface RawSong {
  division: number;
  tracks: RawTrack[];
  tempos: { tick: number; mpqn: number }[];
  meters: { tick: number; numerator: number; denominator: number }[];
  markers: { tick: number; text: string }[];
  title: string;
}

class Reader {
  pos = 0;
  constructor(readonly b: Uint8Array) {}
  u8(): number {
    if (this.pos >= this.b.length) throw new Error('unexpected end of file');
    return this.b[this.pos++];
  }
  u16(): number {
    return (this.u8() << 8) | this.u8();
  }
  u32(): number {
    return ((this.u8() << 24) >>> 0) + (this.u8() << 16) + (this.u8() << 8) + this.u8();
  }
  vlq(): number {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.u8();
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) return v;
    }
    return v;
  }
  text(len: number): string {
    const slice = this.b.subarray(this.pos, Math.min(this.b.length, this.pos + len));
    this.pos += len;
    return new TextDecoder('utf-8', { fatal: false }).decode(slice).replace(/\0/g, '').trim();
  }
}

function parseSmf(bytes: Uint8Array): RawSong {
  const r = new Reader(bytes);
  if (r.text(4) !== 'MThd') throw new Error('not a Standard MIDI File');
  const headerLen = r.u32();
  const headerEnd = r.pos + headerLen;
  r.u16(); // format: 0 and 1 are read the same way; 2 (rare) plays its tracks one after another and isn't supported
  const ntrks = r.u16();
  const division = r.u16();
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  if (division === 0) throw new Error('invalid MIDI timing');
  r.pos = headerEnd;
  const song: RawSong = { division, tracks: [], tempos: [], meters: [], markers: [], title: '' };
  for (let t = 0; t < ntrks && r.pos + 8 <= bytes.length; t++) {
    const id = r.text(4);
    const len = r.u32();
    const end = Math.min(bytes.length, r.pos + len);
    if (id !== 'MTrk') {
      r.pos = end;
      continue;
    }
    const track: RawTrack = { name: '', notes: [], programs: new Map(), pressure: [], bendChannels: new Set() };
    const open = new Map<string, { start: number; velocity: number }[]>();
    let tick = 0;
    let status = 0;
    while (r.pos < end) {
      tick += r.vlq();
      let b = r.u8();
      if (b === 0xff) {
        const type = r.u8();
        const l = r.vlq();
        const at = r.pos;
        if (type === 0x51 && l === 3) song.tempos.push({ tick, mpqn: (r.u8() << 16) | (r.u8() << 8) | r.u8() });
        else if (type === 0x58 && l >= 2) song.meters.push({ tick, numerator: r.u8(), denominator: 2 ** r.u8() });
        else if (type === 0x03) {
          const name = r.text(l);
          if (!track.name) track.name = name;
          if (t === 0 && !song.title) song.title = name;
        } else if (type === 0x06) song.markers.push({ tick, text: r.text(l) });
        else if (type === 0x2f) {
          r.pos = at + l;
          break;
        }
        r.pos = at + l;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        r.pos += r.vlq();
        continue;
      }
      let first: number;
      if (b & 0x80) {
        status = b;
        first = r.u8();
      } else {
        if (!status) throw new Error('corrupt MIDI track (running status without a status byte)');
        first = b;
      }
      const kind = status & 0xf0;
      const channel = status & 0x0f;
      const second = kind === 0xc0 || kind === 0xd0 ? 0 : r.u8();
      if (kind === 0x90 && second > 0) {
        const key = `${channel}:${first}`;
        const list = open.get(key) ?? [];
        list.push({ start: tick, velocity: second });
        open.set(key, list);
      } else if (kind === 0x80 || (kind === 0x90 && second === 0)) {
        const key = `${channel}:${first}`;
        const on = open.get(key)?.shift();
        if (on) track.notes.push({ start: on.start, end: Math.max(tick, on.start + 1), pitch: first, velocity: on.velocity, channel });
      } else if (kind === 0xc0) {
        if (!track.programs.has(channel)) track.programs.set(channel, first);
      } else if (kind === 0xa0) {
        track.pressure.push({ tick, channel, note: first, value: second });
      } else if (kind === 0xd0) {
        track.pressure.push({ tick, channel, note: null, value: first });
      } else if (kind === 0xe0) {
        if (((second << 7) | first) !== 8192) track.bendChannels.add(channel);
      }
    }
    // Notes never switched off end a quarter note later.
    for (const [key, list] of open) {
      const [channel, pitch] = key.split(':').map(Number);
      for (const on of list) track.notes.push({ start: on.start, end: on.start + division, pitch, velocity: on.velocity, channel });
    }
    track.notes.sort((a, b) => a.start - b.start || b.pitch - a.pitch);
    song.tracks.push(track);
    r.pos = end;
  }
  return song;
}

// ------------------------------------------------------------------------------------------------ grid

/** Ticks of the straight and the triplet grid inside a quarter note. */
const STRAIGHT = PPQ / 4;
const TRIPLET = PPQ / 6;
/** Moves larger than a 64th count as "snapped" in the report. */
const SNAP_REPORT = PPQ / 16;

/**
 * Per quarter note (absolute 480-PPQ index), whether its onsets sit on the sixteenth-triplet grid. A quarter is a
 * triplet one when its onsets are clearly closer to triplet positions than to sixteenths.
 */
function tripletQuarters(onsets: number[]): Set<number> {
  const byQuarter = new Map<number, number[]>();
  for (const t of onsets) {
    const q = Math.floor(t / PPQ);
    const list = byQuarter.get(q) ?? [];
    list.push(t - q * PPQ);
    byQuarter.set(q, list);
  }
  const out = new Set<number>();
  for (const [q, list] of byQuarter) {
    const err = (grid: number) => list.reduce((s, x) => s + Math.min(x % grid, grid - (x % grid)), 0);
    const straight = err(STRAIGHT);
    const triplet = err(TRIPLET);
    // Needs an onset off the straight grid, and the triplet grid has to explain it well.
    if (straight > PPQ / 24 && triplet < straight * 0.5) out.add(q);
  }
  return out;
}

function snapTick(t: number, triplets: Set<number>): number {
  const q = Math.floor(t / PPQ);
  const grid = triplets.has(q) ? TRIPLET : STRAIGHT;
  return Math.round(t / grid) * grid;
}

// ------------------------------------------------------------------------------------------------ bars

interface BarPlan {
  bars: Bar[];
  starts: number[];
  bpm: number;
  moved: number;
}

function planBars(raw: RawSong, scale: (t: number) => number, endTick: number): BarPlan {
  const meters = [...raw.meters].map((m) => ({ ...m, tick: scale(m.tick) })).sort((a, b) => a.tick - b.tick);
  const tempos = [...raw.tempos].map((m) => ({ ...m, tick: scale(m.tick) })).sort((a, b) => a.tick - b.tick);
  const meterAt = (tick: number) => {
    let m = { numerator: 4, denominator: 4 };
    for (const e of meters) if (e.tick <= tick) m = e;
    return m;
  };
  const tempoAt = (tick: number) => {
    let bpm = 120;
    for (const e of tempos) if (e.tick <= tick) bpm = 60_000_000 / Math.max(1, e.mpqn);
    return clampBpm(bpm);
  };
  const bars: Bar[] = [];
  const starts: number[] = [];
  let tick = 0;
  let prevTempo = tempoAt(0);
  const bpm = prevTempo;
  while ((tick < endTick || bars.length === 0) && bars.length < 2000) {
    const m = meterAt(tick);
    const numerator = Math.max(1, Math.min(MAX_NUMERATOR, Math.round(m.numerator)));
    const denominator = ([1, 2, 4, 8, 16, 32].includes(m.denominator) ? m.denominator : 4) as TimeSigDenominator;
    const bar: Bar = { index: bars.length, numerator, denominator };
    const tempo = tempoAt(tick);
    if (bars.length > 0 && tempo !== prevTempo) bar.tempoOverride = tempo;
    prevTempo = tempo;
    bars.push(bar);
    starts.push(tick);
    tick += barTicks(bar);
  }
  const inside = (t: number) => t > 0 && !starts.includes(t) && t < tick;
  const moved = meters.filter((m) => inside(m.tick)).length + tempos.filter((e) => inside(e.tick)).length;
  return { bars, starts, bpm, moved };
}

function barOf(starts: number[], tick: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// ------------------------------------------------------------------------------------------------ drums

const DRUM_NAME = /\b(drums?|drum ?kit|kit|percussion|perc|ezd(rummer)?\s*\d*|superior|sd3|beat)\b/i;

function looksLikeDrumPart(name: string, notes: RawNote[]): boolean {
  if (!DRUM_NAME.test(name) || notes.length === 0) return false;
  const inKit = notes.filter((n) => n.pitch >= 35 && n.pitch <= 59).length;
  return inKit / notes.length >= 0.8;
}

interface DrumResult {
  hits: DrumHit[];
  unmapped: number;
  chokes: number;
  snapped: number;
}

function importDrums(notes: RawNote[], pressure: RawTrack['pressure'], scale: (t: number) => number, plan: BarPlan, triplets: Set<number>): DrumResult {
  const byKey = new Map<string, DrumHit>();
  let unmapped = 0;
  let snapped = 0;
  const lastHit = new Map<number, DrumHit>();
  const hitsInOrder: { tick: number; hit: DrumHit }[] = [];
  for (const n of notes) {
    const mute = n.pitch === TOONTRACK_CRASH_MUTE || n.pitch === TOONTRACK_CRASH2_MUTE;
    const piece: DrumMidiNote | undefined = mute ? 49 : DRUM_FOLD[n.pitch];
    if (piece === undefined) {
      unmapped += 1;
      continue;
    }
    const raw = scale(n.start);
    const tick = snapTick(raw, triplets);
    if (Math.abs(tick - raw) > SNAP_REPORT) snapped += 1;
    const barIndex = barOf(plan.starts, tick);
    const offset = tick - plan.starts[barIndex];
    if (offset >= barTicks(plan.bars[barIndex])) continue;
    const key = `${barIndex}:${offset}:${piece}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.velocity = Math.max(existing.velocity, n.velocity);
      if (mute) existing.choke = true;
      continue;
    }
    const hit: DrumHit = { id: uid('hit'), barIndex, tickOffset: offset, midiNote: piece, velocity: Math.max(1, Math.min(127, n.velocity)) };
    if (mute) hit.choke = true;
    byKey.set(key, hit);
    hitsInOrder.push({ tick, hit });
  }
  // Note pressure on a cymbal chokes that cymbal's latest hit; channel pressure ("Choke All") every ringing cymbal.
  hitsInOrder.sort((a, b) => a.tick - b.tick);
  const window = PPQ * 4;
  for (const p of [...pressure].sort((a, b) => a.tick - b.tick)) {
    if (p.value < CHOKE_PRESSURE_MIN) continue;
    const at = scale(p.tick);
    lastHit.clear();
    for (const { tick, hit } of hitsInOrder) {
      if (tick > at) break;
      if (isChokeable(hit.midiNote)) lastHit.set(hit.midiNote, hit);
    }
    const targets: DrumHit[] = [];
    if (p.note === null) targets.push(...lastHit.values());
    else if (PRESSURE_CHOKE_NOTES.has(p.note)) {
      const piece = DRUM_FOLD[p.note];
      const h = piece !== undefined ? lastHit.get(piece) : undefined;
      if (h) targets.push(h);
    }
    for (const h of targets) {
      const start = hitsInOrder.find((x) => x.hit === h)?.tick ?? 0;
      if (at - start <= window) h.choke = true;
    }
  }
  const hits = [...byKey.values()];
  return { hits, unmapped, chokes: hits.filter((h) => h.choke).length, snapped };
}

// ------------------------------------------------------------------------------------------------ pitched parts

function instrumentOf(program: number | undefined, name: string, notes: RawNote[]): PitchedInstrumentType {
  if (/bass/i.test(name)) return 'bass';
  if (/acoustic|nylon/i.test(name)) return 'acoustic-guitar';
  if (/gtr|guitar|rhythm|lead/i.test(name)) return 'electric-guitar';
  if (program !== undefined) {
    if (program === 24 || program === 25) return 'acoustic-guitar';
    if (program >= 26 && program <= 31) return 'electric-guitar';
    if (program >= 32 && program <= 39) return 'bass';
    if (program < 24 || program >= 40) return 'synth';
  }
  const sorted = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 48;
  return median < 40 ? 'bass' : 'electric-guitar';
}

/** The tuning for a part: the instrument's standard tuning, or the closest preset that reaches its lowest note. */
function tuningFor(type: PitchedInstrumentType, notes: RawNote[]): TuningPreset {
  const kind = type === 'bass' ? 'bass' : 'guitar';
  const presets = TUNING_PRESETS.filter((p) => p.kind === kind);
  const lowest = notes.reduce((m, n) => Math.min(m, n.pitch), 127);
  const reach = presets.filter((p) => Math.min(...p.pitches) <= lowest);
  const standard = presets[0];
  if (!reach.length) return presets.reduce((a, b) => (Math.min(...b.pitches) < Math.min(...a.pitches) ? b : a), standard);
  if (reach.includes(standard)) return standard;
  // Fewest strings first, then the highest low string (the least detuned).
  return reach.sort((a, b) => a.pitches.length - b.pitches.length || Math.min(...b.pitches) - Math.min(...a.pitches))[0];
}

interface PlacedNote {
  start: number;
  end: number;
  stringIndex: number;
  fret: number;
}

/**
 * Spreads the notes over the strings. Each chord is placed from its lowest note up: the lowest note near the hand's
 * current position (leaning toward low frets and open strings), each next note near the fret of the one below it
 * on a higher string, so power chords and octaves come out as their usual shapes.
 */
function assignStrings(notes: { start: number; end: number; pitch: number }[], tuning: readonly number[]): { placed: PlacedNote[]; dropped: number } {
  const placed: PlacedNote[] = [];
  const sounding: PlacedNote[] = [];
  let hand = 0;
  let dropped = 0;
  const groups = new Map<number, { start: number; end: number; pitch: number }[]>();
  for (const n of notes) groups.set(n.start, [...(groups.get(n.start) ?? []), n]);
  for (const start of [...groups.keys()].sort((a, b) => a - b)) {
    // Strings still held by earlier notes stay taken.
    for (let i = sounding.length - 1; i >= 0; i--) if (sounding[i].end <= start) sounding.splice(i, 1);
    const used = new Set(sounding.map((s) => s.stringIndex));
    const chord = groups.get(start)!.sort((a, b) => a.pitch - b.pitch);
    const frets: number[] = [];
    let anchor = hand;
    let below = Number.POSITIVE_INFINITY;
    for (const n of chord) {
      let best: { stringIndex: number; fret: number; score: number } | null = null;
      tuning.forEach((open, i) => {
        const fret = n.pitch - open;
        if (fret < 0 || fret > 24 || used.has(i + 1)) return;
        // Higher notes of a chord go on higher strings (smaller index) than the note below them.
        const score = Math.abs(fret - anchor) + fret * 0.15 + (i + 1 < below ? 0 : 3);
        if (!best || score < best.score) best = { stringIndex: i + 1, fret, score };
      });
      const spot = best as { stringIndex: number; fret: number } | null;
      if (!spot) {
        dropped += 1;
        continue;
      }
      used.add(spot.stringIndex);
      below = spot.stringIndex;
      if (spot.fret > 0) anchor = spot.fret;
      const p: PlacedNote = { start: n.start, end: n.end, stringIndex: spot.stringIndex, fret: spot.fret };
      placed.push(p);
      sounding.push(p);
      if (spot.fret > 0) frets.push(spot.fret);
    }
    if (frets.length) hand = frets.reduce((a, b) => a + b, 0) / frets.length;
  }
  return { placed, dropped };
}

const APP_DURATIONS: readonly number[] = [1, 2, 4, 8, 16, 32];

/** Tab beats of one part: one beat per span between onsets/endings; long spans continue as tied notes. */
function buildBeats(placed: PlacedNote[], plan: BarPlan): TabBeat[] {
  const beats: TabBeat[] = [];
  plan.bars.forEach((bar, barIndex) => {
    const barStart = plan.starts[barIndex];
    const barEnd = barStart + barTicks(bar);
    const inBar = placed.filter((p) => p.start < barEnd && p.end > barStart);
    const cuts = new Set<number>([barStart, barEnd]);
    for (const p of inBar) {
      if (p.start > barStart) cuts.add(p.start);
      if (p.end < barEnd) cuts.add(p.end);
    }
    const edges = [...cuts].sort((a, b) => a - b);
    let position = 0;
    for (let k = 0; k < edges.length - 1; k++) {
      const from = edges[k];
      const len = edges[k + 1] - from;
      const sounding = inBar.filter((p) => p.start <= from && p.end > from);
      const pieces = decomposeRest(len).filter((x) => APP_DURATIONS.includes(x.duration));
      pieces.forEach((piece, i) => {
        const notes: TabNote[] = [...sounding].sort((a, b) => a.stringIndex - b.stringIndex).map((p) => ({
          stringIndex: p.stringIndex,
          fret: p.fret,
          palmMute: false,
          hammerOn: false,
          bend: false,
          slide: false,
          harmonic: false,
          ...(i > 0 || p.start < from ? { tied: true } : {}),
        }));
        const beat: TabBeat = {
          id: uid('beat'),
          barIndex,
          position: position++,
          duration: piece.duration as Duration,
          dotted: piece.dotted,
          isRest: notes.length === 0,
          notes,
        };
        if (piece.triplet) beat.tuplet = 3;
        beats.push(beat);
      });
    }
    // Trailing rests carry no information: drop them (the editor pads bars).
    while (beats.length && beats[beats.length - 1].barIndex === barIndex && beats[beats.length - 1].isRest) beats.pop();
  });
  return beats;
}

// ------------------------------------------------------------------------------------------------ import

/** Reads a Standard MIDI File into a RiffForge song. Throws a readable error for files it can't read. */
export function importMidi(bytes: Uint8Array, fileName: string): { song: Song; report: MidiImportReport } {
  let raw: RawSong;
  try {
    raw = parseSmf(bytes);
  } catch (err) {
    throw new Error(`Couldn't read this MIDI file (${err instanceof Error ? err.message : String(err)})`);
  }
  const scale = (t: number) => Math.round((t * PPQ) / raw.division);

  // Parts: drums (channel 10 or a drum-named part), and one pitched part per track and channel.
  interface Part {
    name: string;
    drums: boolean;
    notes: RawNote[];
    pressure: RawTrack['pressure'];
    program?: number;
    bends: boolean;
  }
  const parts: Part[] = [];
  raw.tracks.forEach((t, ti) => {
    const channels = [...new Set(t.notes.map((n) => n.channel))].sort((a, b) => a - b);
    for (const ch of channels) {
      const notes = t.notes.filter((n) => n.channel === ch);
      const baseName = t.name || `Track ${ti + 1}`;
      const name = channels.length > 1 ? `${baseName} (ch ${ch + 1})` : baseName;
      const drums = ch === 9 || looksLikeDrumPart(name, notes);
      parts.push({ name, drums, notes, pressure: t.pressure.filter((p) => p.channel === ch), program: t.programs.get(ch), bends: t.bendChannels.has(ch) });
    }
  });
  if (parts.length === 0) throw new Error('This MIDI file has no notes');

  let endTick = 1;
  for (const p of parts) for (const n of p.notes) endTick = Math.max(endTick, scale(n.end));
  const plan = planBars(raw, scale, endTick);
  for (const m of raw.markers) {
    const name = cleanLabel(m.text, SECTION_MAX);
    if (!name) continue;
    const i = barOf(plan.starts, scale(m.tick));
    if (!plan.bars[i].section) plan.bars[i].section = name;
  }

  const report: MidiImportReport = {
    title: '',
    tracks: 0,
    bars: plan.bars.length,
    snapped: 0,
    tripletBeats: 0,
    movedChanges: plan.moved,
    notesDropped: 0,
    drumNotesUnmapped: 0,
    chokes: 0,
    bendTracks: 0,
    sections: plan.bars.filter((b) => b.section).length,
  };
  const tracks: Track[] = [];
  let color = 0;
  for (const part of parts) {
    const triplets = tripletQuarters(part.notes.map((n) => scale(n.start)));
    report.tripletBeats += triplets.size;
    if (part.drums) {
      const r = importDrums(part.notes, part.pressure, scale, plan, triplets);
      report.drumNotesUnmapped += r.unmapped;
      report.chokes += r.chokes;
      report.snapped += r.snapped;
      const base = createTrack({ instrumentType: 'drums', name: part.name, color: DRUM_TRACK_COLOR, tuningPreset: '', fxPreset: 'Clean', kit: 'metal' }) as DrumTrack;
      tracks.push({ ...base, hits: r.hits });
      continue;
    }
    const type = instrumentOf(part.program, part.name, part.notes);
    const option = INSTRUMENT_OPTIONS.find((o) => o.type === type) ?? INSTRUMENT_OPTIONS[0];
    const tuning = tuningFor(type, part.notes);
    const snapped = part.notes.map((n) => {
      const s = scale(n.start);
      const start = snapTick(s, triplets);
      if (Math.abs(start - s) > SNAP_REPORT) report.snapped += 1;
      const grid = triplets.has(Math.floor(start / PPQ)) ? TRIPLET : STRAIGHT;
      const end = Math.max(start + grid, snapTick(scale(n.end), triplets));
      return { start, end, pitch: n.pitch };
    });
    // A note ends where the next note on the same pitch starts (no overlapping re-strikes).
    snapped.sort((a, b) => a.start - b.start);
    // Short gaps (up to a sixteenth, and no longer than the note) are staccato playing, not rests: close them.
    const onsets = [...new Set(snapped.map((n) => n.start))].sort((a, b) => a - b);
    for (const n of snapped) {
      const next = onsets.find((t) => t > n.start);
      if (next !== undefined && next > n.end && next - n.end <= STRAIGHT && next - n.end <= n.end - n.start) n.end = next;
    }
    const nextOnPitch = new Map<number, number>();
    for (let i = snapped.length - 1; i >= 0; i--) {
      const n = snapped[i];
      const next = nextOnPitch.get(n.pitch);
      if (next !== undefined && next > n.start && next < n.end) n.end = next;
      nextOnPitch.set(n.pitch, n.start);
    }
    const { placed, dropped } = assignStrings(snapped, tuning.pitches);
    report.notesDropped += dropped;
    if (part.bends) report.bendTracks += 1;
    const base = createTrack({
      instrumentType: type,
      name: part.name,
      color: TRACK_COLORS[color++ % TRACK_COLORS.length],
      tuningPreset: tuning.name,
      fxPreset: option.defaultPreset,
    }) as PitchedTrack;
    tracks.push({ ...base, beats: buildBeats(placed, plan) });
  }
  report.tracks = tracks.length;
  const title = raw.title || fileName.replace(/\.[^.]+$/, '') || 'Imported MIDI';
  report.title = title;
  return { song: { id: uid('song'), title, artist: '', bpm: plan.bpm, bars: plan.bars, tracks }, report };
}
