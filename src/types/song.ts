/** Master clock resolution shared by the scheduler, drum grid, alphaTex padding and MIDI export. */
export const PPQ = 480;

/** Supported tempo range (BPM) for the song tempo and per-bar tempo overrides. */
export const MIN_BPM = 30;
export const MAX_BPM = 300;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
}

/** Beats per bar (1–32). The editor offers common meters; imported Guitar Pro files may use any of these. */
export type TimeSigNumerator = number;
/** Note value of one beat. */
export type TimeSigDenominator = 1 | 2 | 4 | 8 | 16 | 32;
export const DENOMINATORS: readonly TimeSigDenominator[] = [1, 2, 4, 8, 16, 32];
export const MAX_NUMERATOR = 32;
export type Duration = 1 | 2 | 4 | 8 | 16 | 32;

export const DURATIONS: readonly Duration[] = [1, 2, 4, 8, 16, 32];

export type InstrumentType = 'electric-guitar' | 'acoustic-guitar' | 'bass' | 'synth' | 'drums';
export type PitchedInstrumentType = Exclude<InstrumentType, 'drums'>;

export const DRUM_NOTES = [36, 38, 42, 46, 48, 45, 41, 49, 51, 53, 52] as const;
export type DrumMidiNote = (typeof DRUM_NOTES)[number];

/** Cymbals that can be choked (grabbed right after the hit): crash, ride and China. */
export const CHOKEABLE_NOTES: readonly DrumMidiNote[] = [49, 51, 52];
export function isChokeable(note: number): boolean {
  return (CHOKEABLE_NOTES as readonly number[]).includes(note);
}

/** Section markers offered in the editor (any short custom name works too). */
export const SECTION_NAMES = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Breakdown', 'Solo', 'Outro'] as const;
/** Longest section name and bar note kept. */
export const SECTION_MAX = 24;
export const BAR_NOTE_MAX = 60;

export interface Bar {
  index: number;
  numerator: TimeSigNumerator;
  denominator: TimeSigDenominator;
  /** Tempo (BPM) taking effect from this bar onwards until the next override. */
  tempoOverride?: number;
  /** Section marker starting at this bar (Intro, Verse, Chorus…); the section runs until the next marker. */
  section?: string;
  /** Short performance note shown on the ruler ("palm mute loosely", "ride bell on 2 and 4"). */
  note?: string;
}

/** Bend sizes: ½ step, full step, 1½ steps, or a pre-bend (struck already bent a full step, held). */
export type BendType = 'half' | 'full' | 'oneHalf' | 'pre';
export const BEND_TYPES: readonly BendType[] = ['half', 'full', 'oneHalf', 'pre'];
/** Semitones each bend reaches. */
export const BEND_SEMITONES: Record<BendType, number> = { half: 1, full: 2, oneHalf: 3, pre: 2 };
export const BEND_LABELS: Record<BendType, string> = { half: '½', full: 'Full', oneHalf: '1½', pre: 'Pre' };

/**
 * A note's bend size. Projects (and bar clipboards) saved before bend sizes existed stored `bend: true`, which was
 * always a full step, so `true` reads as 'full'.
 */
export function bendTypeOf(v: unknown): BendType | false {
  if (v === true) return 'full';
  return typeof v === 'string' && (BEND_TYPES as readonly string[]).includes(v) ? (v as BendType) : false;
}

/** Next size when cycling with B: off → ½ → Full → 1½ → Pre → off. */
export function nextBend(v: unknown): BendType | false {
  const order: (BendType | false)[] = [false, 'half', 'full', 'oneHalf', 'pre'];
  return order[(order.indexOf(bendTypeOf(v)) + 1) % order.length];
}

export interface TabNote {
  /** 1-based; 1 = highest string. */
  stringIndex: number;
  /** 0–24 */
  fret: number;
  palmMute: boolean;
  /** Hammer-on / pull-off from this note into the next note on the same string. */
  hammerOn: boolean;
  /** Bend size, or false. (Projects saved before bend sizes stored `true`; they load as 'full'.) */
  bend: BendType | false;
  /** Legato slide from this note into the next note on the same string. */
  slide: boolean;
  /** Natural harmonic. */
  harmonic: boolean;
  /** Tied from the previous note on the same string: sustains instead of re-picking. */
  tied?: boolean;
  /** Dead (muted, "x") note: percussive, no pitch. */
  dead?: boolean;
  /** Pinch harmonic (P.H.). */
  pinchHarmonic?: boolean;
  /** Vibrato (~). */
  vibrato?: boolean;
  /** Let ring (L.R.): keeps sounding past its written value. */
  letRing?: boolean;
  /** Tapped (T): sounded by the picking hand on the fretboard. Guitar Pro stores it per beat. */
  tap?: boolean;
  /** Tremolo picking in sixteenths across the note's value. Guitar Pro stores it per beat. */
  tremolo?: boolean;
}

