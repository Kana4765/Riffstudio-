import {
  CUSTOM_PRESET,
  CUSTOM_TUNING_RANGE,
  LEGACY_TRACK_COLORS,
  TRACK_COLORS,
  createFxChain,
  findTuningPreset,
  isFxPresetName,
  tuningName,
  type FxPresetName,
} from '../constants/presets';
import {
  bendTypeOf,
  BAR_NOTE_MAX,
  DRUM_NOTES,
  isChokeable,
  SECTION_MAX,
  DURATIONS,
  MAX_BPM,
  isBuiltInKit,
  migrateKitId,
  toBuiltInKit,
  MIN_BPM,
  DENOMINATORS,
  MAX_NUMERATOR,
  PPQ,
  clampBpm,
  isPitchedTrack,
  type Bar,
  type DrumHit,
  type DrumMidiNote,
  type DrumTrack,
  type Duration,
  type FxChainSettings,
  type InstrumentType,
  type PitchedInstrumentType,
  type PitchedTrack,
  type Song,
  type TabBeat,
  type TabNote,
  type TimeSigDenominator,
  type TimeSigNumerator,
  type Track,
  type TrackSound,
} from '../types/song';
import { isGmInstrumentId } from '../audio/gmInstruments';
import { buildBarBeats, type BarNote } from './barBuilder';
import { barTicks, clamp, getBarTempo, layoutBar, notePitch, uid } from './timing';

export interface NewTrackOptions {
  instrumentType: InstrumentType;
  name: string;
  color: string;
  tuningPreset: string;
  fxPreset: FxPresetName;
  /** Drum tracks: built-in kit id (default 'rock'). */
  kit?: string;
}

export function createTrack(opts: NewTrackOptions): Track {
  const base = { id: uid('trk'), name: opts.name, color: opts.color, volume: 0.8, pan: 0, muted: false, solo: false };
  if (opts.instrumentType === 'drums') {
    const drum: DrumTrack = { ...base, instrumentType: 'drums', kit: opts.kit && isBuiltInKit(opts.kit) ? opts.kit : 'rock', hits: [] };
    return drum;
  }
  const preset =
    findTuningPreset(opts.tuningPreset) ??
    findTuningPreset(opts.instrumentType === 'bass' ? '4-Str Bass Standard' : '6-Str Standard E');
  const pitched: PitchedTrack = {
    ...base,
    instrumentType: opts.instrumentType,
    tuning: preset ? [...preset.pitches] : [64, 59, 55, 50, 45, 40],
    tuningPreset: preset?.name ?? '6-Str Standard E',
    fxChain: createFxChain(opts.fxPreset),
    beats: [],
  };
  return pitched;
}

export function reindexBars(bars: Bar[]): Bar[] {
  return bars.map((b, i) => ({ ...b, index: i }));
}

/** Inserts a bar after `afterIndex`, copying its time signature, and shifts later content. */
export function addBarAfter(song: Song, afterIndex: number): Song {
  const source = song.bars[afterIndex] ?? song.bars[song.bars.length - 1];
  const insertAt = Math.min(afterIndex + 1, song.bars.length);
  const newBar: Bar = { index: insertAt, numerator: source?.numerator ?? 4, denominator: source?.denominator ?? 4 };
  const bars = reindexBars([...song.bars.slice(0, insertAt), newBar, ...song.bars.slice(insertAt)]);
  const tracks = song.tracks.map((t): Track => {
    if (t.instrumentType === 'drums') {
      return { ...t, hits: t.hits.map((h) => (h.barIndex >= insertAt ? { ...h, barIndex: h.barIndex + 1 } : h)) };
    }
    return { ...t, beats: t.beats.map((b) => (b.barIndex >= insertAt ? { ...b, barIndex: b.barIndex + 1 } : b)) };
  });
  return { ...song, bars, tracks };
}

/** Removes a bar and everything in it; the song always keeps at least one bar. */
export function deleteBar(song: Song, barIndex: number): Song {
  if (song.bars.length <= 1) {
    const tracks = song.tracks.map((t): Track =>
      t.instrumentType === 'drums' ? { ...t, hits: [] } : { ...t, beats: [] },
    );
    return { ...song, tracks };
  }
  // Deleting the first bar of a section moves its marker to the next bar (unless that bar starts a section).
  const removed = song.bars[barIndex];
  const bars = reindexBars(
    song.bars
      .filter((b) => b.index !== barIndex)
      .map((b) => (removed?.section && b.index === barIndex + 1 && !b.section ? { ...b, section: removed.section } : b)),
  );
  const tracks = song.tracks.map((t): Track => {
    if (t.instrumentType === 'drums') {
      return {
        ...t,
        hits: t.hits
          .filter((h) => h.barIndex !== barIndex)
          .map((h) => (h.barIndex > barIndex ? { ...h, barIndex: h.barIndex - 1 } : h)),
      };
    }
    return {
      ...t,
      beats: t.beats
        .filter((b) => b.barIndex !== barIndex)
        .map((b) => (b.barIndex > barIndex ? { ...b, barIndex: b.barIndex - 1 } : b)),
    };
  });
  return { ...song, bars, tracks };
}

export function setBarTimeSignature(
  song: Song,
  barIndex: number,
  numerator: TimeSigNumerator,
  denominator: TimeSigDenominator,
): Song {
  const bars = song.bars.map((b) => (b.index === barIndex ? { ...b, numerator, denominator } : b));
  const length = barTicks({ numerator, denominator });
  const tracks = song.tracks.map((t): Track =>
    t.instrumentType === 'drums'
      ? { ...t, hits: t.hits.filter((h) => h.barIndex !== barIndex || h.tickOffset < length) }
      : t,
  );
  return { ...song, bars, tracks };
}

