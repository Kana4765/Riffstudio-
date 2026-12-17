/**
 * Scales, keys and note spelling shared by the Key Finder and the Synth Keyboard.
 * Pitch classes: 0 = C … 11 = B. MIDI: C4 = 60.
 */

export type ScaleId = 'major' | 'minor' | 'harmonicMinor' | 'dorian' | 'phrygian' | 'mixolydian' | 'majorPentatonic' | 'minorPentatonic';

export interface ScaleDef {
  label: string;
  /** Semitones above the root. */
  steps: readonly number[];
  /** Which mode of the major scale this is (0 = Ionian, 1 = Dorian …); used to spell notes and find the parent key. */
  mode: number;
  /** Degrees of the 7-note parent scale that a pentatonic keeps (spelling only). */
  degrees?: readonly number[];
}

export const SCALES: Record<ScaleId, ScaleDef> = {
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11], mode: 0 },
  minor: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10], mode: 5 },
  harmonicMinor: { label: 'Harmonic Minor', steps: [0, 2, 3, 5, 7, 8, 11], mode: 5 },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10], mode: 1 },
  phrygian: { label: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10], mode: 2 },
  mixolydian: { label: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10], mode: 4 },
  majorPentatonic: { label: 'Major Pentatonic', steps: [0, 2, 4, 7, 9], mode: 0, degrees: [0, 1, 2, 4, 5] },
  minorPentatonic: { label: 'Minor Pentatonic', steps: [0, 3, 5, 7, 10], mode: 5, degrees: [0, 2, 3, 4, 6] },
};

export const SCALE_IDS = Object.keys(SCALES) as ScaleId[];

/** Pitch classes of the scale on `root`. */
export function scalePitchClasses(root: number, scale: ScaleId): number[] {
  return SCALES[scale].steps.map((s) => (((root + s) % 12) + 12) % 12);
}

export function inScale(midi: number, root: number, scale: ScaleId): boolean {
  return scalePitchClasses(root, scale).includes(((midi % 12) + 12) % 12);
}

/** Interval of each mode's tonic above its parent major tonic (Ionian 0, Dorian 2, Phrygian 4, … Aeolian 9). */
const MODE_OFFSET = [0, 2, 4, 5, 7, 9, 11];

/** Pitch class of the major key that shares this scale's key signature (D Dorian → C, E minor → G). */
export function parentMajor(root: number, scale: ScaleId): number {
  return (((root - MODE_OFFSET[SCALES[scale].mode]) % 12) + 12) % 12;
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
/** Major keys written with flats (F, Bb, Eb, Ab, Db); the rest use sharps (F# rather than Gb, as in F# tunings). */
const FLAT_MAJORS = new Set([5, 10, 3, 8, 1]);
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Name of a pitch class on its own (C# or Db), sharps unless `flats`. */
export function pitchClassName(pc: number, flats = false): string {
  const i = ((pc % 12) + 12) % 12;
  return flats ? FLAT_NAMES[i] : SHARP_NAMES[i];
}

/** Whether a key is written with flats (by its parent major's key signature). */
export function usesFlats(root: number, scale: ScaleId): boolean {
  return FLAT_MAJORS.has(parentMajor(root, scale));
}

/** Name of the root in this key (Bb minor, not A# minor). */
export function rootName(root: number, scale: ScaleId): string {
  return pitchClassName(root, usesFlats(root, scale));
}

/**
 * The scale's notes spelled with one letter per degree, as in a key signature: D minor → D E F G A Bb C,
 * D harmonic minor → D E F G A Bb C#, A minor pentatonic → A C D E G.
 */
export function spellScale(root: number, scale: ScaleId): string[] {
  const def = SCALES[scale];
  const name = rootName(root, scale);
  const rootLetter = LETTERS.indexOf(name[0] as (typeof LETTERS)[number]);
  const seven = def.degrees ? sevenNoteParent(scale) : scale;
  const steps = SCALES[seven].steps;
  const spelled = steps.map((step, degree) => {
    const letterIdx = (rootLetter + degree) % 7;
    const target = (((root + step) % 12) + 12) % 12;
    let diff = (((target - LETTER_PC[letterIdx]) % 12) + 12) % 12;
    if (diff > 6) diff -= 12;
    const accidental = diff === 0 ? '' : diff > 0 ? '#'.repeat(diff) : 'b'.repeat(-diff);
    return LETTERS[letterIdx] + accidental;
  });
  return def.degrees ? def.degrees.map((d) => spelled[d]) : spelled;
}

function sevenNoteParent(scale: ScaleId): ScaleId {
  return scale === 'majorPentatonic' ? 'major' : 'minor';
}

/** "D minor", "E Phrygian", "G major". */
export function keyName(root: number, scale: ScaleId): string {
  const label = scale === 'major' || scale === 'minor' ? SCALES[scale].label.toLowerCase() : SCALES[scale].label;
  return `${rootName(root, scale)} ${label}`;
}

/** The relative major / minor (D minor → F major, G major → E minor; modes → their parent major). */
export function relativeKey(root: number, scale: ScaleId): { root: number; scale: ScaleId } {
  if (scale === 'major' || scale === 'majorPentatonic') return { root: (root + 9) % 12, scale: 'minor' };
  if (scale === 'minor' || scale === 'minorPentatonic' || scale === 'harmonicMinor') return { root: (root + 3) % 12, scale: 'major' };
  return { root: parentMajor(root, scale), scale: 'major' };
}

/** "C3" for MIDI 48 (C4 = 60). */
export function midiName(midi: number, flats = false): string {
  return `${pitchClassName(midi, flats)}${Math.floor(midi / 12) - 1}`;
}
