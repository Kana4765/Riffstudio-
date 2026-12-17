import { isPitchedTrack, type Song, type Track } from '../types/song';
import { keyName, relativeKey, rootName, scalePitchClasses, spellScale, pitchClassName, usesFlats, type ScaleId } from './musicTheory';
import { layoutBar, notePitch } from './timing';

/**
 * Key Finder: which key the notes of a bar range are in.
 *
 * 1. A 12-bin pitch-class histogram of the selected bars, weighted by note duration (480-PPQ ticks), with a bonus
 *    for notes on beat 1, for the lowest note of each beat and for notes on bass tracks (they carry the roots).
 * 2. Pearson correlation of the histogram with the Krumhansl–Schmuckler major and minor key profiles on all 12
 *    roots, and with mode profiles derived from them (each differs from its major / minor profile only on its
 *    characteristic degree): harmonic minor (raised 7th), Dorian (raised 6th), Phrygian (flat 2nd), Mixolydian
 *    (flat 7th). When a mode's characteristic note isn't played it scores the same as plain major / minor, which
 *    then wins the tie.
 * 3. The top three keys, with confidence relative to each other.
 */

/** Krumhansl & Kessler (1982) probe-tone ratings, tonic first. */
export const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88] as const;
export const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] as const;

function swap(profile: readonly number[], a: number, b: number): number[] {
  const p = [...profile];
  [p[a], p[b]] = [p[b], p[a]];
  return p;
}

/** Key profiles (tonic first) for the scales the finder reports. */
export const KEY_PROFILES: Readonly<Record<DetectableScale, readonly number[]>> = {
  major: KS_MAJOR,
  minor: KS_MINOR,
  harmonicMinor: swap(KS_MINOR, 10, 11),
  dorian: swap(KS_MINOR, 8, 9),
  phrygian: swap(KS_MINOR, 1, 2),
  mixolydian: swap(KS_MAJOR, 10, 11),
};

export type DetectableScale = Extract<ScaleId, 'major' | 'minor' | 'harmonicMinor' | 'dorian' | 'phrygian' | 'mixolydian'>;
const DETECTABLE: readonly DetectableScale[] = ['major', 'minor', 'harmonicMinor', 'dorian', 'phrygian', 'mixolydian'];
/** Ties go to plain major / minor (a mode needs its characteristic note to win). */
const SCALE_BIAS: Record<DetectableScale, number> = { major: 0.002, minor: 0.002, harmonicMinor: 0, dorian: 0, phrygian: 0, mixolydian: 0 };

export interface KeyCandidate {
  root: number;
  scale: DetectableScale;
  name: string;
  /** Pearson correlation with the key profile (−1…1). */
  correlation: number;
  /** Share among the three candidates (0–1). */
  confidence: number;
}

export interface KeyResult {
  /** Best three keys, best first (empty when there are no notes). */
  candidates: KeyCandidate[];
  /** Weighted pitch-class histogram (C … B). */
  histogram: number[];
  /** Distinct pitch classes played. */
  pitchClasses: number[];
  /** Fewer than three distinct pitch classes: a power chord or a single note fits many keys. */
  tooFew: boolean;
  /** Notes of the best key, spelled (D E F G A Bb C). */
  scaleNotes: string[];
  /** "F major" for D minor, the parent major for modes. */
  relative: string;
  /** Pitch classes played that are outside the best key (chromatic / passing notes), spelled, most used first. */
  outOfKey: string[];
  notes: number;
}

export const TOO_FEW_MESSAGE = 'Too few notes to be certain — select more bars';