/** Inserts a deep copy of a track right after it. `newId` is supplied by the caller so it can select the copy. */
export function duplicateTrack(song: Song, trackId: string, newId: string): Song {
  const idx = song.tracks.findIndex((t) => t.id === trackId);
  if (idx < 0) return song;
  const src = song.tracks[idx];
  let copy: Track;
  if (src.instrumentType === 'drums') {
    copy = { ...src, id: newId, name: `${src.name} (copy)`, solo: false, hits: src.hits.map((h) => ({ ...h, id: uid('hit') })) };
  } else {
    copy = {
      ...src,
      id: newId,
      name: `${src.name} (copy)`,
      solo: false,
      tuning: [...src.tuning],
      fxChain: {
        preset: src.fxChain.preset,
        overdrive: { ...src.fxChain.overdrive },
        distortion: { ...src.fxChain.distortion },
      },
      beats: src.beats.map((b) => ({ ...b, id: uid('beat'), notes: b.notes.map((n) => ({ ...n })) })),
    };
  }
  const tracks = [...song.tracks.slice(0, idx + 1), copy, ...song.tracks.slice(idx + 1)];
  return { ...song, tracks };
}

export function updateTrack(song: Song, trackId: string, updater: (t: Track) => Track): Song {
  return { ...song, tracks: song.tracks.map((t) => (t.id === trackId ? updater(t) : t)) };
}

/** Changes tuning; notes on strings that no longer exist are dropped. */
export function applyTuning(track: PitchedTrack, presetName: string): PitchedTrack {
  const preset = findTuningPreset(presetName);
  if (!preset) return track;
  const strings = preset.pitches.length;
  return {
    ...track,
    tuning: [...preset.pitches],
    tuningPreset: preset.name,
    beats: track.beats.map((b) => ({ ...b, notes: b.notes.filter((n) => n.stringIndex <= strings) })),
  };
}

/**
 * Sets a per-string tuning (highest string first). Frets are kept, so notes sound at the new pitch; notes on
 * strings the tuning doesn't have are dropped. Pitches are clamped to the custom-tuning range.
 */
export function applyCustomTuning(track: PitchedTrack, pitches: readonly number[]): PitchedTrack {
  if (pitches.length < 1) return track;
  const tuning = pitches.map((p) => Math.round(Math.min(CUSTOM_TUNING_RANGE.max, Math.max(CUSTOM_TUNING_RANGE.min, p))));
  return {
    ...track,
    tuning,
    tuningPreset: tuningName(tuning),
    beats: track.beats.map((b) => ({ ...b, notes: b.notes.filter((n) => n.stringIndex <= tuning.length) })),
  };
}

export function applyFxPreset(track: PitchedTrack, presetName: string): PitchedTrack {
  if (!isFxPresetName(presetName)) return { ...track, fxChain: { ...track.fxChain, preset: CUSTOM_PRESET } };
  return { ...track, fxChain: createFxChain(presetName) };
}

// ---------------------------------------------------------------------------------------------
// JSON validation / normalisation for loaded project files
// ---------------------------------------------------------------------------------------------

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown): boolean {
  return v === true;
}

function normalizeBar(v: unknown, index: number): Bar {
  const r = isRec(v) ? v : {};
  const rawNum = typeof r.numerator === 'number' ? Math.round(r.numerator) : 4;
  const numerator: TimeSigNumerator = rawNum >= 1 && rawNum <= MAX_NUMERATOR ? rawNum : 4;
  const denominator: TimeSigDenominator = (DENOMINATORS as readonly number[]).includes(r.denominator as number)
    ? (r.denominator as TimeSigDenominator)
    : 4;
  const bar: Bar = { index, numerator, denominator };
  if (typeof r.tempoOverride === 'number' && r.tempoOverride >= MIN_BPM && r.tempoOverride <= MAX_BPM) {
    bar.tempoOverride = r.tempoOverride;
  }
  const section = cleanLabel(r.section, SECTION_MAX);
  if (section) bar.section = section;
  const note = cleanLabel(r.note, BAR_NOTE_MAX);
  if (note) bar.note = note;
  return bar;
}

/** A valid #rrggbb track colour; colours of the old saturated palette become their matte console equivalents. */
function trackColor(v: unknown): string {
  const c = typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : TRACK_COLORS[0];
  return LEGACY_TRACK_COLORS[c] ?? c;
}

/** Trims and shortens a section name or bar note; empty text means none. */
export function cleanLabel(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return t || undefined;
}

function normalizeNote(v: unknown, strings: number): TabNote | null {
  if (!isRec(v)) return null;
  const stringIndex = Math.round(num(v.stringIndex, 0, 0, 12));
  if (stringIndex < 1 || stringIndex > strings) return null;
  return {
    stringIndex,
    fret: Math.round(num(v.fret, 0, 0, 24)),
    palmMute: bool(v.palmMute),
    hammerOn: bool(v.hammerOn),
    bend: bendTypeOf(v.bend),
    slide: bool(v.slide),
    harmonic: bool(v.harmonic),
    ...(v.tied === true ? { tied: true } : {}),
    ...(v.dead === true ? { dead: true } : {}),
    ...(v.pinchHarmonic === true ? { pinchHarmonic: true } : {}),
    ...(v.vibrato === true ? { vibrato: true } : {}),
    ...(v.letRing === true ? { letRing: true } : {}),
    ...(v.tap === true ? { tap: true } : {}),
    ...(v.tremolo === true ? { tremolo: true } : {}),
  };
}

