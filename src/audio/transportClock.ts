/**
 * Pure transport logic shared by AudioEngine and the tests: where playback starts, what a seek does in each
 * transport state, what Stop does, and where the playhead is on the audio clock.
 */

export type TransportState = 'stopped' | 'playing' | 'paused';

/** Start offset so the first events are never scheduled in the past (s). */
export const START_OFFSET = 0.06;

export interface ScheduleCursor {
  /** Bar being scheduled. */
  bar: number;
  /** Audio-clock time of that bar's tick 0. */
  barStart: number;
  secPerTick: number;
  /** Next event of the bar to schedule. */
  eventIdx: number;
  lastScheduledTick: number;
}

export interface BarMarker {
  barIndex: number;
  startTime: number;
  secPerTick: number;
  ticks: number;
}

export type SeekPlan =
  /** Stopped: nothing plays; the app keeps the bar as the start position for the next Play. */
  | { kind: 'start-position'; bar: number }
  /** Paused: resuming continues from the bar's first tick. */
  | { kind: 'paused'; pausedAt: { barIndex: number; tick: number } }
  /** Playing: flush everything already scheduled and restart the clock at the bar's tick 0. */
  | { kind: 'reschedule'; cursor: ScheduleCursor };

export function clampBar(bar: number, bars: number): number {
  return Math.max(0, Math.min(Math.floor(bar), Math.max(0, bars - 1)));
}

/** What a click on bar `bar` does in each transport state. */
export function planSeek(state: TransportState, bar: number, bars: number, now: number, secPerTick: (bar: number) => number): SeekPlan {
  const b = clampBar(bar, bars);
  if (state === 'paused') return { kind: 'paused', pausedAt: { barIndex: b, tick: 0 } };
  if (state === 'playing') {
    return { kind: 'reschedule', cursor: { bar: b, barStart: now + START_OFFSET, secPerTick: secPerTick(b), eventIdx: 0, lastScheduledTick: -1 } };
  }
  return { kind: 'start-position', bar: b };
}

/** Where Play starts: the paused position, else the requested bar; a loop pulls it inside the loop. */
export function playStart(
  fromBar: number,
  bars: number,
  pausedAt: { barIndex: number; tick: number } | null,
  loop: { start: number; end: number } | null,
): { bar: number; tick: number } {
  let bar = clampBar(fromBar, bars);
  let tick = 0;
  if (pausedAt) {
    bar = clampBar(pausedAt.barIndex, bars);
    tick = pausedAt.tick;
  }
  if (loop && (bar < loop.start || bar > loop.end)) {
    bar = loop.start;
    tick = 0;
  }
  return { bar, tick };
}

/** DAW-style Stop: the first press stops (back to the start position); pressing it again while stopped rewinds to bar 1. */
export function stopAction(state: TransportState): 'stop' | 'rewind' {
  return state === 'stopped' ? 'rewind' : 'stop';
}

/** Playhead on the audio clock from the scheduled bar markers. */
export function positionAt(markers: readonly BarMarker[], now: number): { barIndex: number; tickInBar: number } | null {
  if (markers.length === 0) return null;
  let marker = markers[0];
  for (const m of markers) if (m.startTime <= now) marker = m;
  const tick = Math.max(0, Math.min(marker.ticks - 1, (now - marker.startTime) / marker.secPerTick));
  return { barIndex: marker.barIndex, tickInBar: tick };
}