export function pearson(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

/** All 72 keys scored against a histogram, best first. */
export function rankKeys(histogram: readonly number[]): { root: number; scale: DetectableScale; correlation: number; score: number }[] {
  const out: { root: number; scale: DetectableScale; correlation: number; score: number }[] = [];
  for (const scale of DETECTABLE) {
    const profile = KEY_PROFILES[scale];
    for (let root = 0; root < 12; root++) {
      const rotated = histogram.map((_, pc) => profile[(((pc - root) % 12) + 12) % 12]);
      const correlation = pearson(histogram, rotated);
      out.push({ root, scale, correlation, score: correlation + SCALE_BIAS[scale] });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Key estimate from a weighted pitch-class histogram. */
export function findKey(histogram: readonly number[], notes = 0): KeyResult {
  const pitchClasses = histogram.map((w, pc) => (w > 0 ? pc : -1)).filter((pc) => pc >= 0);
  const tooFew = pitchClasses.length < 3;
  const empty: KeyResult = { candidates: [], histogram: [...histogram], pitchClasses, tooFew: true, scaleNotes: [], relative: '', outOfKey: [], notes };
  if (pitchClasses.length === 0) return empty;
  let ranked = rankKeys(histogram);
  // With one or two pitch classes, only keys that contain them all are worth naming (the "parent" keys).
  if (tooFew) ranked = ranked.filter((k) => pitchClasses.every((pc) => scalePitchClasses(k.root, k.scale).includes(pc)));
  const top = ranked.slice(0, 3);
  const weights = top.map((k) => Math.exp(30 * k.correlation));
  const total = weights.reduce((s, w) => s + w, 0) || 1;
  const candidates = top.map((k, i): KeyCandidate => ({ root: k.root, scale: k.scale, name: keyName(k.root, k.scale), correlation: k.correlation, confidence: weights[i] / total }));
  const best = candidates[0];
  const inKey = scalePitchClasses(best.root, best.scale);
  const flats = usesFlats(best.root, best.scale);
  const rel = relativeKey(best.root, best.scale);
  const outOfKey = pitchClasses
    .filter((pc) => !inKey.includes(pc))
    .sort((a, b) => histogram[b] - histogram[a])
    .map((pc) => pitchClassName(pc, flats));
  return {
    candidates,
    histogram: [...histogram],
    pitchClasses,
    tooFew,
    scaleNotes: spellScale(best.root, best.scale),
    relative: `${rootName(rel.root, rel.scale)} ${rel.scale === 'major' ? 'major' : 'minor'}`,
    outOfKey,
    notes,
  };
}

export interface KeyFinderOptions {
  start: number;
  end: number;
  /** Only this track (otherwise every unmuted guitar, bass and synth track). */
  trackId?: string;
}

/** Weights on top of the duration: beat 1, the lowest note of a beat, and bass tracks. */
export const DOWNBEAT_BONUS = 1.25;
export const LOWEST_NOTE_BONUS = 1.15;
export const BASS_TRACK_BONUS = 1.25;

/** Pitch-class histogram of bars `start`..`end` (dead notes and rests are skipped; tied notes add their length). */
export function pitchHistogram(song: Song, o: KeyFinderOptions): { histogram: number[]; notes: number } {
  const histogram = new Array<number>(12).fill(0);
  let notes = 0;
  const from = Math.max(0, Math.min(o.start, o.end));
  const to = Math.min(song.bars.length - 1, Math.max(o.start, o.end));
  const tracks: Track[] = o.trackId ? song.tracks.filter((t) => t.id === o.trackId) : song.tracks.filter((t) => !t.muted);
  for (const track of tracks) {
    if (!isPitchedTrack(track)) continue;
    const trackBonus = track.instrumentType === 'bass' ? BASS_TRACK_BONUS : 1;
    for (let b = from; b <= to; b++) {
      const layout = layoutBar(track, song.bars[b]);
      for (const laid of layout.beats) {
        const beat = laid.beat;
        if (beat.isRest || !laid.fits) continue;
        const sounding = beat.notes.filter((n) => !n.dead);
        if (sounding.length === 0) continue;
        const lowest = Math.min(...sounding.map((n) => notePitch(track, n)));
        for (const n of sounding) {
          const pitch = notePitch(track, n);
          let w = laid.ticks * trackBonus;
          if (laid.startTick === 0) w *= DOWNBEAT_BONUS;
          if (pitch === lowest) w *= LOWEST_NOTE_BONUS;
          histogram[((pitch % 12) + 12) % 12] += w;
          if (!n.tied) notes += 1;
        }
      }
    }
  }
  return { histogram, notes };
}

/** Key of bars `start`..`end` of the song. */
export function findSongKey(song: Song, o: KeyFinderOptions): KeyResult {
  const { histogram, notes } = pitchHistogram(song, o);
  return findKey(histogram, notes);
}
