import type { Duration, TabBeat, TabNote } from '../types/song';
import { decomposeRest } from './alphaTexGenerator';
import { uid } from './timing';

/** A note inside one bar, in ticks from the bar start (used to rebuild a bar's beats from note spans). */
export interface BarNote {
  start: number;
  end: number;
  stringIndex: number;
  fret: number;
  /** Techniques kept on every segment of the note (palm mute, vibrato …); ties are worked out here. */
  flags?: Partial<TabNote>;
  /** The note continues from the previous bar (its first segment is tied). */
  tiedIn?: boolean;
}

const APP_DURATIONS: readonly number[] = [1, 2, 4, 8, 16, 32];

/**
 * Beats of one bar from note spans: one beat per span between onsets and endings, written with the fewest note
 * values (dotted / triplet where they fit); spans that need several values continue as tied notes. Trailing rests are
 * left out (the editor pads bars).
 */
export function buildBarBeats(notes: readonly BarNote[], barIndex: number, barLength: number): TabBeat[] {
  const inBar = notes.filter((n) => n.start < barLength && n.end > 0 && n.end > n.start);
  const cuts = new Set<number>([0, barLength]);
  for (const n of inBar) {
    if (n.start > 0) cuts.add(n.start);
    if (n.end < barLength) cuts.add(n.end);
  }
  const edges = [...cuts].sort((a, b) => a - b);
  const beats: TabBeat[] = [];
  let position = 0;
  for (let k = 0; k < edges.length - 1; k++) {
    const from = edges[k];
    const len = edges[k + 1] - from;
    const sounding = inBar.filter((n) => Math.max(0, n.start) <= from && n.end > from);
    const pieces = decomposeRest(len).filter((x) => APP_DURATIONS.includes(x.duration));
    pieces.forEach((piece, i) => {
      const beatNotes: TabNote[] = [...sounding]
        .sort((a, b) => a.stringIndex - b.stringIndex)
        .map((n) => {
          const { tied: _t, stringIndex: _s, fret: _f, ...flags } = n.flags ?? {};
          void _t;
          void _s;
          void _f;
          const continues = i > 0 || n.start < from || (n.tiedIn === true && from === Math.max(0, n.start));
          return {
            palmMute: false,
            hammerOn: false,
            bend: false,
            slide: false,
            harmonic: false,
            ...flags,
            stringIndex: n.stringIndex,
            fret: n.fret,
            ...(continues ? { tied: true } : {}),
          };
        });
      const beat: TabBeat = {
        id: uid('beat'),
        barIndex,
        position: position++,
        duration: piece.duration as Duration,
        dotted: piece.dotted,
        isRest: beatNotes.length === 0,
        notes: beatNotes,
      };
      if (piece.triplet) beat.tuplet = 3;
      beats.push(beat);
    });
  }
  while (beats.length && beats[beats.length - 1].isRest) beats.pop();
  return beats;
}