function normalizeBeat(v: unknown, strings: number, barCount: number): TabBeat | null {
  if (!isRec(v)) return null;
  const barIndex = Math.round(num(v.barIndex, -1, -1, 100000));
  if (barIndex < 0 || barIndex >= barCount) return null;
  const duration = (DURATIONS as readonly number[]).includes(v.duration as number) ? (v.duration as Duration) : 4;
  const notes = Array.isArray(v.notes)
    ? v.notes.map((n) => normalizeNote(n, strings)).filter((n): n is TabNote => n !== null)
    : [];
  const beat: TabBeat = {
    id: str(v.id, uid('beat')),
    barIndex,
    position: Math.round(num(v.position, 0, 0, 1000)),
    duration,
    dotted: bool(v.dotted),
    isRest: bool(v.isRest),
    notes,
  };
  if (v.tuplet === 3) beat.tuplet = 3;
  return beat;
}

function normalizeFx(v: unknown): FxChainSettings {
  const base = createFxChain('Clean');
  if (!isRec(v)) return base;
  const od = isRec(v.overdrive) ? v.overdrive : {};
  const ds = isRec(v.distortion) ? v.distortion : {};
  return {
    preset: str(v.preset, CUSTOM_PRESET),
    overdrive: {
      enabled: bool(od.enabled),
      drive: num(od.drive, base.overdrive.drive, 0, 100),
      tone: num(od.tone, base.overdrive.tone, 0, 100),
      level: num(od.level, base.overdrive.level, 0, 100),
    },
    distortion: {
      enabled: bool(ds.enabled),
      gain: num(ds.gain, base.distortion.gain, 0, 100),
      tone: num(ds.tone, base.distortion.tone, 0, 100),
      level: num(ds.level, base.distortion.level, 0, 100),
    },
  };
}

function normalizeHit(v: unknown, bars: Bar[]): DrumHit | null {
  if (!isRec(v)) return null;
  const barIndex = Math.round(num(v.barIndex, -1, -1, 100000));
  const bar = bars[barIndex];
  if (!bar) return null;
  const tickOffset = Math.round(num(v.tickOffset, -1, -1, 100000));
  if (tickOffset < 0 || tickOffset >= barTicks(bar)) return null;
  const midiNote = v.midiNote as number;
  if (!(DRUM_NOTES as readonly number[]).includes(midiNote)) return null;
  return {
    id: str(v.id, uid('hit')),
    barIndex,
    tickOffset,
    midiNote: midiNote as DrumMidiNote,
    velocity: Math.round(num(v.velocity, 100, 1, 127)),
    ...(v.choke === true && isChokeable(midiNote) ? { choke: true } : {}),
  };
}

const INSTRUMENTS: readonly InstrumentType[] = ['electric-guitar', 'acoustic-guitar', 'bass', 'synth', 'drums'];

function normalizeTrack(v: unknown, bars: Bar[], index: number): Track | null {
  if (!isRec(v)) return null;
  const instrumentType = INSTRUMENTS.includes(v.instrumentType as InstrumentType)
    ? (v.instrumentType as InstrumentType)
    : null;
  if (!instrumentType) return null;
  const base = {
    id: str(v.id, uid('trk')),
    name: str(v.name, `Track ${index + 1}`),
    color: trackColor(v.color),
    volume: num(v.volume, 0.8, 0, 1),
    pan: num(v.pan, 0, -1, 1),
    muted: bool(v.muted),
    solo: bool(v.solo),
  };
  if (instrumentType === 'drums') {
    const hits = Array.isArray(v.hits) ? v.hits.map((h) => normalizeHit(h, bars)).filter((h): h is DrumHit => h !== null) : [];
    const rawKit = migrateKitId(v.kit) ?? 'rock';
    const drum: DrumTrack = { ...base, instrumentType: 'drums', kit: rawKit, hits };
    if (!isBuiltInKit(rawKit)) {
      if (typeof v.kitName === 'string') drum.kitName = v.kitName.slice(0, 80);
      drum.kitBase = toBuiltInKit(v.kitBase);
    }
    return drum;
  }
  const pitchedType: PitchedInstrumentType = instrumentType;
  const tuning = Array.isArray(v.tuning)
    ? v.tuning.filter((p): p is number => typeof p === 'number' && p >= 0 && p <= 127).map((p) => Math.round(p))
    : [];
  const safeTuning = tuning.length >= 4 && tuning.length <= 8 ? tuning : [64, 59, 55, 50, 45, 40];
  const beats = Array.isArray(v.beats)
    ? v.beats.map((b) => normalizeBeat(b, safeTuning.length, bars.length)).filter((b): b is TabBeat => b !== null)
    : [];
  return {
    ...base,
    instrumentType: pitchedType,
    tuning: safeTuning,
    tuningPreset: str(v.tuningPreset, 'Custom'),
    fxChain: normalizeFx(v.fxChain),
    ...normalizeSound(v.sound),
    beats: renumberAllPositions(beats),
  };
}

/** Keeps a valid `sound` (classic engine, or a known GM instrument); anything else means the sampled default. */
function normalizeSound(v: unknown): { sound?: TrackSound } {
  if (!isRec(v)) return {};
  const engine = v.engine === 'classic' ? 'classic' : 'sampled';
  const instrument = isGmInstrumentId(v.instrument) ? v.instrument : undefined;
  if (engine === 'sampled' && !instrument) return {};
  return { sound: { engine, ...(instrument ? { instrument } : {}) } };
}

/** Sets a pitched track's sound engine and/or sampled instrument. */
export function setTrackSound(track: PitchedTrack, sound: Partial<TrackSound>): PitchedTrack {
  const current = track.sound ?? { engine: 'sampled' as const };
  return { ...track, sound: { ...current, ...sound } };
}

/** Re-numbers beat positions to 0..n-1 per bar, preserving order. */
export function renumberAllPositions(beats: TabBeat[]): TabBeat[] {
  const byBar = new Map<number, TabBeat[]>();
  for (const b of beats) {
    const list = byBar.get(b.barIndex) ?? [];
    list.push(b);
    byBar.set(b.barIndex, list);
  }
  const out: TabBeat[] = [];
  for (const [, list] of [...byBar.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.position - b.position).forEach((b, i) => out.push({ ...b, position: i }));
  }
  return out;
}

