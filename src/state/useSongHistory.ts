import { useCallback, useReducer } from 'react';
import type { Song } from '../types/song';
import { historyReducer as reducer } from './historyReducer';

export { TAKE_KEY_PREFIX } from './historyReducer';

export interface SongHistory {
  song: Song;
  canUndo: boolean;
  canRedo: boolean;
  /** Applies an immutable update. Consecutive updates with the same coalesceKey merge into one undo step. */
  commit: (updater: (song: Song) => Song, coalesceKey?: string) => void;
  replace: (song: Song) => void;
  undo: () => void;
  redo: () => void;
}

export function useSongHistory(initial: () => Song): SongHistory {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    past: [],
    present: initial(),
    future: [],
    lastKey: null,
    lastTime: 0,
  }));
  const commit = useCallback(
    (updater: (song: Song) => Song, coalesceKey?: string) => dispatch({ type: 'commit', updater, coalesceKey, now: Date.now() }),
    [],
  );
  const replace = useCallback((song: Song) => dispatch({ type: 'replace', song }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  return {
    song: state.present,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    commit,
    replace,
    undo,
    redo,
  };
}
