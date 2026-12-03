import {
  CUSTOM_PRESET,
  CUSTOM_TUNING_RANGE,
  createFxChain,
  findTuningPreset,
  isFxPresetName,
  tuningName,
  type FxPresetName,
} from '../constants/presets';
import {
  bendTypeOf,
  DRUM_NOTES,
  DURATIONS,
  MAX_BPM,
  isBuiltInKit,
  migrateKitId,
  toBuiltInKit,
  MIN_BPM,
  DENOMINATORS,
  MAX_NUMERATOR,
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
} from '../types/song';
import { barTicks, clamp, uid } from './timing';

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
  const bars = reindexBars(song.bars.filter((b) => b.index !== barIndex));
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
  return bar;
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
    color: /^#[0-9a-fA-F]{6}$/.test(str(v.color, '')) ? str(v.color, '#f97316') : '#f97316',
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
    beats: renumberAllPositions(beats),
  };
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