/** Validates arbitrary JSON and converts it into a safe Song, throwing on unusable input. */
export function normalizeSong(input: unknown): Song {
  if (!isRec(input)) throw new Error('File is not a RiffForge song (expected a JSON object).');
  const rawBars = Array.isArray(input.bars) ? input.bars : [];
  if (rawBars.length === 0) throw new Error('Song has no bars.');
  const bars = rawBars.slice(0, 2000).map((b, i) => normalizeBar(b, i));
  const rawTracks = Array.isArray(input.tracks) ? input.tracks : [];
  const tracks = rawTracks.map((t, i) => normalizeTrack(t, bars, i)).filter((t): t is Track => t !== null);
  if (tracks.length === 0) throw new Error('Song has no valid tracks.');
  return {
    id: str(input.id, uid('song')),
    title: str(input.title, 'Untitled'),
    artist: str(input.artist, ''),
    bpm: Math.round(num(input.bpm, 120, MIN_BPM, MAX_BPM)),
    bars,
    tracks,
  };
}

// ------------------------------------------------------------------------------------------------ bar clipboard

/** Bars copied from a song, with their content relative to the first copied bar. */
export interface BarClipboard {
  format: 'riffforge-bars';
  /** Meter and tempo changes of the copied bars. */
  bars: Omit<Bar, 'index'>[];
  /** 'all': every track of the song; 'track': one track only. */
  scope: 'all' | 'track';
  tracks: ClipTrack[];
}

interface ClipTrack {
  sourceId: string;
  name: string;
  kind: 'pitched' | 'drums';
  beats: TabBeat[];
  hits: DrumHit[];
}

/** Copies bars `start`..`end` (inclusive) of every track, or of `trackId` only. */
export function copyBars(song: Song, start: number, end: number, trackId?: string): BarClipboard {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(song.bars.length - 1, Math.max(start, end));
  const inRange = (barIndex: number) => barIndex >= from && barIndex <= to;
  const source = trackId ? song.tracks.filter((t) => t.id === trackId) : song.tracks;
  return {
    format: 'riffforge-bars',
    bars: song.bars.slice(from, to + 1).map(({ index: _i, ...rest }) => {
      void _i;
      return rest;
    }),
    scope: trackId ? 'track' : 'all',
    tracks: source.map((t) =>
      t.instrumentType === 'drums'
        ? {
            sourceId: t.id,
            name: t.name,
            kind: 'drums' as const,
            beats: [],
            hits: t.hits.filter((h) => inRange(h.barIndex)).map((h) => ({ ...h, barIndex: h.barIndex - from })),
          }
        : {
            sourceId: t.id,
            name: t.name,
            kind: 'pitched' as const,
            beats: t.beats
              .filter((b) => inRange(b.barIndex))
              .map((b) => ({ ...b, barIndex: b.barIndex - from, notes: b.notes.map((n) => ({ ...n })) })),
            hits: [],
          },
    ),
  };
}

/** Checks a value read back from storage. */
export function isBarClipboard(v: unknown): v is BarClipboard {
  if (!v || typeof v !== 'object') return false;
  const c = v as Partial<BarClipboard>;
  return c.format === 'riffforge-bars' && Array.isArray(c.bars) && c.bars.length > 0 && Array.isArray(c.tracks) && (c.scope === 'all' || c.scope === 'track');
}

/** Inserts `count` empty bars before `at` (meter copied from `meters`, cycling), shifting everything after. */
function insertEmptyBars(song: Song, at: number, meters: Omit<Bar, 'index'>[]): Song {
  const count = meters.length;
  const insertAt = Math.max(0, Math.min(at, song.bars.length));
  const fresh: Bar[] = meters.map((m, i) => ({ index: insertAt + i, numerator: m.numerator, denominator: m.denominator }));
  const bars = reindexBars([...song.bars.slice(0, insertAt), ...fresh, ...song.bars.slice(insertAt)]);
  const tracks = song.tracks.map((t): Track => {
    if (t.instrumentType === 'drums') return { ...t, hits: t.hits.map((h) => (h.barIndex >= insertAt ? { ...h, barIndex: h.barIndex + count } : h)) };
    return { ...t, beats: t.beats.map((b) => (b.barIndex >= insertAt ? { ...b, barIndex: b.barIndex + count } : b)) };
  });
  return { ...song, bars, tracks };
}

/**
 * Which track each clipboard track goes to. One-track clipboards go to `targetTrackId` when the kinds match.
 * Whole-song clipboards go to the track with the same id, then to the unused track of the same kind at the same
 * position, so bars copied from another project still land on matching tracks.
 */
function mapClipTracks(song: Song, clip: BarClipboard, targetTrackId?: string): Map<string, ClipTrack> {
  const out = new Map<string, ClipTrack>();
  const kindOf = (t: Track): ClipTrack['kind'] => (t.instrumentType === 'drums' ? 'drums' : 'pitched');
  if (clip.scope === 'track') {
    const target = song.tracks.find((t) => t.id === targetTrackId);
    const src = clip.tracks[0];
    if (target && src && kindOf(target) === src.kind) out.set(target.id, src);
    return out;
  }
  const used = new Set<string>();
  for (const src of clip.tracks) {
    const same = song.tracks.find((t) => t.id === src.sourceId && !used.has(t.id));
    if (same && kindOf(same) === src.kind) {
      out.set(same.id, src);
      used.add(same.id);
    }
  }
  clip.tracks.forEach((src, i) => {
    if ([...out.values()].includes(src)) return;
    const byIndex = song.tracks[i];
    const target =
      byIndex && !used.has(byIndex.id) && kindOf(byIndex) === src.kind ? byIndex : song.tracks.find((t) => !used.has(t.id) && kindOf(t) === src.kind);
    if (target) {
      out.set(target.id, src);
      used.add(target.id);
    }
  });
  return out;
}

