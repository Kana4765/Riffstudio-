import type { PitchedInstrumentType, PitchedTrack, TrackSound } from '../types/song';

/**
 * The bundled General MIDI instruments: FluidR3_GM samples (MIT-licensed SoundFont by Frank Wen, converted to MIDI.js
 * MP3 by gleitz / paulrosen), downloaded at install time by scripts/fetch-instruments.mjs and kept to a sample
 * every third semitone in each instrument's useful range (the sampler pitch-shifts the notes in between).
 *
 * `file` is the exact FluidR3_GM file name (verified against paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/).
 * scripts/fetch-instruments.mjs reads this list, so keep it the single source of truth.
 */
export interface GmInstrument {
  id: GmInstrumentId;
  label: string;
  /** General MIDI program (0-based), written to MIDI and Guitar Pro exports. */
  program: number;
  file: string;
  /** Lowest and highest MIDI note kept. */
  range: readonly [number, number];
  /** Output level (the FluidR3 samples differ a lot in loudness). */
  level: number;
  /** Track types it's offered for in the instrument picker. */
  for: readonly PitchedInstrumentType[];
}

export type GmInstrumentId =
  | 'acoustic_grand_piano'
  | 'electric_piano_1'
  | 'acoustic_guitar_steel'
  | 'electric_guitar_clean'
  | 'electric_guitar_muted'
  | 'overdriven_guitar'
  | 'distortion_guitar'
  | 'electric_bass_finger'
  | 'electric_bass_pick'
  | 'string_ensemble_1'
  | 'choir_aahs'
  | 'lead_2_sawtooth'
  | 'pad_2_warm';

const GUITARS: readonly PitchedInstrumentType[] = ['electric-guitar', 'acoustic-guitar', 'synth'];
const ALL: readonly PitchedInstrumentType[] = ['electric-guitar', 'acoustic-guitar', 'bass', 'synth'];

export const GM_INSTRUMENTS: readonly GmInstrument[] = [
  { id: 'electric_guitar_clean', label: 'Clean Electric Guitar', program: 27, file: 'electric_guitar_clean', range: [28, 88], level: 1.0, for: GUITARS },
  { id: 'electric_guitar_muted', label: 'Muted Electric Guitar', program: 28, file: 'electric_guitar_muted', range: [28, 88], level: 1.0, for: GUITARS },
  { id: 'overdriven_guitar', label: 'Overdriven Guitar', program: 29, file: 'overdriven_guitar', range: [28, 88], level: 0.7, for: GUITARS },
  { id: 'distortion_guitar', label: 'Distortion Guitar', program: 30, file: 'distortion_guitar', range: [28, 88], level: 0.65, for: GUITARS },
  { id: 'acoustic_guitar_steel', label: 'Steel Acoustic Guitar', program: 25, file: 'acoustic_guitar_steel', range: [28, 88], level: 1.0, for: GUITARS },
  { id: 'electric_bass_finger', label: 'Finger Bass', program: 33, file: 'electric_bass_finger', range: [23, 67], level: 1.0, for: ALL },
  { id: 'electric_bass_pick', label: 'Picked Bass', program: 34, file: 'electric_bass_pick', range: [23, 67], level: 1.0, for: ALL },
  { id: 'acoustic_grand_piano', label: 'Grand Piano', program: 0, file: 'acoustic_grand_piano', range: [24, 102], level: 0.9, for: ALL },
  { id: 'electric_piano_1', label: 'Electric Piano', program: 4, file: 'electric_piano_1', range: [24, 102], level: 0.9, for: ALL },
  { id: 'string_ensemble_1', label: 'Strings', program: 48, file: 'string_ensemble_1', range: [28, 100], level: 0.75, for: ALL },
  { id: 'choir_aahs', label: 'Choir Aahs', program: 52, file: 'choir_aahs', range: [36, 88], level: 0.8, for: ALL },
  { id: 'lead_2_sawtooth', label: 'Saw Lead', program: 81, file: 'lead_2_sawtooth', range: [28, 100], level: 0.55, for: ALL },
  { id: 'pad_2_warm', label: 'Warm Pad', program: 89, file: 'pad_2_warm', range: [28, 100], level: 0.75, for: ALL },
];

/** One sample every this many semitones (the sampler shifts at most one semitone either way). */
export const SAMPLE_STEP = 3;

export function gmInstrument(id: string | undefined): GmInstrument | undefined {
  return GM_INSTRUMENTS.find((i) => i.id === id);
}

export function isGmInstrumentId(v: unknown): v is GmInstrumentId {
  return typeof v === 'string' && GM_INSTRUMENTS.some((i) => i.id === v);
}

