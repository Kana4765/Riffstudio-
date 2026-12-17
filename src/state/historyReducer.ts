import type { Song } from '../types/song';

const MAX_HISTORY = 150;
const COALESCE_MS = 900;
/** Keys with this prefix merge for as long as nothing else is committed in between (a recorded take). */
export const TAKE_KEY_PREFIX = 'take:';

export interface HistoryState {
  past: Song[];
  present: Song;
  future: Song[];
  lastKey: string | null;
  lastTime: number;
}

export type HistoryAction =
  | { type: 'commit'; updater: (song: Song) => Song; coalesceKey?: string; now: number }
  | { type: 'replace'; song: Song }
  | { type: 'undo' }
  | { type: 'redo' };

/** Undo history as a pure reducer (tested in scripts/ci-songops-test.ts). */
export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'commit': {
      const next = action.updater(state.present);
      if (next === state.present) return state;
      const coalesce =
        action.coalesceKey !== undefined &&
        action.coalesceKey === state.lastKey &&
        (action.coalesceKey.startsWith(TAKE_KEY_PREFIX) || action.now - state.lastTime < COALESCE_MS);
      if (coalesce) {
        return { ...state, present: next, future: [], lastTime: action.now };
      }
      const past = [...state.past, state.present];
      if (past.length > MAX_HISTORY) past.splice(0, past.length - MAX_HISTORY);
      return { past, present: next, future: [], lastKey: action.coalesceKey ?? null, lastTime: action.now };
    }
    case 'replace':
      return { past: [], present: action.song, future: [], lastKey: null, lastTime: 0 };
    case 'undo': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
        lastKey: null,
        lastTime: 0,
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return { past: [...state.past, state.present], present: next, future: rest, lastKey: null, lastTime: 0 };
    }
  }
}