export interface PasteResult {
  song: Song;
  /** Tracks that received content. */
  pastedTracks: number;
  bars: number;
}

/**
 * Pastes a clipboard at bar `at`.
 *  - 'replace' overwrites the target bars of the receiving tracks (adding bars at the end of the song if needed);
 *    a whole-song clipboard also brings its meters and tempo changes.
 *  - 'insert' first inserts as many new bars before `at` (every track shifts right), then fills them.
 * Notes on strings a target track doesn't have are dropped.
 */
export function pasteBars(song: Song, clip: BarClipboard, at: number, mode: 'replace' | 'insert', targetTrackId?: string): PasteResult {
  const n = clip.bars.length;
  let next = song;
  if (mode === 'insert') next = insertEmptyBars(next, at, clip.bars);
  else if (at + n > next.bars.length) {
    const missing = clip.bars.slice(next.bars.length - at);
    next = insertEmptyBars(next, next.bars.length, missing);
  }
  const from = at;
  const to = at + n - 1;
  const inRange = (barIndex: number) => barIndex >= from && barIndex <= to;
  if (clip.scope === 'all') {
    next = {
      ...next,
      bars: next.bars.map((b) => {
        if (!inRange(b.index)) return b;
        const src = clip.bars[b.index - from];
        const bar: Bar = { index: b.index, numerator: src.numerator, denominator: src.denominator };
        if (src.tempoOverride !== undefined) bar.tempoOverride = src.tempoOverride;
        if (src.section) bar.section = src.section;
        if (src.note) bar.note = src.note;
        return bar;
      }),
    };
  }
  const mapping = mapClipTracks(next, clip, targetTrackId);
  const tracks = next.tracks.map((t): Track => {
    const src = mapping.get(t.id);
    if (!src) return t;
    if (t.instrumentType === 'drums') {
      const hits = src.hits
        .map((h) => ({ ...h, id: uid('hit'), barIndex: h.barIndex + from }))
        .filter((h) => h.tickOffset < barTicks(next.bars[h.barIndex] ?? { numerator: 4, denominator: 4 }));
      return { ...t, hits: [...t.hits.filter((h) => !inRange(h.barIndex)), ...hits] };
    }
    const strings = t.tuning.length;
    const beats = src.beats.map((b) => ({
      ...b,
      id: uid('beat'),
      barIndex: b.barIndex + from,
      notes: b.notes.filter((x) => x.stringIndex <= strings).map((x) => ({ ...x })),
    }));
    return { ...t, beats: [...t.beats.filter((b) => !inRange(b.barIndex)), ...beats] };
  });
  return { song: { ...next, tracks }, pastedTracks: mapping.size, bars: n };
}

/** Empties bars `start`..`end` of every track, or of `trackId` only (the bars themselves stay). */
export function clearBars(song: Song, start: number, end: number, trackId?: string): Song {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const inRange = (barIndex: number) => barIndex >= from && barIndex <= to;
  return {
    ...song,
    tracks: song.tracks.map((t): Track => {
      if (trackId && t.id !== trackId) return t;
      return t.instrumentType === 'drums' ? { ...t, hits: t.hits.filter((h) => !inRange(h.barIndex)) } : { ...t, beats: t.beats.filter((b) => !inRange(b.barIndex)) };
    }),
  };
}

/** Deletes bars `start`..`end`; the song always keeps at least one bar. */
export function deleteBars(song: Song, start: number, end: number): Song {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(song.bars.length - 1, Math.max(start, end));
  let next = song;
  for (let i = to; i >= from; i--) next = deleteBar(next, i);
  return next;
}

// ------------------------------------------------------------------------------------------------ tempo changes

function withoutTempo(bar: Bar): Bar {
  const { tempoOverride: _t, ...rest } = bar;
  void _t;
  return rest;
}

/**
 * Sets the tempo from `barIndex` onwards (until the next change). Bar 1 sets the song tempo. A change that equals
 * the tempo already in effect is removed rather than stored.
 */
export function setTempoFromBar(song: Song, barIndex: number, bpm: number): Song {
  const value = clampBpm(bpm);
  if (barIndex <= 0) return { ...song, bpm: value, bars: song.bars.map((b, i) => (i === 0 && b.tempoOverride !== undefined ? withoutTempo(b) : b)) };
  if (!song.bars[barIndex]) return song;
  const before = getBarTempo(song, barIndex - 1);
  return { ...song, bars: song.bars.map((b, i) => (i !== barIndex ? b : value === before ? withoutTempo(b) : { ...b, tempoOverride: value })) };
}

/** Removes the tempo change at `barIndex` (the bar then follows the tempo before it). */
export function clearTempoChange(song: Song, barIndex: number): Song {
  return { ...song, bars: song.bars.map((b, i) => (i === barIndex && b.tempoOverride !== undefined ? withoutTempo(b) : b)) };
}

/** Tempo of each bar of a ramp from `fromBpm` (first bar) to `toBpm` (last bar), one step per bar. */
export function rampSteps(start: number, end: number, fromBpm: number, toBpm: number): number[] {
  const n = Math.max(0, end - start);
  return Array.from({ length: n + 1 }, (_, k) => clampBpm(n === 0 ? toBpm : fromBpm + ((toBpm - fromBpm) * k) / n));
}

/** Accelerando / ritardando: steps the tempo once per bar from `fromBpm` at `start` to `toBpm` at `end`, then holds it. */
export function rampTempo(song: Song, start: number, end: number, fromBpm: number, toBpm: number): Song {
  const a = Math.max(0, Math.min(start, end));
  const b = Math.min(song.bars.length - 1, Math.max(start, end));
  const steps = rampSteps(a, b, fromBpm, toBpm);
  let next = song;
  steps.forEach((bpm, k) => (next = setTempoFromBar(next, a + k, bpm)));
  return next;
}