/** Notes kept for an instrument: every SAMPLE_STEP semitones from the bottom of its range, plus the top note. */
export function keptNotes(inst: Pick<GmInstrument, 'range'>): number[] {
  const [lo, hi] = inst.range;
  const out: number[] = [];
  for (let m = lo; m <= hi; m += SAMPLE_STEP) out.push(m);
  if (out[out.length - 1] !== hi) out.push(hi);
  return out;
}

/** The default sampled instrument of a track type. */
export function defaultInstrument(type: PitchedInstrumentType): GmInstrumentId {
  switch (type) {
    case 'acoustic-guitar':
      return 'acoustic_guitar_steel';
    case 'bass':
      return 'electric_bass_finger';
    case 'synth':
      return 'acoustic_grand_piano';
    case 'electric-guitar':
      return 'electric_guitar_clean';
  }
}

/** A track's sound: the GM sampled instrument (default) or the classic synth (Karplus-Strong strings, synth keys). */
export function trackSound(track: Pick<PitchedTrack, 'instrumentType' | 'sound'>): { engine: TrackSound['engine']; instrument: GmInstrumentId } {
  const stored = track.sound?.instrument;
  const instrument = isGmInstrumentId(stored) ? stored : defaultInstrument(track.instrumentType);
  return { engine: track.sound?.engine === 'classic' ? 'classic' : 'sampled', instrument };
}

/** Instruments offered for a track type (its own first). */
export function instrumentsFor(type: PitchedInstrumentType): GmInstrument[] {
  return GM_INSTRUMENTS.filter((i) => i.for.includes(type));
}

/** The sampled instrument a note uses: palm-muted notes on a clean electric use the muted-guitar samples. */
export function noteInstrument(id: GmInstrumentId, palmMute: boolean): GmInstrumentId {
  return palmMute && id === 'electric_guitar_clean' ? 'electric_guitar_muted' : id;
}

/** Nearest sampled note to `midi` (ties go to the lower sample, which is then shifted up). */
export function nearestSample(available: readonly number[], midi: number): number | null {
  let best: number | null = null;
  for (const n of available) if (best === null || Math.abs(n - midi) < Math.abs(best - midi) || (Math.abs(n - midi) === Math.abs(best - midi) && n < best)) best = n;
  return best;
}

/** Playback rate that shifts a sample at `sampleMidi` to `midi`. */
export function playbackRateFor(sampleMidi: number, midi: number): number {
  return Math.pow(2, (midi - sampleMidi) / 12);
}

/** The GM program of an instrument. */
export function gmProgramOf(id: GmInstrumentId): number {
  return gmInstrument(id)?.program ?? 0;
}

/** The GM instrument closest to a GM program (MIDI / Guitar Pro import), within a track type. */
export function instrumentForProgram(program: number, type: PitchedInstrumentType): GmInstrumentId {
  const exact = GM_INSTRUMENTS.find((i) => i.program === program && i.for.includes(type));
  if (exact) return exact.id;
  if (program >= 24 && program <= 31 && type !== 'bass') return program <= 25 ? 'acoustic_guitar_steel' : program >= 30 ? 'distortion_guitar' : 'electric_guitar_clean';
  if (program >= 32 && program <= 39) return 'electric_bass_finger';
  if (program >= 40 && program <= 51) return 'string_ensemble_1';
  if (program >= 52 && program <= 55) return 'choir_aahs';
  if (program >= 80 && program <= 87) return 'lead_2_sawtooth';
  if (program >= 88 && program <= 95) return 'pad_2_warm';
  if (program >= 4 && program <= 7) return 'electric_piano_1';
  return defaultInstrument(type);
}

/**
 * The sound of an imported track with a GM program (MIDI / Guitar Pro). Electric guitars keep the clean sampled
 * guitar, because the program's drive (overdriven 29, distortion 30) becomes the track's pedal preset instead.
 */
export function importedSound(program: number, type: PitchedInstrumentType): TrackSound | undefined {
  if (type === 'electric-guitar' && program >= 26 && program <= 31) return undefined;
  const instrument = instrumentForProgram(program, type);
  return instrument === defaultInstrument(type) ? undefined : { engine: 'sampled', instrument };
}

/** Pedal preset for an imported electric guitar from its GM program. */
export function importedFxPreset(program: number | undefined): 'Clean' | 'Warm Overdrive' | 'Crunch Rock' | 'High-Gain Distortion' | undefined {
  if (program === 30) return 'High-Gain Distortion';
  if (program === 29) return 'Warm Overdrive';
  if (program === 26 || program === 27) return 'Clean';
  if (program === 28) return 'Crunch Rock';
  return undefined;
}