export interface TabBeat {
  id: string;
  barIndex: number;
  /** 0-based order of the beat inside its bar. */
  position: number;
  duration: Duration;
  dotted: boolean;
  tuplet?: 3;
  isRest: boolean;
  notes: TabNote[];
}

export interface DrumHit {
  id: string;
  barIndex: number;
  /** 480-PPQ tick offset from the start of the bar. */
  tickOffset: number;
  midiNote: DrumMidiNote;
  /** 1–127 */
  velocity: number;
  /** Choked cymbal (crash, ride or China grabbed right after the hit). */
  choke?: boolean;
}

export interface OverdriveSettings {
  enabled: boolean;
  drive: number;
  tone: number;
  level: number;
}

export interface DistortionSettings {
  enabled: boolean;
  gain: number;
  tone: number;
  level: number;
}

export interface FxChainSettings {
  preset: string;
  overdrive: OverdriveSettings;
  distortion: DistortionSettings;
}

interface TrackBase {
  id: string;
  name: string;
  color: string;
  /** 0–1 */
  volume: number;
  /** -1 (left) to +1 (right) */
  pan: number;
  muted: boolean;
  solo: boolean;
}

/**
 * How a pitched track sounds: a sampled General MIDI instrument (the default) or the classic synth (Karplus-Strong
 * strings / synth keys, tight for palm-muted chugs). `instrument` is a GM instrument id (src/audio/gmInstruments.ts).
 */
export interface TrackSound {
  engine: 'sampled' | 'classic';
  instrument?: string;
}

export interface PitchedTrack extends TrackBase {
  instrumentType: PitchedInstrumentType;
  /** Missing on older projects: the sampled default instrument of the track type. */
  sound?: TrackSound;
  /** MIDI pitches ordered from highest string to lowest string. */
  tuning: number[];
  tuningPreset: string;
  fxChain: FxChainSettings;
  beats: TabBeat[];
}

/** Built-in kits shipped with the app (four recorded, one drum machine). */
export type BuiltInDrumKitId = 'rock' | 'metal' | 'jazz' | 'pop' | 'electro';
export const BUILT_IN_DRUM_KIT_IDS: readonly BuiltInDrumKitId[] = ['rock', 'metal', 'jazz', 'pop', 'electro'];
/** A built-in kit id, or the id of a user-created custom kit stored in IndexedDB. */
export type DrumKitId = string;

export function isBuiltInKit(id: string): id is BuiltInDrumKitId {
  return (BUILT_IN_DRUM_KIT_IDS as readonly string[]).includes(id);
}

/**
 * Reads a stored kit id. Kits from older versions are renamed: 'studio' and 'acoustic' (the clean studio
 * kit) became 'pop'. Anything else that isn't a built-in kit is a custom kit id.
 */
export function migrateKitId(id: unknown): DrumKitId | null {
  if (typeof id !== 'string' || !id.trim()) return null;
  if (id === 'studio' || id === 'acoustic') return 'pop';
  return id.slice(0, 80);
}

/** A built-in kit for a custom kit to fall back to; unknown values become 'rock'. */
export function toBuiltInKit(id: unknown): BuiltInDrumKitId {
  const m = migrateKitId(id);
  return m && isBuiltInKit(m) ? m : 'rock';
}

export interface DrumTrack extends TrackBase {
  instrumentType: 'drums';
  /** Kit used for playback: a built-in kit ('rock' by default) or a custom kit id. */
  kit?: DrumKitId;
  /** Name of the selected custom kit (shown if the kit is missing on another device). */
  kitName?: string;
  /** Built-in kit a custom kit falls back to (also used for the MIDI drum-kit program). */
  kitBase?: BuiltInDrumKitId;
  hits: DrumHit[];
}

export type Track = PitchedTrack | DrumTrack;

export interface Song {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  bars: Bar[];
  tracks: Track[];
}

export function isDrumTrack(track: Track): track is DrumTrack {
  return track.instrumentType === 'drums';
}

export function isPitchedTrack(track: Track): track is PitchedTrack {
  return track.instrumentType !== 'drums';
}