// ------------------------------------------------------------------------------------------------ sections & notes

export interface SongSection {
  name: string;
  /** First and last bar (inclusive). */
  start: number;
  end: number;
}

/** Sections in song order: each runs from its marker to the bar before the next marker (or the end of the song). */
export function listSections(bars: readonly Bar[]): SongSection[] {
  const out: SongSection[] = [];
  bars.forEach((bar, i) => {
    if (!bar.section) return;
    if (out.length) out[out.length - 1].end = i - 1;
    out.push({ name: bar.section, start: i, end: bars.length - 1 });
  });
  return out;
}

/** The section containing `barIndex`, if any. */
export function sectionAt(bars: readonly Bar[], barIndex: number): SongSection | null {
  return listSections(bars).find((s) => barIndex >= s.start && barIndex <= s.end) ?? null;
}

/** Sets or removes (`null` or empty text) the section marker and/or the performance note of a bar. */
export function setBarLabels(song: Song, barIndex: number, labels: { section?: string | null; note?: string | null }): Song {
  if (!song.bars[barIndex]) return song;
  return {
    ...song,
    bars: song.bars.map((b, i) => {
      if (i !== barIndex) return b;
      const { section: oldSection, note: oldNote, ...rest } = b;
      const section = labels.section === undefined ? oldSection : cleanLabel(labels.section, SECTION_MAX);
      const note = labels.note === undefined ? oldNote : cleanLabel(labels.note, BAR_NOTE_MAX);
      return { ...rest, ...(section ? { section } : {}), ...(note ? { note } : {}) };
    }),
  };
}

/** Inserts a copy of bars `start`..`end` (every track, meters, tempo changes and markers) right after them. */
export function duplicateBars(song: Song, start: number, end: number): PasteResult {
  const to = Math.max(start, end);
  return pasteBars(song, copyBars(song, start, end), to + 1, 'insert');
}

// ------------------------------------------------------------------------------------------------ transpose

export interface PitchEditResult {
  song: Song;
  /** Notes written. */
  notes: number;
  /** Notes that had no playable position (fret 0–24 on a free string) and were left out. */
  dropped: number;
}

/**
 * Places a pitch on a track: the string whose fret is closest to `refFret`, preferring `prefString` on a tie.
 * Strings in `used` are taken. Returns null when no string can play it within frets 0–24.
 */
export function placePitch(tuning: readonly number[], pitch: number, used: ReadonlySet<number>, refFret: number, prefString: number): { stringIndex: number; fret: number } | null {
  let best: { stringIndex: number; fret: number; score: number } | null = null;
  tuning.forEach((open, i) => {
    const stringIndex = i + 1;
    const fret = pitch - open;
    if (fret < 0 || fret > 24 || used.has(stringIndex)) return;
    // Stay near the original hand position, then on the same string, and lean toward the low frets.
    const score = Math.abs(fret - refFret) + (stringIndex === prefString ? 0 : 0.5) + fret * 0.01;
    if (!best || score < best.score) best = { stringIndex, fret, score };
  });
  const found = best as { stringIndex: number; fret: number } | null;
  return found ? { stringIndex: found.stringIndex, fret: found.fret } : null;
}

/** Notes of one beat shifted by `semis`: same string when the fret allows, otherwise the nearest playable string. */
function transposeNotes(track: PitchedTrack, notes: TabNote[], semis: number): { notes: TabNote[]; dropped: number } {
  const out: TabNote[] = [];
  const used = new Set<number>();
  const later: TabNote[] = [];
  for (const n of notes) {
    const fret = n.fret + semis;
    if (n.dead) {
      out.push({ ...n });
      used.add(n.stringIndex);
    } else if (fret >= 0 && fret <= 24) {
      out.push({ ...n, fret });
      used.add(n.stringIndex);
    } else later.push(n);
  }
  let dropped = 0;
  for (const n of later) {
    const spot = placePitch(track.tuning, notePitch(track, n) + semis, used, Math.max(0, Math.min(24, n.fret + semis)), n.stringIndex);
    if (!spot) {
      dropped += 1;
      continue;
    }
    used.add(spot.stringIndex);
    const moved: TabNote = { ...n, ...spot };
    // A tie can't continue onto another string.
    if (moved.tied) delete moved.tied;
    out.push(moved);
  }
  return { notes: out.sort((a, b) => a.stringIndex - b.stringIndex), dropped };
}

/** Transposes bars `start`..`end` of the given pitched tracks by `semitones` (drum tracks are left alone). */
export function transposeBars(song: Song, trackIds: readonly string[], start: number, end: number, semitones: number): PitchEditResult {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const semis = Math.round(semitones);
  let notes = 0;
  let dropped = 0;
  if (semis === 0) return { song, notes, dropped };
  const tracks = song.tracks.map((t): Track => {
    if (!trackIds.includes(t.id) || !isPitchedTrack(t)) return t;
    return {
      ...t,
      beats: t.beats.map((b) => {
        if (b.barIndex < from || b.barIndex > to || b.isRest || b.notes.length === 0) return b;
        const r = transposeNotes(t, b.notes, semis);
        notes += r.notes.length;
        dropped += r.dropped;
        return { ...b, notes: r.notes };
      }),
    };
  });
  return { song: { ...song, tracks }, notes, dropped };
}

// ------------------------------------------------------------------------------------------------ harmonizer

