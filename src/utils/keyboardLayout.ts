import { scalePitchClasses, type ScaleId } from './musicTheory';

/**
 * Pure logic of the Synth Keyboard: which keys are shown, their role in the chosen key, Lock to Key, the PC keyboard
 * map and octave limits. C4 = 60.
 */

export type KeyRole = 'root' | 'in' | 'out';

/** Lowest octave of the low C, and the highest note shown (C8). */
export const MIN_LOW_OCTAVE = 2;
export const TOP_MIDI = 108;
/** Octaves shown: two on phones (C3–C5), three on wider screens (C3–C6). */
export const PHONE_OCTAVES = 2;
export const DESKTOP_OCTAVES = 3;
export const DEFAULT_LOW_OCTAVE = 3;

export function lowCMidi(octave: number): number {
  return (octave + 1) * 12;
}

/** Highest octave the low C can be on so the top C stays within C8. */
export function maxLowOctave(octaves: number): number {
  return Math.floor(TOP_MIDI / 12) - 1 - octaves;
}

export function clampLowOctave(octave: number, octaves: number): number {
  return Math.max(MIN_LOW_OCTAVE, Math.min(maxLowOctave(octaves), Math.round(octave)));
}

/** MIDI notes shown from the low C up to the C `octaves` above it (inclusive). */
export function keyRange(lowOctave: number, octaves: number): number[] {
  const lo = lowCMidi(lowOctave);
  return Array.from({ length: octaves * 12 + 1 }, (_, i) => lo + i);
}

const BLACK = new Set([1, 3, 6, 8, 10]);
export function isBlackKey(midi: number): boolean {
  return BLACK.has(((midi % 12) + 12) % 12);
}

export function keyRole(midi: number, root: number, scale: ScaleId): KeyRole {
  const pc = ((midi % 12) + 12) % 12;
  if (pc === ((root % 12) + 12) % 12) return 'root';
  return scalePitchClasses(root, scale).includes(pc) ? 'in' : 'out';
}

/** Lock to Key: out-of-key notes don't play. Returns the note to play, or null. */
export function playableNote(midi: number, root: number, scale: ScaleId, lock: boolean): number | null {
  return lock && keyRole(midi, root, scale) === 'out' ? null : midi;
}

/**
 * PC keyboard (by physical key, so it works on AZERTY too): the Z–M row plays the white keys of the low octave
 * with the black keys on the A–L row (S D G H J), and the Q–I row continues an octave up with the number row
 * (2 3 5 6 7) as its black keys. Values are semitones above the low C.
 */
export const PC_KEYS: Readonly<Record<string, number>> = {
  KeyZ: 0,
  KeyS: 1,
  KeyX: 2,
  KeyD: 3,
  KeyC: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyH: 8,
  KeyN: 9,
  KeyJ: 10,
  KeyM: 11,
  Comma: 12,
  KeyQ: 12,
  Digit2: 13,
  KeyW: 14,
  Digit3: 15,
  KeyE: 16,
  KeyR: 17,
  Digit5: 18,
  KeyT: 19,
  Digit6: 20,
  KeyY: 21,
  Digit7: 22,
  KeyU: 23,
  KeyI: 24,
};

/** Recording grid: ticks of one step (480 PPQ). */
export const REC_GRIDS = { 8: 240, 16: 120 } as const;
export type RecGrid = keyof typeof REC_GRIDS;

/** Quantizes a played note (tick in the bar where it started, and how long it was held) to the recording grid. */
export function quantizeTake(startTick: number, heldTicks: number, barLength: number, grid: number): { tick: number; length: number; nextBar: boolean } {
  let tick = Math.round(startTick / grid) * grid;
  const nextBar = tick >= barLength;
  if (nextBar) tick = 0;
  const length = Math.max(grid, Math.round(heldTicks / grid) * grid);
  return { tick, length, nextBar };
}
