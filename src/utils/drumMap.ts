import { PPQ, type DrumMidiNote } from '../types/song';

/** General MIDI percussion notes folded onto the app's 11-piece kit (Guitar Pro and MIDI import). */
export const DRUM_FOLD: Readonly<Record<number, DrumMidiNote>> = {
  35: 36, 36: 36,
  37: 38, 38: 38, 39: 38, 40: 38,
  42: 42, 44: 42,
  46: 46,
  41: 41, 43: 41,
  45: 45, 47: 45,
  48: 48, 50: 48,
  49: 49, 55: 49, 57: 49,
  51: 51, 59: 51,
  53: 53,
  52: 52,
};

/**
 * Cymbal chokes in Toontrack's default MIDI map (EZdrummer, Superior Drummer).
 *
 *  - Crash: the dedicated cymbal mute hits. Note 54 is Cymbal 1 mute (written for a choked crash); note 58 is
 *    Cymbal 2 mute (read back as a choked crash, since the second crash folds onto the crash).
 *  - Ride and China have no mute note in the default map, so they are choked the way Toontrack plug-ins read a
 *    hand grab: polyphonic aftertouch (note pressure) on the cymbal's note a sixteenth after the hit, then reset to 0
 *    so the next hit rings.
 * Import also reads channel pressure (Toontrack's "Choke All") as a choke of every cymbal still ringing.
 */
export const TOONTRACK_CRASH_MUTE = 54;
export const TOONTRACK_CRASH2_MUTE = 58;
export const CHOKE_PRESSURE_DELAY = PPQ / 4;
/** Pressure at or above this chokes (Toontrack's threshold is configurable; most e-kits send 127). */
export const CHOKE_PRESSURE_MIN = 64;
/** GM cymbal notes whose note pressure is read as a choke (crash 1/2, splash, China, ride, ride bell, ride 2). */
export const PRESSURE_CHOKE_NOTES: ReadonlySet<number> = new Set([49, 57, 55, 52, 51, 53, 59]);