export type ScaleName = 'major' | 'minor' | 'harmonicMinor' | 'dorian' | 'phrygian' | 'phrygianDominant';
export const SCALES: Record<ScaleName, { label: string; steps: readonly number[] }> = {
  minor: { label: 'Natural minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { label: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  phrygian: { label: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  phrygianDominant: { label: 'Phrygian dominant', steps: [0, 1, 4, 5, 7, 8, 10] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
};
export const SCALE_NAMES = Object.keys(SCALES) as ScaleName[];

/** Diatonic interval: a 3rd is two scale steps, a 5th four. */
export type HarmonyInterval = 3 | 5;

/**
 * The pitch a diatonic 3rd or 5th above (or below) `pitch` in the key. Notes outside the scale keep their chromatic
 * offset from the scale note below them.
 */
export function harmonizePitch(pitch: number, key: number, scale: ScaleName, interval: HarmonyInterval, direction: 'up' | 'down'): number {
  const steps = SCALES[scale].steps;
  const rel = pitch - key;
  let octave = Math.floor(rel / 12);
  const pc = rel - octave * 12;
  let degree = 0;
  for (let d = 0; d < steps.length; d++) if (steps[d] <= pc) degree = d;
  const chromatic = pc - steps[degree];
  let target = degree + (interval - 1) * (direction === 'up' ? 1 : -1);
  octave += Math.floor(target / 7);
  target = ((target % 7) + 7) % 7;
  return key + octave * 12 + steps[target] + chromatic;
}

export interface HarmonizeOptions {
  sourceId: string;
  /** Track receiving the harmony. The source track itself adds the harmony to its own beats as double-stops. */
  targetId: string;
  start: number;
  end: number;
  interval: HarmonyInterval;
  direction: 'up' | 'down';
  /** Pitch class of the key (0 = C … 11 = B). */
  key: number;
  scale: ScaleName;
}

/**
 * Writes a diatonic harmony of bars `start`..`end` of the source track. Another target track gets the same rhythm
 * (its own content in those bars is replaced); each note goes on the string nearest the source's hand position.
 */
export function harmonizeBars(song: Song, o: HarmonizeOptions): PitchEditResult {
  const source = song.tracks.find((t) => t.id === o.sourceId);
  const target = song.tracks.find((t) => t.id === o.targetId);
  if (!source || !target || !isPitchedTrack(source) || !isPitchedTrack(target)) return { song, notes: 0, dropped: 0 };
  const from = Math.min(o.start, o.end);
  const to = Math.max(o.start, o.end);
  const inRange = (b: TabBeat) => b.barIndex >= from && b.barIndex <= to;
  const same = source.id === target.id;
  let notes = 0;
  let dropped = 0;
  /** Where the harmony of each source string last went (for ties). */
  const lastSpot = new Map<number, { stringIndex: number; fret: number }>();
  const ordered = source.beats.filter(inRange).sort((a, b) => a.barIndex - b.barIndex || a.position - b.position);
  const harmonyOf = (beat: TabBeat, taken: Set<number>): TabNote[] => {
    const out: TabNote[] = [];
    for (const n of beat.notes) {
      if (n.dead) {
        if (same || n.stringIndex > target.tuning.length || taken.has(n.stringIndex)) continue;
        taken.add(n.stringIndex);
        out.push({ ...n });
        continue;
      }
      const prev = lastSpot.get(n.stringIndex);
      if (n.tied && prev && !taken.has(prev.stringIndex)) {
        taken.add(prev.stringIndex);
        out.push({ ...n, ...prev, tied: true });
        continue;
      }
      const pitch = harmonizePitch(notePitch(source, n), o.key, o.scale, o.interval, o.direction);
      const spot = placePitch(target.tuning, pitch, taken, n.fret, n.stringIndex);
      if (!spot) {
        dropped += 1;
        lastSpot.delete(n.stringIndex);
        continue;
      }
      taken.add(spot.stringIndex);
      lastSpot.set(n.stringIndex, spot);
      const h: TabNote = { ...n, ...spot, harmonic: false };
      if (h.tied) delete h.tied;
      out.push(h);
    }
    notes += out.length;
    return out;
  };
  const tracks = song.tracks.map((t): Track => {
    if (t.id !== target.id || !isPitchedTrack(t)) return t;
    if (same) {
      const harmonized = new Map<string, TabNote[]>();
      for (const b of ordered) if (!b.isRest) harmonized.set(b.id, harmonyOf(b, new Set(b.notes.map((n) => n.stringIndex))));
      return {
        ...t,
        beats: t.beats.map((b) => (harmonized.has(b.id) ? { ...b, notes: [...b.notes, ...harmonized.get(b.id)!].sort((x, y) => x.stringIndex - y.stringIndex) } : b)),
      };
    }
    const fresh = ordered.map((b): TabBeat => {
      const beat: TabBeat = { ...b, id: uid('beat'), notes: b.isRest ? [] : harmonyOf(b, new Set()).sort((x, y) => x.stringIndex - y.stringIndex) };
      if (!b.isRest && beat.notes.length === 0 && b.notes.length > 0) beat.isRest = true;
      return beat;
    });
    return { ...t, beats: [...t.beats.filter((b) => !inRange(b)), ...fresh] };
  });
  return { song: { ...song, tracks }, notes, dropped };
}

// ------------------------------------------------------------------------------------------------ drum grooves

export type GrooveId = 'halfTime' | 'doubleKick' | 'skank' | 'blast';

interface GrooveSpec {
  id: GrooveId;
  label: string;
  description: string;
  /** Sixteenth-note pattern per piece, repeated across the bar: X accent, x hit, o soft, . rest. */
  lanes: Partial<Record<DrumMidiNote, string>>;
}

export const GROOVES: readonly GrooveSpec[] = [
  {
    id: 'halfTime',
    label: 'Half-Time Breakdown',
    description: 'China on the beat, snare on 3, kick on the chug',
    lanes: { 52: 'X...x...X...x...', 38: '........X.......', 36: 'X.....x...x.....' },
  },
  {
    id: 'doubleKick',
    label: '16th Double-Kick',
    description: 'Kick on every sixteenth, backbeat snare, ride eighths',
    lanes: { 49: 'X...............', 51: '..x.x.x.x.x.x.x.', 38: '....X.......X...', 36: 'xxxxxxxxxxxxxxxx' },
  },
  {
    id: 'skank',
    label: 'Thrash Skank',
    description: 'Kick on the beat, snare on the "and", ride bell on top',
    lanes: { 49: 'X...............', 53: '....x...x...x...', 38: '..X...X...X...X.', 36: 'x...x...x...x...' },
  },
  {
    id: 'blast',
    label: 'Blast Beat',
    description: 'Traditional blast: kick and ride together, snare in between',
    lanes: { 49: 'X...............', 51: '..x.x.x.x.x.x.x.', 38: '.x.x.x.x.x.x.x.x', 36: 'x.x.x.x.x.x.x.x.' },
  },
];

const GROOVE_VELOCITY: Record<string, number> = { X: 120, x: 100, o: 70 };
const SIXTEENTH = PPQ / 4;

/** The hits of one bar of a groove (the pattern repeats every 16 sixteenths and stops at the bar line). */
export function grooveHits(id: GrooveId, bar: Bar): DrumHit[] {
  const spec = GROOVES.find((g) => g.id === id);
  if (!spec) return [];
  const steps = Math.floor(barTicks(bar) / SIXTEENTH);
  const hits: DrumHit[] = [];
  for (const [note, lane] of Object.entries(spec.lanes) as [string, string][]) {
    for (let s = 0; s < steps; s++) {
      const v = GROOVE_VELOCITY[lane[s % lane.length]];
      if (v) hits.push({ id: uid('hit'), barIndex: bar.index, tickOffset: s * SIXTEENTH, midiNote: Number(note) as DrumMidiNote, velocity: v });
    }
  }
  return hits.sort((a, b) => a.tickOffset - b.tickOffset);
}

/** Replaces bars `start`..`end` of a drum track with a groove. */
export function stampGroove(track: DrumTrack, bars: readonly Bar[], start: number, end: number, id: GrooveId): DrumTrack {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(bars.length - 1, Math.max(start, end));
  const fresh: DrumHit[] = [];
  for (let i = from; i <= to; i++) fresh.push(...grooveHits(id, bars[i]));
  return { ...track, hits: [...track.hits.filter((h) => h.barIndex < from || h.barIndex > to), ...fresh] };
}

/** Toggles the choke of a crash, ride or China hit (other pieces are left alone). */
export function toggleChoke(hit: DrumHit): DrumHit {
  if (!isChokeable(hit.midiNote)) return hit;
  if (hit.choke) {
    const { choke: _c, ...rest } = hit;
    void _c;
    return rest;
  }
  return { ...hit, choke: true };
}

// ------------------------------------------------------------------------------------------------ keyboard recording

/** A bar of a pitched track as note spans (ticks from the bar start); tied notes are merged into the note they continue. */
export function barNoteSpans(track: PitchedTrack, bar: Bar): BarNote[] {
  const spans: BarNote[] = [];
  for (const laid of layoutBar(track, bar).beats) {
    if (!laid.fits || laid.beat.isRest) continue;
    for (const n of laid.beat.notes) {
      const end = laid.startTick + laid.ticks;
      const open = n.tied ? spans.find((s) => s.stringIndex === n.stringIndex && s.fret === n.fret && s.end === laid.startTick) : undefined;
      if (open) {
        open.end = end;
        continue;
      }
      const { stringIndex, fret, ...flags } = n;
      spans.push({ start: laid.startTick, end, stringIndex, fret, flags, ...(n.tied ? { tiedIn: true } : {}) });
    }
  }
  return spans;
}

/**
 * Writes one recorded note (Synth Keyboard capture) into a bar: `tick` and `length` are already on the grid. The
 * note goes on a free string near the bar's other notes; the bar is rewritten around it with ties where needed.
 * Returns null when no string can play the pitch at that moment.
 */
export function recordNote(track: PitchedTrack, bar: Bar, tick: number, pitch: number, length: number): PitchedTrack | null {
  const total = barTicks(bar);
  const start = Math.max(0, Math.min(total - 1, Math.round(tick)));
  const end = Math.min(total, start + Math.max(1, Math.round(length)));
  const spans = barNoteSpans(track, bar);
  const pitchOf = (s: BarNote) => track.tuning[s.stringIndex - 1] + s.fret;
  const same = spans.find((s) => s.start === start && pitchOf(s) === pitch);
  if (same) same.end = Math.max(same.end, end);
  else {
    const used = new Set(spans.filter((s) => s.start < end && s.end > start).map((s) => s.stringIndex));
    const fretted = spans.filter((s) => s.fret > 0);
    const hand = fretted.length ? fretted.reduce((a, s) => a + s.fret, 0) / fretted.length : 3;
    const spot = placePitch(track.tuning, pitch, used, hand, -1);
    if (!spot) return null;
    spans.push({ start, end, ...spot });
  }
  const beats = buildBarBeats(spans, bar.index, total);
  return { ...track, beats: [...track.beats.filter((b) => b.barIndex !== bar.index), ...beats] };
}

/** A new synth track for keyboard recording: wide 8-string range (F#1–E6) so the whole keyboard fits. */
export function keyboardTrack(color: string): PitchedTrack {
  const t = createTrack({ instrumentType: 'synth', name: 'Keys', color, tuningPreset: '8-Str Standard F#', fxPreset: 'Clean' }) as PitchedTrack;
  return { ...t, sound: { engine: 'sampled', instrument: 'acoustic_grand_piano' } };
}
