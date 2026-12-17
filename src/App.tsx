import {
  ChevronLeft,
  ChevronsDown,
  ChevronsUp,
  Download,
  FileMusic,
  FolderOpen,
  Keyboard,
  Piano,
  Search,
  Settings2,
  LayoutGrid,
  ListMusic,
  MoreHorizontal,
  Pencil,
  Redo2,
  Repeat,
  Save,
  SlidersHorizontal,
  SlidersVertical,
  Timer,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AudioEngine, type TransportState } from './audio/AudioEngine';
import { builtInKitLabel } from './audio/DrumSampler';
import { AddTrackModal } from './components/AddTrackModal';
import { DrumKitManagerModal } from './components/DrumKitManagerModal';
import { DrumGridEditor } from './components/DrumGridEditor';
import { HomePage } from './components/HomePage';
import { TabViewer } from './components/TabViewer';
import { Arrangement, LABEL_LANE_H, hasBarLabels } from './components/studio/Arrangement';
import { BarMenu, ColorDialog, RenameDialog, ShortcutsDialog, type BarRange, type ClipboardInfo } from './components/studio/Dialogs';
import { Mixer } from './components/studio/Mixer';
import { KitPicker, Pedalboard } from './components/studio/SoundPanels';
import { NoteKeypad, StringStrip, TabToolbar, cursorStatus, type EditorRhythmState } from './components/studio/TabEditor';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { DEFAULT_KEYBOARD, KeyboardPanel, type KeyboardSettings } from './components/studio/KeyboardPanel';
import { KeyFinderDialog } from './components/studio/KeyFinderDialog';
import { findSongKey, TOO_FEW_MESSAGE } from './utils/keyFinder';
import { REC_GRIDS, quantizeTake } from './utils/keyboardLayout';
import { SCALE_IDS } from './utils/musicTheory';
import { HarmonizeDialog, NEW_HARMONY_TRACK, TransposeDialog, type HarmonizeChoice } from './components/studio/PitchTools';
import { Lcd, TempoChangePanel, Transport } from './components/studio/Transport';
import { TuningEditor } from './components/studio/TuningEditor';
import { trackSubtitle } from './components/studio/trackInfo';
import { IconButton, MenuButton, cx, type MenuEntry } from './components/ui';
import { CUSTOM_TUNING_OPTION, TRACK_COLORS, tuningPresetsFor } from './constants/presets';
import { createDemoSong } from './data/demoSong';
import { useCustomDrumKits } from './hooks/useCustomDrumKits';
import { useCoarsePointer, useIsMobile, useMediaQuery } from './hooks/useMediaQuery';
import type { CustomKitSummary } from './services/drumKitStorage';
import { openFile, saveBinaryFile, saveTextFile, safeFileName } from './services/fileService';
import {
  deleteRecentProject,
  duplicateRecentProject,
  listRecentProjects,
  saveRecentProject,
  type RecentProject,
} from './services/recentProjects';
import { playheadStore } from './state/playhead';
import { stopAction } from './audio/transportClock';
import { trackSound } from './audio/gmInstruments';
import { TAKE_KEY_PREFIX, useSongHistory } from './state/useSongHistory';
import {
  PPQ,
  clampBpm,
  isBuiltInKit,
  isDrumTrack,
  isPitchedTrack,
  type BuiltInDrumKitId,
  type DrumHit,
  type DrumTrack,
  type DrumMidiNote,
  type Duration,
  type FxChainSettings,
  type PitchedTrack,
  type Song,
  type TimeSigDenominator,
  type TimeSigNumerator,
  type Track,
} from './types/song';
import { GUITAR_PRO_EXTENSIONS, describeImport, exportGuitarPro, importGuitarPro, looksLikeJsonProject } from './utils/guitarPro';
import { exportSongToMidi } from './utils/midiExport';
import { describeMidiImport, importMidi, looksLikeMidi } from './utils/midiImport';
import {
  GROOVES,
  addBarAfter,
  applyFxPreset,
  clearTempoChange,
  duplicateBars,
  harmonizeBars,
  rampTempo,
  setBarLabels,
  setTempoFromBar,
  stampGroove,
  transposeBars,
  keyboardTrack,
  recordNote,
  setTrackSound,
  type GrooveId,
  type SongSection,
  applyCustomTuning,
  applyTuning,
  clearBars,
  copyBars,
  createTrack,
  deleteBars,
  duplicateTrack,
  isBarClipboard,
  normalizeSong,
  pasteBars,
  setBarTimeSignature,
  updateTrack,
  type BarClipboard,
  type NewTrackOptions,
} from './utils/songOps';
import {
  clampCursor,
  deleteAtCursor,
  getBeatAt,
  insertBeatAfter,
  moveCursorHorizontal,
  moveCursorVertical,
  repeatPreviousBeat,
  setBeatDuration,
  stampPowerChord,
  toggleBeatDotted,
  toggleBeatTriplet,
  toggleNoteFlag,
  toggleRest,
  writeFret,
  type NoteFlag,
  type PendingRhythm,
  type TabCursor,
} from './utils/tabEditing';
import { barTicks, clamp, getBarTempo, uid } from './utils/timing';

const DIGIT_WINDOW_MS = 600;
const AUTOSAVE_DEBOUNCE_MS = 800;
const ARRANGE_HEIGHT_KEY = 'riffforge_arrangement_height';
const ZOOM_KEY = 'riffforge_arrangement_zoom';
const KEYBOARD_KEY = 'riffforge_keyboard';

function readKeyboard(): KeyboardSettings {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEYBOARD_KEY) ?? 'null') as Partial<KeyboardSettings> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_KEYBOARD;
    return {
      ...DEFAULT_KEYBOARD,
      ...(Number.isInteger(raw.root) && raw.root! >= 0 && raw.root! < 12 ? { root: raw.root } : {}),
      ...(raw.scale && SCALE_IDS.includes(raw.scale) ? { scale: raw.scale } : {}),
      ...(typeof raw.lock === 'boolean' ? { lock: raw.lock } : {}),
      ...(typeof raw.labels === 'boolean' ? { labels: raw.labels } : {}),
      ...(typeof raw.voice === 'string' ? { voice: raw.voice } : {}),
      ...(Number.isInteger(raw.lowOctave) ? { lowOctave: raw.lowOctave } : {}),
      ...(raw.grid === 8 || raw.grid === 16 ? { grid: raw.grid } : {}),
    };
  } catch {
    return DEFAULT_KEYBOARD;
  }
}
const AUTO_ADVANCE_KEY = 'riffforge_auto_advance';

type View = 'home' | 'studio';
/** Phone tabs (bottom navigation). */
type MobileTab = 'tracks' | 'edit' | 'sound' | 'mixer';
/** Desktop lower zone tabs. */
type LowerTab = 'edit' | 'sound' | 'mixer';

function songJson(song: Song): string {
  return JSON.stringify({ format: 'riffforge-song', version: 1, ...song }, null, 2);
}

/** Lowest string of the first pitched track — a sensible default cursor string for riffing. */
function defaultString(song: Song): number {
  const first = song.tracks.find(isPitchedTrack);
  return first ? first.tuning.length : 1;
}

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
  action?: { label: string; run: () => void };
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function readNumber(key: string, fallback: number): number {
  try {
    const v = Number(window.localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
}

function writeNumber(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage unavailable: the setting just isn't remembered.
  }
}

const CLIPBOARD_KEY = 'riffforge_bar_clipboard';

/** The bar clipboard survives switching projects and restarts (copy a riff from one song into another). */
function readClipboard(): BarClipboard | null {
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return isBarClipboard(v) ? v : null;
  } catch {
    return null;
  }
}

function writeClipboard(clip: BarClipboard): void {
  try {
    window.localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(clip));
  } catch {
    // Too big or storage unavailable: the clipboard still works until the app closes.
  }
}

/** Short groove used to preview a kit: kick + hats, snare on 2. */
const KIT_PREVIEW: readonly [number, number, number][] = [
  [0, 36, 112],
  [0, 42, 90],
  [170, 42, 70],
  [340, 38, 112],
  [340, 42, 90],
  [510, 42, 70],
  [680, 36, 105],
  [680, 49, 100],
];

export default function App() {
  const history = useSongHistory(createDemoSong);
  const { song, commit } = history;
  const engine = useMemo(() => AudioEngine.get(), []);

  const isMobile = useIsMobile();
  const coarse = useCoarsePointer();
  const roomyPhone = useMediaQuery('(min-width: 400px)');
  /** Phone in landscape: less than 500px tall. */
  const short = useMediaQuery('(max-height: 499px)');
  const [view, setView] = useState<View>('home');
  const [projectOpen, setProjectOpen] = useState(false);
  const [recent, setRecent] = useState<RecentProject[]>(() => listRecentProjects());
  const [mobileTab, setMobileTab] = useState<MobileTab>('tracks');
  const [lowerTab, setLowerTab] = useState<LowerTab>('edit');
  const [kitManagerOpen, setKitManagerOpen] = useState(false);
  const [editingKitId, setEditingKitId] = useState<string | null>(null);
  const [activeTrackId, setActiveTrackId] = useState<string>(() => song.tracks[0].id);
  const [rawCursor, setCursor] = useState<TabCursor>({ barIndex: 0, position: 0, stringIndex: 6 });
  /** Multi-bar selection; only valid while `anchor` is still the cursor bar. */
  const [barRange, setBarRange] = useState<{ anchor: number; end: number } | null>(null);
  const [clipboard, setClipboard] = useState<BarClipboard | null>(readClipboard);
  const [pending, setPending] = useState<PendingRhythm>({ duration: 8, dotted: false, tuplet: false });
  const [transport, setTransport] = useState<TransportState>('stopped');
  // Re-render when a drum sample set finishes loading; the kit picker then reads the active kit's status.
  const [, setKitStatusKey] = useState(() => engine.drumKitStatusKey);
  const [loop, setLoop] = useState(false);
  const [metronome, setMetronome] = useState(false);
  const [speed, setSpeed] = useState(1);
  // Touch devices and phone layouts start with the note keypad open.
  const [keypadOpen, setKeypadOpen] = useState(
    () => (window.matchMedia?.('(pointer: coarse)').matches || window.matchMedia?.('(max-width: 767px), (max-height: 499px)').matches) ?? false,
  );
  const [addOpen, setAddOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [renameProjectOpen, setRenameProjectOpen] = useState(false);
  const [renameTrackId, setRenameTrackId] = useState<string | null>(null);
  const [colorTrackId, setColorTrackId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(() => Math.round(readNumber(ZOOM_KEY, isMobile ? 2 : 3)));
  const [arrangeHeight, setArrangeHeight] = useState(() => readNumber(ARRANGE_HEIGHT_KEY, 0));
  const [arrangeCollapsed, setArrangeCollapsed] = useState(false);
  const [viewportH, setViewportH] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pendingDigits, setPendingDigits] = useState('');
  const digitBuffer = useRef<{ value: string; time: number; key: string } | null>(null);
  const digitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Move the cursor one beat on after each fret, chord stamp or repeat (persisted per device). */
  const [autoAdvance, setAutoAdvance] = useState(() => readNumber(AUTO_ADVANCE_KEY, 0) === 1);
  const autoAdvanceRef = useRef(autoAdvance);
  autoAdvanceRef.current = autoAdvance;
  useEffect(() => writeNumber(AUTO_ADVANCE_KEY, autoAdvance ? 1 : 0), [autoAdvance]);
  const [tuningEditorOpen, setTuningEditorOpen] = useState(false);
  const [transposeOpen, setTransposeOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboard, setKeyboard] = useState<KeyboardSettings>(readKeyboard);
  const [keyFinderOpen, setKeyFinderOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recTrackId, setRecTrackId] = useState<string | null>(null);
  const [harmonizeOpen, setHarmonizeOpen] = useState(false);
  /** Last fret written: the root for a power chord stamped on an empty string. */
  const lastFret = useRef(0);

  const activeTrack: Track = song.tracks.find((t) => t.id === activeTrackId) ?? song.tracks[0];
  const pitchedTrack: PitchedTrack | null = isPitchedTrack(activeTrack) ? activeTrack : null;
  const cursor: TabCursor = pitchedTrack
    ? clampCursor(pitchedTrack, song.bars, rawCursor)
    : { ...rawCursor, barIndex: clamp(rawCursor.barIndex, 0, song.bars.length - 1) };
  const cursorBeat = pitchedTrack ? getBeatAt(pitchedTrack, cursor.barIndex, cursor.position) : undefined;
  const cursorNote = cursorBeat?.notes.find((n) => n.stringIndex === cursor.stringIndex);
  const rhythm: EditorRhythmState = cursorBeat
    ? { duration: cursorBeat.duration, dotted: cursorBeat.dotted, triplet: cursorBeat.tuplet === 3, isRest: cursorBeat.isRest }
    : { duration: pending.duration, dotted: pending.dotted, triplet: pending.tuplet, isRest: false };
  const editorVisible = isMobile ? mobileTab === 'edit' : lowerTab === 'edit';
  const lastBar = song.bars.length - 1;
  const selection: BarRange =
    barRange && barRange.anchor === cursor.barIndex
      ? { start: Math.min(barRange.anchor, barRange.end, lastBar), end: Math.min(Math.max(barRange.anchor, barRange.end), lastBar) }
      : { start: cursor.barIndex, end: cursor.barIndex };

  const notify = useCallback(
    (text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) => setToast({ id: Date.now(), text, kind, action }),
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!song.tracks.some((t) => t.id === activeTrackId)) setActiveTrackId(song.tracks[0].id);
  }, [song.tracks, activeTrackId]);

  useEffect(() => writeNumber(ZOOM_KEY, zoom), [zoom]);

  // ---------------------------------------------------------------- audio engine wiring
  useEffect(() => {
    engine.installAutoResume();
    setKitStatusKey(engine.drumKitStatusKey);
    return engine.subscribe(() => {
      setTransport(engine.transportState);
      setKitStatusKey(engine.drumKitStatusKey + engine.instrumentStatusKey);
    });
  }, [engine]);
  useEffect(() => engine.setSong(song), [engine, song]);
  useEffect(() => engine.setMetronome(metronome), [engine, metronome]);
  useEffect(() => engine.setSpeed(speed), [engine, speed]);
  useEffect(() => engine.setLoopRange(loop ? selection : null), [engine, loop, selection.start, selection.end]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => engine.stop(), [engine]);

  useEffect(() => {
    if (transport !== 'playing') {
      playheadStore.set(null);
      return;
    }
    let raf = 0;
    const frame = () => {
      const p = engine.getPosition();
      playheadStore.set(p ? { barIndex: p.barIndex, tickInBar: p.tickInBar } : null);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [transport, engine]);

  // Play starts at the selected bar (the first bar of a range): every click on a bar also moves the start there.
  const playPause = useCallback(() => {
    if (engine.transportState === 'playing') engine.pause();
    else void engine.play(selection.start);
  }, [engine, selection.start]);

  /** Click-to-seek: jumps the playhead to a bar while playing or paused (stopped, the selected bar is the start). */
  const seek = useCallback((barIndex: number) => engine.seek(barIndex), [engine]);
  /** Seek for clicks inside a bar (tab, drum grid): only when it's another bar than the one playing. */
  const seekIfOtherBar = useCallback(
    (barIndex: number) => {
      if (engine.getPosition()?.barIndex !== barIndex) engine.seek(barIndex);
    },
    [engine],
  );

  /** DAW-style Stop: stop (back to the selected bar); pressed again while stopped, back to bar 1. */
  const stopOrRewind = useCallback(() => {
    if (stopAction(engine.transportState) === 'rewind') {
      setBarRange(null);
      setCursor((c) => ({ ...c, barIndex: 0, position: 0 }));
    } else engine.stop();
  }, [engine]);

  const toStart = useCallback(() => {
    // Playing: jump straight to bar 1 without stopping (a seek); otherwise bar 1 becomes the start position.
    if (engine.transportState === 'paused') engine.stop();
    setBarRange(null);
    setCursor((c) => ({ ...c, barIndex: 0, position: 0 }));
    engine.seek(0);
  }, [engine]);

  // ---------------------------------------------------------------- projects, home page & auto-save
  const latestSong = useRef(song);
  latestSong.current = song;
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const flushAutosave = useCallback(() => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    saveRecentProject(latestSong.current);
  }, []);

  // Debounced auto-save of the open project to localStorage (riffforge_recent_projects).
  useEffect(() => {
    if (!projectOpen) return;
    dirty.current = true;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(flushAutosave, AUTOSAVE_DEBOUNCE_MS);
  }, [song, projectOpen, flushAutosave]);

  // Never lose the last edits when the window closes or the Android app is backgrounded.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushAutosave();
    };
    window.addEventListener('pagehide', flushAutosave);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flushAutosave);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushAutosave]);

  const refreshRecent = useCallback(() => setRecent(listRecentProjects()), []);

  const openProject = useCallback(
    (next: Song) => {
      flushAutosave();
      engine.stop();
      history.replace(next);
      setActiveTrackId(next.tracks[0].id);
      setCursor({ barIndex: 0, position: 0, stringIndex: defaultString(next) });
      setLoop(false);
      setMobileTab('tracks');
      setLowerTab('edit');
      saveRecentProject(next);
      dirty.current = false;
      setProjectOpen(true);
      setView('studio');
    },
    [engine, history, flushAutosave],
  );

  const goHome = useCallback(() => {
    flushAutosave();
    engine.stop();
    setAddOpen(false);
    refreshRecent();
    setView('home');
    // Drop the history entry added when the studio opened (see the back-button handling below).
    if ((window.history.state as { rf?: string } | null)?.rf === 'studio') window.history.back();
  }, [engine, flushAutosave, refreshRecent]);

  // Android back button / browser back: close the open sheet or dialog first, then leave the studio.
  const goHomeRef = useRef(goHome);
  goHomeRef.current = goHome;
  useEffect(() => {
    if (view !== 'studio') return;
    window.history.pushState({ rf: 'studio' }, '');
    const onPop = () => {
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        window.history.pushState({ rf: 'studio' }, '');
        return;
      }
      goHomeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [view]);

  // ---------------------------------------------------------------- song-level actions
  const updatePitched = useCallback(
    (fn: (t: PitchedTrack) => PitchedTrack, coalesceKey?: string) => {
      commit((s) => updateTrack(s, activeTrack.id, (t) => (isPitchedTrack(t) ? fn(t) : t)), coalesceKey);
    },
    [commit, activeTrack.id],
  );

  const audition = useCallback(
    (stringIndex: number, fret: number) => {
      if (!pitchedTrack || engine.transportState === 'playing') return;
      void engine.auditionNote(pitchedTrack, stringIndex, fret, 0.7);
    },
    [engine, pitchedTrack],
  );

  const clearDigitBuffer = useCallback(() => {
    digitBuffer.current = null;
    setPendingDigits('');
    if (digitTimer.current) clearTimeout(digitTimer.current);
  }, []);

  /** Writes a fret at the cursor and returns the track as it is after the write (for auto-advance). */
  const writeFretAt = useCallback(
    (fret: number, coalesceKey?: string): PitchedTrack | null => {
      if (!pitchedTrack) return null;
      updatePitched((t) => writeFret(t, cursor, fret, pending), coalesceKey);
      audition(cursor.stringIndex, fret);
      lastFret.current = fret;
      return writeFret(pitchedTrack, cursor, fret, pending);
    },
    [pitchedTrack, updatePitched, cursor, pending, audition],
  );

  /** Moves the cursor one beat on from `from`, measured on `track` as it is after the edit. */
  const advanceCursor = useCallback((track: PitchedTrack, from: TabCursor) => {
    setCursor(moveCursorHorizontal(track, latestSong.current.bars, from, 1));
  }, []);

  /**
   * Digit entry. Two digits within 600 ms on the same spot make one fret (1 then 2 = 12). With auto-advance, a fret
   * that can't start a two-digit fret (0, 3–9) or a completed two-digit fret moves on at once; a 1 or 2 waits out
   * the 600 ms window first, so typing 12 never splits into 1 and 2.
   */
  const handleDigit = useCallback(
    (digit: number) => {
      const key = `${activeTrack.id}:${cursor.barIndex}:${cursor.position}:${cursor.stringIndex}`;
      const now = performance.now();
      const buf = digitBuffer.current;
      if (buf && buf.key === key && now - buf.time < DIGIT_WINDOW_MS && buf.value.length === 1) {
        const combined = Number(`${buf.value}${digit}`);
        if (combined <= 24) {
          clearDigitBuffer();
          const after = writeFretAt(combined, `digit-${key}`);
          if (autoAdvance && after) advanceCursor(after, cursor);
          return;
        }
      }
      const after = writeFretAt(digit, `digit-${key}`);
      if (autoAdvance && (digit === 0 || digit >= 3)) {
        clearDigitBuffer();
        if (after) advanceCursor(after, cursor);
        return;
      }
      digitBuffer.current = { value: String(digit), time: now, key };
      setPendingDigits(String(digit));
      if (digitTimer.current) clearTimeout(digitTimer.current);
      const from = cursor;
      const trackId = activeTrack.id;
      digitTimer.current = setTimeout(() => {
        const pendingKey = digitBuffer.current?.key;
        digitBuffer.current = null;
        setPendingDigits('');
        if (!autoAdvanceRef.current || pendingKey !== key) return;
        const track = latestSong.current.tracks.find((t) => t.id === trackId);
        if (track && isPitchedTrack(track)) advanceCursor(track, from);
      }, DIGIT_WINDOW_MS);
    },
    [activeTrack.id, cursor, clearDigitBuffer, writeFretAt, autoAdvance, advanceCursor],
  );

  /** Keypad fret: one tap is one fret, so auto-advance moves on straight away. */
  const tapFret = useCallback(
    (fret: number) => {
      clearDigitBuffer();
      const after = writeFretAt(fret);
      if (autoAdvance && after) advanceCursor(after, cursor);
    },
    [clearDigitBuffer, writeFretAt, autoAdvance, advanceCursor, cursor],
  );

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (!pitchedTrack) return;
      clearDigitBuffer();
      if (dir === 'left' || dir === 'right') {
        setCursor(moveCursorHorizontal(pitchedTrack, song.bars, cursor, dir === 'left' ? -1 : 1));
      } else {
        setCursor(moveCursorVertical(pitchedTrack, cursor, dir === 'up' ? -1 : 1));
      }
    },
    [pitchedTrack, song.bars, cursor, clearDigitBuffer],
  );

  const setDuration = useCallback(
    (d: Duration) => {
      setPending((p) => ({ ...p, duration: d }));
      if (cursorBeat) updatePitched((t) => setBeatDuration(t, cursor, d));
    },
    [cursorBeat, updatePitched, cursor],
  );

  const toggleDotted = useCallback(() => {
    if (cursorBeat) {
      setPending((p) => ({ ...p, dotted: !cursorBeat.dotted }));
      updatePitched((t) => toggleBeatDotted(t, cursor));
    } else setPending((p) => ({ ...p, dotted: !p.dotted }));
  }, [cursorBeat, updatePitched, cursor]);

  const toggleTriplet = useCallback(() => {
    if (cursorBeat) {
      setPending((p) => ({ ...p, tuplet: cursorBeat.tuplet !== 3 }));
      updatePitched((t) => toggleBeatTriplet(t, cursor));
    } else setPending((p) => ({ ...p, tuplet: !p.tuplet }));
  }, [cursorBeat, updatePitched, cursor]);

  const toggleFlag = useCallback((flag: NoteFlag) => updatePitched((t) => toggleNoteFlag(t, cursor, flag)), [updatePitched, cursor]);

  /** Tuning picker: a preset applies at once; "Custom…" opens the per-string editor. */
  const changeTuning = useCallback(
    (name: string) => {
      if (name === CUSTOM_TUNING_OPTION) setTuningEditorOpen(true);
      else updatePitched((t) => applyTuning(t, name));
    },
    [updatePitched],
  );

  /** P / O: power chord (root + fifth, optionally + octave) from the note under the cursor or the last fret. */
  const stampChord = useCallback(
    (octave: boolean) => {
      if (!pitchedTrack) return;
      clearDigitBuffer();
      const root = cursorNote?.fret ?? lastFret.current;
      const after = stampPowerChord(pitchedTrack, cursor, pending, root, octave);
      if (!after) {
        notify(cursor.stringIndex < 2 ? 'Power chord: pick a lower string for the root' : 'Power chord: the fifth would be off the fretboard', 'error');
        return;
      }
      updatePitched((t) => stampPowerChord(t, cursor, pending, root, octave) ?? t);
      audition(cursor.stringIndex, root);
      if (autoAdvance) advanceCursor(after, cursor);
    },
    [pitchedTrack, clearDigitBuffer, cursorNote, cursor, pending, notify, updatePitched, audition, autoAdvance, advanceCursor],
  );

  /** /: repeat the previous beat at the cursor and move on (the quick way to write a chug). */
  const repeatBeat = useCallback(() => {
    if (!pitchedTrack) return;
    clearDigitBuffer();
    const after = repeatPreviousBeat(pitchedTrack, cursor);
    if (!after) {
      notify('Nothing to repeat: there is no beat before the cursor', 'error');
      return;
    }
    updatePitched((t) => repeatPreviousBeat(t, cursor) ?? t);
    advanceCursor(after, cursor);
  }, [pitchedTrack, clearDigitBuffer, cursor, notify, updatePitched, advanceCursor]);
  const toggleRestAction = useCallback(() => updatePitched((t) => toggleRest(t, cursor, pending)), [updatePitched, cursor, pending]);

  const insertBeat = useCallback(() => {
    if (!pitchedTrack) return;
    clearDigitBuffer();
    const result = insertBeatAfter(pitchedTrack, cursor, pending);
    commit((s) => updateTrack(s, pitchedTrack.id, (t) => (isPitchedTrack(t) ? insertBeatAfter(t, cursor, pending).track : t)));
    setCursor({ ...cursor, position: result.position });
  }, [pitchedTrack, cursor, pending, commit, clearDigitBuffer]);

  const deleteAction = useCallback(() => {
    if (!pitchedTrack) return;
    clearDigitBuffer();
    updatePitched((t) => deleteAtCursor(t, cursor).track);
  }, [pitchedTrack, updatePitched, cursor, clearDigitBuffer]);

  const selectBeat = useCallback(
    (barIndex: number, position: number, stringIndex?: number) => {
      clearDigitBuffer();
      setCursor((c) => ({ barIndex, position, stringIndex: stringIndex ?? c.stringIndex }));
    },
    [clearDigitBuffer],
  );

  const selectTrack = useCallback((id: string) => {
    setActiveTrackId(id);
    setCursor((c) => ({ ...c, position: 0 }));
  }, []);

  /** Tracks view: select a track and a bar (the editors then open at that bar). */
  const selectTrackBar = useCallback(
    (id: string, barIndex: number) => {
      clearDigitBuffer();
      setActiveTrackId(id);
      setCursor((c) => ({ ...c, barIndex, position: 0 }));
    },
    [clearDigitBuffer],
  );

  const selectBar = useCallback((barIndex: number) => setCursor((c) => ({ ...c, barIndex, position: 0 })), []);

  const addBar = useCallback(() => {
    const after = selection.end;
    commit((s) => addBarAfter(s, after));
    setCursor((c) => ({ ...c, barIndex: after + 1, position: 0 }));
  }, [commit, selection.end]);

  const rangeText = (r: BarRange) => (r.start === r.end ? `bar ${r.start + 1}` : `bars ${r.start + 1}–${r.end + 1}`);

  const removeBar = useCallback(() => {
    const r = selection;
    const all = r.end - r.start + 1 >= song.bars.length;
    commit((s) => deleteBars(s, r.start, r.end));
    setBarRange(null);
    setCursor((c) => ({ ...c, barIndex: Math.max(0, Math.min(r.start, song.bars.length - 1 - (r.end - r.start + 1))), position: 0 }));
    notify(all ? 'Cleared the song' : `Deleted ${rangeText(r)}`, 'info', { label: 'Undo', run: history.undo });
  }, [commit, selection, song.bars.length, notify, history.undo]);

  const setTimeSig = useCallback(
    (numerator: number, denominator: number) =>
      commit((s) => {
        let next = s;
        for (let i = selection.start; i <= selection.end; i++)
          next = setBarTimeSignature(next, i, numerator as TimeSigNumerator, denominator as TimeSigDenominator);
        return next;
      }, `ts-${selection.start}-${selection.end}`),
    [commit, selection.start, selection.end],
  );

  const selectRange = useCallback(
    (anchor: number, end: number) => {
      clearDigitBuffer();
      setCursor((c) => ({ ...c, barIndex: anchor, position: 0 }));
      setBarRange({ anchor, end });
    },
    [clearDigitBuffer],
  );

  const copySelection = useCallback(
    (scope: 'all' | 'track') => {
      const clip = copyBars(song, selection.start, selection.end, scope === 'track' ? activeTrack.id : undefined);
      setClipboard(clip);
      writeClipboard(clip);
      notify(`Copied ${rangeText(selection)}${scope === 'track' ? ` of ${activeTrack.name}` : ' (all tracks)'}`);
    },
    [song, selection, activeTrack.id, activeTrack.name, notify],
  );

  const paste = useCallback(
    (mode: 'replace' | 'insert') => {
      if (!clipboard) {
        notify('Nothing copied yet: select bars and choose Copy first', 'error');
        return;
      }
      const at = selection.start;
      const result = pasteBars(song, clipboard, at, mode, activeTrack.id);
      if (result.pastedTracks === 0) {
        notify(
          clipboard.scope === 'track'
            ? `Can't paste ${clipboard.tracks[0]?.kind === 'drums' ? 'drums' : 'tab'} into ${activeTrack.name}: select a ${clipboard.tracks[0]?.kind === 'drums' ? 'drum' : 'guitar, bass or synth'} track`
            : 'No matching tracks to paste into',
          'error',
        );
        return;
      }
      commit(() => result.song);
      selectRange(at, at + result.bars - 1);
      const where = mode === 'insert' ? `Inserted ${result.bars} bar${result.bars === 1 ? '' : 's'} at bar ${at + 1}` : `Pasted ${result.bars} bar${result.bars === 1 ? '' : 's'} at bar ${at + 1}`;
      notify(where, 'info', { label: 'Undo', run: history.undo });
    },
    [clipboard, selection.start, song, activeTrack.id, activeTrack.name, commit, selectRange, notify, history.undo],
  );

  const duplicateSelection = useCallback(() => {
    const clip = copyBars(song, selection.start, selection.end);
    const at = selection.end + 1;
    const result = pasteBars(song, clip, at, 'insert');
    commit(() => result.song);
    selectRange(at, at + result.bars - 1);
    notify(`Duplicated ${rangeText(selection)}`, 'info', { label: 'Undo', run: history.undo });
  }, [song, selection, commit, selectRange, notify, history.undo]);

  const clearTrackInSelection = useCallback(() => {
    commit((s) => clearBars(s, selection.start, selection.end, activeTrack.id));
    notify(`Cleared ${activeTrack.name} in ${rangeText(selection)}`, 'info', { label: 'Undo', run: history.undo });
  }, [commit, selection, activeTrack.id, activeTrack.name, notify, history.undo]);

  // ---------------------------------------------------------------- tempo changes, sections, pitch tools, grooves
  const setTempoFrom = useCallback(
    (barIndex: number, bpm: number) => {
      commit((s) => setTempoFromBar(s, barIndex, bpm));
      notify(barIndex === 0 ? `Song tempo ${clampBpm(bpm)} BPM` : `${clampBpm(bpm)} BPM from bar ${barIndex + 1}`, 'info', { label: 'Undo', run: history.undo });
    },
    [commit, notify, history.undo],
  );

  const clearTempo = useCallback(
    (barIndex: number) => {
      commit((s) => clearTempoChange(s, barIndex));
      notify(`Removed the tempo change at bar ${barIndex + 1}`, 'info', { label: 'Undo', run: history.undo });
    },
    [commit, notify, history.undo],
  );

  const rampSelection = useCallback(
    (fromBpm: number, toBpm: number) => {
      const r = selection;
      commit((s) => rampTempo(s, r.start, r.end, fromBpm, toBpm));
      notify(`Tempo ramps ${clampBpm(fromBpm)} → ${clampBpm(toBpm)} BPM over ${rangeText(r)}`, 'info', { label: 'Undo', run: history.undo });
    },
    [commit, selection, notify, history.undo],
  );

  const setLabels = useCallback(
    (barIndex: number, labels: { section?: string | null; note?: string | null }) => commit((s) => setBarLabels(s, barIndex, labels)),
    [commit],
  );

  const selectSection = useCallback(
    (s: SongSection) => {
      selectRange(s.start, s.end);
      engine.seek(s.start);
    },
    [selectRange, engine],
  );

  const duplicateSection = useCallback(
    (sec: SongSection) => {
      const result = duplicateBars(song, sec.start, sec.end);
      commit(() => result.song);
      selectRange(sec.end + 1, sec.end + result.bars);
      notify(`Duplicated ${sec.name} (${result.bars} bar${result.bars === 1 ? '' : 's'})`, 'info', { label: 'Undo', run: history.undo });
    },
    [song, commit, selectRange, notify, history.undo],
  );

  const applyTranspose = useCallback(
    (semis: number, scope: 'track' | 'all') => {
      if (!pitchedTrack) return;
      const ids = scope === 'all' ? song.tracks.filter(isPitchedTrack).map((t) => t.id) : [pitchedTrack.id];
      const r = transposeBars(song, ids, selection.start, selection.end, semis);
      commit(() => r.song);
      const what = scope === 'all' ? `${ids.length} tracks` : pitchedTrack.name;
      notify(
        `Transposed ${what} in ${rangeText(selection)} ${semis > 0 ? '+' : ''}${semis}${r.dropped ? ` · ${r.dropped} note${r.dropped === 1 ? '' : 's'} had no playable fret and were removed` : ''}`,
        r.dropped ? 'error' : 'info',
        { label: 'Undo', run: history.undo },
      );
    },
    [pitchedTrack, song, selection, commit, notify, history.undo],
  );

  const applyHarmony = useCallback(
    (choice: HarmonizeChoice) => {
      if (!pitchedTrack) return;
      let next = song;
      let targetId = choice.targetId;
      if (targetId === NEW_HARMONY_TRACK) {
        const source = pitchedTrack;
        const fresh: PitchedTrack = {
          ...source,
          id: uid('trk'),
          name: `${source.name} Harmony`.slice(0, 40),
          color: TRACK_COLORS[(song.tracks.length + 3) % TRACK_COLORS.length],
          muted: false,
          solo: false,
          tuning: [...source.tuning],
          fxChain: { ...source.fxChain, overdrive: { ...source.fxChain.overdrive }, distortion: { ...source.fxChain.distortion } },
          beats: [],
        };
        const at = song.tracks.findIndex((t) => t.id === source.id) + 1;
        next = { ...song, tracks: [...song.tracks.slice(0, at), fresh, ...song.tracks.slice(at)] };
        targetId = fresh.id;
      }
      const r = harmonizeBars(next, { ...choice, targetId, sourceId: pitchedTrack.id, start: selection.start, end: selection.end });
      commit(() => r.song);
      const target = r.song.tracks.find((t) => t.id === targetId);
      notify(
        `Harmony on ${target?.name ?? 'track'}: ${r.notes} note${r.notes === 1 ? '' : 's'}${r.dropped ? ` · ${r.dropped} had no playable fret` : ''}`,
        'info',
        { label: 'Undo', run: history.undo },
      );
    },
    [pitchedTrack, song, selection, commit, notify, history.undo],
  );

  const stampDrumGroove = useCallback(
    (id: GrooveId) => {
      const groove = GROOVES.find((g) => g.id === id);
      const r = selection;
      commit((s) => updateTrack(s, activeTrack.id, (t) => (isDrumTrack(t) ? stampGroove(t, s.bars, r.start, r.end, id) : t)));
      notify(`${groove?.label ?? 'Groove'} on ${rangeText(r)}: ${groove?.description ?? ''}`, 'info', { label: 'Undo', run: history.undo });
    },
    [commit, selection, activeTrack.id, notify, history.undo],
  );

  // ---------------------------------------------------------------- synth keyboard, key finder, recording
  const changeKeyboard = useCallback((patch: Partial<KeyboardSettings>) => {
    setKeyboard((k) => {
      const next = { ...k, ...patch };
      try {
        window.localStorage.setItem(KEYBOARD_KEY, JSON.stringify(next));
      } catch {
        // storage unavailable
      }
      return next;
    });
  }, []);
  useEffect(() => {
    if (keyboardOpen) void engine.prepareKeyboard(keyboard.voice);
  }, [engine, keyboardOpen, keyboard.voice]);
  useEffect(() => {
    if (!keyboardOpen) {
      engine.allKeyboardNotesOff();
      setRecording(false);
    }
  }, [engine, keyboardOpen]);

  const detectKey = useCallback(() => {
    const r = selection;
    const result = findSongKey(song, { start: r.start, end: r.end });
    const best = result.candidates[0];
    if (!best) {
      notify(`No guitar, bass or synth notes in ${rangeText(r)}`, 'error');
      return;
    }
    changeKeyboard({ root: best.root, scale: best.scale });
    notify(`${rangeText(r)}: ${best.name} (${Math.round(best.confidence * 100)}%)${result.tooFew ? ` · ${TOO_FEW_MESSAGE}` : ''}`);
  }, [selection, song, changeKeyboard, notify]);

  /** Track that recorded notes go to: the active synth track, else the one made for recording. */
  const recTarget = (isPitchedTrack(activeTrack) && activeTrack.instrumentType === 'synth' ? activeTrack : null) ?? song.tracks.find((t) => t.id === recTrackId && isPitchedTrack(t)) ?? null;
  const recTargetRef = useRef(recTarget);
  recTargetRef.current = recTarget;
  const takeId = useRef(0);
  const heldNotes = useRef(new Map<number, { midi: number; barIndex: number; tick: number; at: number }>());

  const toggleRec = useCallback(() => {
    if (recording) {
      setRecording(false);
      return;
    }
    takeId.current += 1;
    if (!recTargetRef.current) {
      const track = keyboardTrack(TRACK_COLORS[(song.tracks.length + 2) % TRACK_COLORS.length]);
      commit((s) => ({ ...s, tracks: [...s.tracks, track] }), `${TAKE_KEY_PREFIX}${takeId.current}`);
      setRecTrackId(track.id);
      notify(`Recording into a new synth track, ${track.name}`);
    }
    setRecording(true);
    if (engine.transportState !== 'playing') void engine.play(selection.start);
  }, [recording, song.tracks.length, commit, notify, engine, selection.start]);

  const keyboardNoteOn = useCallback(
    (midi: number) => {
      const handle = engine.keyboardNoteOn(midi, keyboard.voice);
      const pos = engine.getPosition();
      if (recording && pos) heldNotes.current.set(handle, { midi, barIndex: pos.barIndex, tick: pos.tickInBar, at: performance.now() });
      return handle;
    },
    [engine, keyboard.voice, recording],
  );

  const keyboardNoteOff = useCallback(
    (handle: number) => {
      engine.keyboardNoteOff(handle);
      const note = heldNotes.current.get(handle);
      heldNotes.current.delete(handle);
      const target = recTargetRef.current;
      if (!note || !target) return;
      const bar = song.bars[note.barIndex];
      if (!bar) return;
      const heldTicks = ((performance.now() - note.at) / 1000) * ((getBarTempo(song, note.barIndex) * speed * PPQ) / 60);
      const q = quantizeTake(note.tick, heldTicks, barTicks(bar), REC_GRIDS[keyboard.grid]);
      const barIndex = q.nextBar ? (note.barIndex + 1 < song.bars.length ? note.barIndex + 1 : 0) : note.barIndex;
      commit(
        (s) => updateTrack(s, target.id, (t) => (isPitchedTrack(t) ? (recordNote(t, s.bars[barIndex], q.tick, note.midi, q.length) ?? t) : t)),
        `${TAKE_KEY_PREFIX}${takeId.current}`,
      );
    },
    [engine, song, speed, keyboard.grid, commit],
  );

  const exportSongJson = useCallback(
    async (target: Song) => {
      try {
        const saved = await saveTextFile(`${safeFileName(target.title)}.json`, songJson(target), { name: 'RiffForge Song', extensions: ['json'] });
        if (saved) notify(`Saved ${saved}`);
      } catch (e) {
        notify(`Save failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
      }
    },
    [notify],
  );

  const saveSong = useCallback(() => {
    flushAutosave();
    void exportSongJson(song);
  }, [song, exportSongJson, flushAutosave]);

  const loadSong = useCallback(async () => {
    try {
      const file = await openFile({ name: 'RiffForge song, Guitar Pro or MIDI file', extensions: ['json', ...GUITAR_PRO_EXTENSIONS, 'mid', 'midi'] });
      if (!file) return;
      if (looksLikeMidi(file.bytes)) {
        const { song: imported, report } = importMidi(file.bytes, file.name);
        openProject(normalizeSong(imported));
        notify(`Imported “${report.title}”: ${describeMidiImport(report)}`);
        return;
      }
      // Sniff the content: on Android the picked file's name has no extension.
      if (!looksLikeJsonProject(file.bytes)) {
        const { song: imported, report } = importGuitarPro(file.bytes, file.name);
        openProject(normalizeSong(imported));
        notify(`Imported “${report.title}”: ${describeImport(report)}`);
        return;
      }
      const loaded: Song = normalizeSong(JSON.parse(new TextDecoder().decode(file.bytes)));
      openProject(loaded);
      notify(`Opened “${loaded.title}”`);
    } catch (e) {
      notify(`Couldn't open the file: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }, [openProject, notify]);

  const exportGp = useCallback(async () => {
    try {
      const saved = await saveBinaryFile(`${safeFileName(song.title)}.gp`, exportGuitarPro(song), { name: 'Guitar Pro 7/8', extensions: ['gp'] }, 'application/octet-stream');
      if (saved) notify(`Exported ${saved} (opens in Guitar Pro 7 and 8)`);
    } catch (e) {
      notify(`Guitar Pro export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }, [song, notify]);

  const exportMidi = useCallback(async () => {
    try {
      const saved = await saveBinaryFile(`${safeFileName(song.title)}.mid`, exportSongToMidi(song), { name: 'Standard MIDI File', extensions: ['mid'] }, 'audio/midi');
      if (saved) notify(`Exported ${saved}`);
    } catch (e) {
      notify(`MIDI export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }, [song, notify]);

  // ---------------------------------------------------------------- keyboard shortcuts
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (e: KeyboardEvent) => {
    if (view !== 'studio' || isTypingTarget(e.target) || document.querySelector('[aria-modal="true"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    if (mod) {
      const lower = key.toLowerCase();
      if (lower === 'z' && !e.shiftKey) {
        e.preventDefault();
        history.undo();
      } else if (lower === 'y' || (lower === 'z' && e.shiftKey)) {
        e.preventDefault();
        history.redo();
      } else if (lower === 's') {
        e.preventDefault();
        saveSong();
      } else if (lower === 'c' && !window.getSelection()?.toString()) {
        e.preventDefault();
        copySelection(e.shiftKey ? 'track' : 'all');
      } else if (lower === 'v') {
        e.preventDefault();
        paste(e.shiftKey ? 'insert' : 'replace');
      } else if (lower === 'd') {
        e.preventDefault();
        duplicateSelection();
      }
      return;
    }
    if (e.altKey) return;
    if (key === ' ' || e.code === 'Space') {
      e.preventDefault();
      playPause();
      return;
    }
    if (key === 'Home') {
      e.preventDefault();
      toStart();
      return;
    }
    if (key === '?') {
      setShortcutsOpen(true);
      return;
    }
    const lower = key.length === 1 ? key.toLowerCase() : key;
    if (lower === 'c') {
      setLoop((l) => !l);
      return;
    }
    if (lower === 'k' && e.shiftKey) {
      setKeyboardOpen((o) => !o);
      return;
    }
    if (lower === 'k') {
      setMetronome((m) => !m);
      return;
    }
    if (!pitchedTrack || !editorVisible) return;
    if (/^[0-9]$/.test(key)) {
      e.preventDefault();
      handleDigit(Number(key));
      return;
    }
    const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    if (arrows[key]) {
      e.preventDefault();
      move(arrows[key]);
      return;
    }
    const current = rhythm.duration;
    switch (lower) {
      case '+':
        e.preventDefault();
        setDuration(Math.min(32, current * 2) as Duration);
        break;
      case '-':
        e.preventDefault();
        setDuration(Math.max(1, current / 2) as Duration);
        break;
      case '.':
        e.preventDefault();
        toggleDotted();
        break;
      case 't':
        if (e.shiftKey) toggleFlag('tap');
        else toggleTriplet();
        break;
      case 'r':
        toggleRestAction();
        break;
      case 'm':
        toggleFlag('palmMute');
        break;
      case 'h':
        toggleFlag('hammerOn');
        break;
      case 'b':
        toggleFlag('bend');
        break;
      case 's':
        toggleFlag('slide');
        break;
      case 'n':
        toggleFlag(e.shiftKey ? 'pinchHarmonic' : 'harmonic');
        break;
      case 'l':
        toggleFlag(e.shiftKey ? 'letRing' : 'tied');
        break;
      case 'x':
        toggleFlag('dead');
        break;
      case 'v':
        toggleFlag('vibrato');
        break;
      case 'q':
        toggleFlag('tremolo');
        break;
      case 'p':
        e.preventDefault();
        stampChord(false);
        break;
      case 'o':
        e.preventDefault();
        stampChord(true);
        break;
      case '/':
        e.preventDefault();
        repeatBeat();
        break;
      case 'Insert':
      case 'Enter':
        e.preventDefault();
        insertBeat();
        break;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        deleteAction();
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------------------------------------------------------------- mixer / tracks
  const changeTrack = useCallback(
    (id: string, patch: Partial<Pick<Track, 'name' | 'color' | 'volume' | 'pan' | 'muted' | 'solo'>>, coalesceKey?: string) =>
      commit((s) => updateTrack(s, id, (t) => ({ ...t, ...patch }) as Track), coalesceKey),
    [commit],
  );

  const createNewTrack = useCallback(
    (opts: NewTrackOptions) => {
      const track = createTrack(opts);
      commit((s) => ({ ...s, tracks: [...s.tracks, track] }));
      setActiveTrackId(track.id);
      setCursor({ barIndex: cursor.barIndex, position: 0, stringIndex: 1 });
      setAddOpen(false);
      notify(`Added ${track.name}`);
    },
    [commit, cursor.barIndex, notify],
  );

  const duplicate = useCallback(
    (id: string) => {
      const newId = uid('trk');
      commit((s) => duplicateTrack(s, id, newId));
      setActiveTrackId(newId);
    },
    [commit],
  );

  const removeTrack = useCallback(
    (id: string) => {
      if (song.tracks.length <= 1) return;
      const idx = song.tracks.findIndex((t) => t.id === id);
      const name = song.tracks[idx]?.name ?? 'track';
      const fallback = song.tracks[idx + 1] ?? song.tracks[idx - 1];
      commit((s) => ({ ...s, tracks: s.tracks.filter((t) => t.id !== id) }));
      if (id === activeTrackId && fallback) setActiveTrackId(fallback.id);
      notify(`Deleted “${name}”`, 'info', { label: 'Undo', run: history.undo });
    },
    [song.tracks, commit, activeTrackId, notify, history.undo],
  );

  const changeFx = useCallback(
    (fx: FxChainSettings, coalesceKey?: string) => {
      engine.updateFx(activeTrack.id, fx);
      updatePitched((t) => ({ ...t, fxChain: fx }), coalesceKey);
    },
    [engine, activeTrack.id, updatePitched],
  );

  const changeDrumHits = useCallback(
    (updater: (hits: DrumHit[]) => DrumHit[], coalesceKey?: string) =>
      commit((s) => updateTrack(s, activeTrack.id, (t) => (isDrumTrack(t) ? { ...t, hits: updater(t.hits) } : t)), coalesceKey),
    [commit, activeTrack.id],
  );

  // ---------------------------------------------------------------- custom drum kits (IndexedDB)
  const usedKitIds = song.tracks.flatMap((t) => (isDrumTrack(t) && t.kit && !isBuiltInKit(t.kit) ? [t.kit] : []));
  const neededKitIds = editingKitId ? [...usedKitIds, editingKitId] : usedKitIds;
  const customDrumKits = useCustomDrumKits(neededKitIds);

  const withKit = (t: DrumTrack, kitId: string, summary: CustomKitSummary | undefined): DrumTrack => {
    const { kitName: _name, kitBase: _base, ...rest } = t;
    void _name;
    void _base;
    if (isBuiltInKit(kitId) || !summary) return { ...rest, kit: kitId };
    return { ...rest, kit: kitId, kitName: summary.name, kitBase: summary.baseKit };
  };

  const selectDrumKit = useCallback(
    (kitId: string) => {
      const summary = customDrumKits.kits.find((k) => k.id === kitId);
      commit((s) => updateTrack(s, activeTrack.id, (t) => (isDrumTrack(t) ? withKit(t, kitId, summary) : t)));
    },
    [commit, activeTrack.id, customDrumKits.kits],
  );

  /** Keeps every track that uses a kit in sync after a rename / fallback change (one undo step). */
  const syncKitOnTracks = useCallback(
    (summary: CustomKitSummary) =>
      commit((s) => ({
        ...s,
        tracks: s.tracks.map((t) => (isDrumTrack(t) && t.kit === summary.id ? withKit(t, summary.id, summary) : t)),
      })),
    [commit],
  );

  const kitDeleted = useCallback(
    (kitId: string, baseKit: BuiltInDrumKitId) =>
      commit((s) => ({
        ...s,
        tracks: s.tracks.map((t) => (isDrumTrack(t) && t.kit === kitId ? withKit(t, baseKit, undefined) : t)),
      })),
    [commit],
  );

  const auditionKitPiece = useCallback(
    (kitId: string, note: number) => {
      if (isDrumTrack(activeTrack)) void engine.auditionDrum(activeTrack, note, 110, kitId);
    },
    [engine, activeTrack],
  );

  const previewKit = useCallback(
    (kitId: string) => {
      if (!isDrumTrack(activeTrack) || engine.transportState === 'playing') return;
      if (!isBuiltInKit(kitId)) setEditingKitId(kitId);
      const track = activeTrack;
      for (const [ms, note, vel] of KIT_PREVIEW) window.setTimeout(() => void engine.auditionDrum(track, note, vel, kitId), ms);
    },
    [engine, activeTrack],
  );

  const auditionDrum = useCallback(
    (note: DrumMidiNote, velocity: number) => {
      if (isDrumTrack(activeTrack) && engine.transportState !== 'playing') void engine.auditionDrum(activeTrack, note, velocity);
    },
    [engine, activeTrack],
  );

  const tuningOptions = useMemo(() => (pitchedTrack ? tuningPresetsFor(pitchedTrack.instrumentType).map((p) => p.name) : []), [pitchedTrack]);

  // ---------------------------------------------------------------- rendering
  const toastNode = toast && (
    <div
      key={toast.id}
      role="status"
      className={cx(
        'toast fixed left-1/2 z-[60] flex max-w-[92vw] items-center gap-3 rounded-md py-2 pr-1.5 pl-3.5 text-[13px] shadow-float ring-1',
        view === 'studio' && keyboardOpen
          ? isMobile
            ? 'top-[calc(4.25rem+env(safe-area-inset-top))]'
            : 'top-16'
          : view === 'studio' && isMobile ? (short ? 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(7.75rem+env(safe-area-inset-bottom))]') : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom))]',
        toast.kind === 'error' ? 'bg-danger-950 text-danger-100 ring-danger-500/50' : 'bg-ink-850 text-zinc-100 ring-line-strong',
      )}
      style={{ transform: 'translateX(-50%)' }}
    >
      <span className="min-w-0 pr-2">{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            setToast(null);
          }}
          className="h-8 shrink-0 rounded-md px-3 text-sm font-semibold text-brand-400 hover:bg-ink-700"
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );

  if (view === 'home') {
    return (
      <div className="app-shell flex flex-col overflow-hidden bg-ink-950 text-zinc-100">
        <HomePage
          recent={recent}
          currentSong={projectOpen ? song : null}
          onContinue={() => setView('studio')}
          onOpenSong={openProject}
          onOpenFile={() => void loadSong()}
          onDuplicateRecent={(id) => {
            const copy = duplicateRecentProject(id);
            refreshRecent();
            if (copy) notify(`Duplicated as “${copy.title}”`);
          }}
          onExportRecent={(target) => void exportSongJson(target)}
          onDeleteRecent={(id) => {
            deleteRecentProject(id);
            refreshRecent();
          }}
        />
        {toastNode}
      </div>
    );
  }

  const touch = isMobile || coarse;
  const clipboardInfo: ClipboardInfo | null = clipboard
    ? {
        bars: clipboard.bars.length,
        scope: clipboard.scope,
        trackName: clipboard.tracks[0]?.name,
        fitsActiveTrack: clipboard.scope === 'all' || (clipboard.tracks[0]?.kind === 'drums') === isDrumTrack(activeTrack),
      }
    : null;
  const keyboardEl = keyboardOpen ? (
    <KeyboardPanel
      settings={keyboard}
      onChange={changeKeyboard}
      onNoteOn={keyboardNoteOn}
      onNoteOff={keyboardNoteOff}
      onDetect={detectKey}
      onOpenKeyFinder={() => setKeyFinderOpen(true)}
      recording={recording}
      onToggleRec={toggleRec}
      recTarget={recTarget?.name ?? 'a new Keys track'}
      selectionText={rangeText(selection)}
      onClose={() => setKeyboardOpen(false)}
      isMobile={isMobile}
      touch={touch}
    />
  ) : null;

  const barMenu = (size: 'sm' | 'md' | 'lg' = 'sm') => (
    <BarMenu
      bars={song.bars}
      range={selection}
      activeTrackName={activeTrack.name}
      clipboard={clipboardInfo}
      loop={loop}
      size={size}
      onCopy={copySelection}
      onPaste={paste}
      onDuplicate={duplicateSelection}
      onClearTrack={clearTrackInSelection}
      onInsertAfter={addBar}
      onDelete={removeBar}
      onTimeSignature={setTimeSig}
      onToggleLoop={() => setLoop((l) => !l)}
      bpm={song.bpm}
      onSetTempoFrom={setTempoFrom}
      onClearTempo={clearTempo}
      onRampTempo={rampSelection}
      onSetLabels={setLabels}
      onSelectSection={selectSection}
      onDuplicateSection={duplicateSection}
      pitched={pitchedTrack !== null}
      onTranspose={() => setTransposeOpen(true)}
      onHarmonize={() => setHarmonizeOpen(true)}
      onKeyFinder={() => setKeyFinderOpen(true)}
      touch={touch}
    />
  );

  const fileItems: MenuEntry[] = [
    { label: 'Save project file (.json)', icon: Save, onSelect: saveSong, hint: isMobile ? undefined : 'Ctrl+S', testId: 'save-json' },
    { label: 'Export Guitar Pro (.gp)', icon: FileMusic, onSelect: () => void exportGp(), testId: 'export-gp' },
    { label: 'Export MIDI (.mid)', icon: FileMusic, onSelect: () => void exportMidi(), testId: 'export-midi' },
    { separator: true },
    { label: 'Open file…', icon: FolderOpen, onSelect: () => void loadSong() },
  ];

  const transportEl = (size: 'md' | 'lg', compact = false) => (
    <Transport
      transport={transport}
      loop={loop}
      metronome={metronome}
      size={size}
      compact={compact}
      onPlayPause={playPause}
      onStop={stopOrRewind}
      onToStart={toStart}
      onToggleLoop={() => setLoop((l) => !l)}
      onToggleMetronome={() => setMetronome((m) => !m)}
    />
  );

  const lcdEl = (compact: boolean) => (
    <Lcd
      song={song}
      selectedBar={selection.start}
      speed={speed}
      compact={compact}
      onBpmChange={(bpm) => commit((s) => ({ ...s, bpm: clampBpm(bpm) }), 'bpm')}
      onSpeedChange={setSpeed}
      onTimeSignature={setTimeSig}
      tempoChange={
        // Bar 1 alone is the song tempo above it; from bar 2 on, or with several bars selected, offer a change or a ramp.
        selection.start > 0 || selection.end > selection.start ? (
          <TempoChangePanel song={song} range={selection} touch={touch} onSetFrom={setTempoFrom} onClear={clearTempo} onRamp={rampSelection} />
        ) : undefined
      }
    />
  );

  const arrangement = (
    <Arrangement
      song={song}
      activeTrackId={activeTrack.id}
      selectedBar={cursor.barIndex}
      selection={selection}
      loop={loop}
      zoom={zoom}
      onZoom={setZoom}
      touch={touch}
      compact={isMobile}
      onSelect={(id, bar) => {
        selectTrackBar(id, bar);
        seek(bar);
      }}
      onOpen={(id, bar) => {
        selectTrackBar(id, bar);
        if (isMobile) setMobileTab('edit');
        else setLowerTab('edit');
      }}
      onSelectBar={selectBar}
      onSelectRange={selectRange}
      onSeek={seek}
      onTrackChange={(id, patch) => changeTrack(id, patch)}
      onRename={setRenameTrackId}
      onRecolor={setColorTrackId}
      onDuplicate={duplicate}
      onDelete={removeTrack}
      onAddTrack={() => setAddOpen(true)}
      onAddBarAtEnd={() => {
        const last = song.bars.length - 1;
        commit((s) => addBarAfter(s, last));
        setCursor((c) => ({ ...c, barIndex: last + 1, position: 0 }));
      }}
      onSelectSection={selectSection}
      onDuplicateSection={duplicateSection}
      toolbar={barMenu(isMobile ? 'md' : 'sm')}
    />
  );

  const editor: ReactNode = pitchedTrack ? (
    <div className="flex min-h-0 flex-1 flex-col">
      {isMobile ? (
        <StringStrip
          track={pitchedTrack}
          cursor={cursor}
          beat={cursorBeat}
          pendingDigits={pendingDigits}
          tuningOptions={tuningOptions}
          onTuningChange={changeTuning}
          onSelectString={(s) => {
            setCursor({ ...cursor, stringIndex: s });
            const n = cursorBeat?.notes.find((x) => x.stringIndex === s);
            if (n) audition(s, n.fret);
          }}
          barMenu={barMenu('md')}
          keypadOpen={keypadOpen}
          onToggleKeypad={() => setKeypadOpen((o) => !o)}
          autoAdvance={autoAdvance}
          onToggleAutoAdvance={() => setAutoAdvance((a) => !a)}
          inline={short}
        />
      ) : (
        <TabToolbar
          track={pitchedTrack}
          rhythm={rhythm}
          note={cursorNote}
          tuningOptions={tuningOptions}
          onTuningChange={changeTuning}
          status={cursorStatus(pitchedTrack, cursor, cursorBeat, pendingDigits)}
          keypadOpen={keypadOpen}
          onToggleKeypad={() => setKeypadOpen((o) => !o)}
          onShowShortcuts={() => setShortcutsOpen(true)}
          barMenu={barMenu('sm')}
          autoAdvance={autoAdvance}
          onToggleAutoAdvance={() => setAutoAdvance((a) => !a)}
          onPowerChord={stampChord}
          onRepeat={repeatBeat}
          onDuration={setDuration}
          onDotted={toggleDotted}
          onTriplet={toggleTriplet}
          onFlag={toggleFlag}
          onRest={toggleRestAction}
          onInsert={insertBeat}
          onDelete={deleteAction}
        />
      )}
      <TabViewer song={song} track={pitchedTrack} cursor={cursor} isPlaying={transport === 'playing'} onSelect={(bar, position, stringIndex) => {
          selectBeat(bar, position, stringIndex);
          seekIfOtherBar(bar);
        }} />
      {/* The synth keyboard takes the note keypad's place while it is open, so the score keeps its room. */}
      {keypadOpen && !keyboardOpen && (
        <NoteKeypad
          safeBottom={!isMobile}
          shortScreen={short}
          rhythm={rhythm}
          note={cursorNote}
          currentFret={cursorNote?.fret ?? null}
          onFret={tapFret}
          onPowerChord={stampChord}
          onRepeat={repeatBeat}
          onMove={move}
          onDuration={setDuration}
          onDotted={toggleDotted}
          onTriplet={toggleTriplet}
          onFlag={toggleFlag}
          onRest={toggleRestAction}
          onInsert={insertBeat}
          onDelete={deleteAction}
        />
      )}
    </div>
  ) : isDrumTrack(activeTrack) ? (
    <DrumGridEditor
      song={song}
      track={activeTrack}
      selectedBar={cursor.barIndex}
      touch={touch}
      onSelectBar={(b) => {
        selectBar(b);
        seekIfOtherBar(b);
      }}
      onChangeHits={changeDrumHits}
      onAudition={auditionDrum}
      kitLabel={
        isBuiltInKit(activeTrack.kit ?? 'rock')
          ? builtInKitLabel((activeTrack.kit ?? 'rock') as BuiltInDrumKitId)
          : (customDrumKits.kits.find((k) => k.id === activeTrack.kit)?.name ?? activeTrack.kitName ?? 'Custom')
      }
      onOpenKits={() => (isMobile ? setMobileTab('sound') : setLowerTab('sound'))}
      barMenu={barMenu(touch ? 'lg' : 'sm')}
      selection={selection}
      onStampGroove={stampDrumGroove}
    />
  ) : null;

  const sound: ReactNode = pitchedTrack ? (
    <Pedalboard
      track={pitchedTrack}
      compact={isMobile}
      onChange={changeFx}
      onPreset={(preset) => updatePitched((t) => applyFxPreset(t, preset))}
      onTest={() => void engine.auditionTestChord(pitchedTrack)}
      onSound={(patch) => updatePitched((t) => setTrackSound(t, patch))}
      instrumentStatus={engine.instrumentStatus(trackSound(pitchedTrack).instrument)}
    />
  ) : isDrumTrack(activeTrack) ? (
    <KitPicker
      track={activeTrack}
      compact={isMobile}
      customKits={customDrumKits.kits}
      status={engine.drumKitStatusFor(activeTrack)}
      onSelectKit={selectDrumKit}
      onPreview={previewKit}
      onManageKits={() => {
        if (customDrumKits.error) notify(`Custom kits unavailable: ${customDrumKits.error}`, 'error');
        else setKitManagerOpen(true);
      }}
    />
  ) : null;

  const mixer = (
    <Mixer
      tracks={song.tracks}
      activeTrackId={activeTrack.id}
      compact={isMobile}
      onSelect={selectTrack}
      onChange={changeTrack}
      onAddTrack={() => setAddOpen(true)}
    />
  );

  const renameTrack = song.tracks.find((t) => t.id === renameTrackId);
  const colorTrack = song.tracks.find((t) => t.id === colorTrackId);
  const overlays = (
    <>
      {isDrumTrack(activeTrack) && (
        <DrumKitManagerModal
          open={kitManagerOpen}
          kits={customDrumKits.kits}
          activeTrackKit={activeTrack.kit ?? 'rock'}
          onEditingKitChange={setEditingKitId}
          onClose={() => setKitManagerOpen(false)}
          onUseKit={(k) => selectDrumKit(k.id)}
          onKitRenamedOrRebased={syncKitOnTracks}
          onKitDeleted={kitDeleted}
          onAudition={auditionKitPiece}
          notify={notify}
        />
      )}
      {pitchedTrack && (
        <TuningEditor
          open={tuningEditorOpen}
          track={pitchedTrack}
          onClose={() => setTuningEditorOpen(false)}
          onApply={(pitches) => updatePitched((t) => applyCustomTuning(t, pitches))}
        />
      )}
      <KeyFinderDialog
        open={keyFinderOpen}
        song={song}
        range={selection}
        activeTrack={activeTrack}
        touch={touch}
        onClose={() => setKeyFinderOpen(false)}
        onUseInKeyboard={(root, scale) => {
          changeKeyboard({ root, scale });
          setKeyboardOpen(true);
        }}
      />
      {pitchedTrack && (
        <TransposeDialog
          open={transposeOpen}
          range={selection}
          track={pitchedTrack}
          pitchedCount={song.tracks.filter(isPitchedTrack).length}
          touch={touch}
          onClose={() => setTransposeOpen(false)}
          onApply={applyTranspose}
        />
      )}
      {pitchedTrack && (
        <HarmonizeDialog
          open={harmonizeOpen}
          range={selection}
          source={pitchedTrack}
          tracks={song.tracks}
          touch={touch}
          onClose={() => setHarmonizeOpen(false)}
          onApply={applyHarmony}
        />
      )}
      <AddTrackModal open={addOpen} existingCount={song.tracks.length} onCancel={() => setAddOpen(false)} onCreate={createNewTrack} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <RenameDialog
        open={renameProjectOpen}
        title="Rename project"
        label="Song title"
        initial={song.title}
        onClose={() => setRenameProjectOpen(false)}
        onSubmit={(title) => commit((s) => ({ ...s, title }))}
      />
      <RenameDialog
        open={renameTrack !== undefined}
        title="Rename track"
        label="Track name"
        initial={renameTrack?.name ?? ''}
        onClose={() => setRenameTrackId(null)}
        onSubmit={(name) => renameTrack && changeTrack(renameTrack.id, { name })}
      />
      <ColorDialog
        open={colorTrack !== undefined}
        trackName={colorTrack?.name ?? ''}
        value={colorTrack?.color ?? ''}
        onClose={() => setColorTrackId(null)}
        onSelect={(color) => colorTrack && changeTrack(colorTrack.id, { color })}
      />
      {toastNode}
    </>
  );

  const titleButton = (
    <button
      type="button"
      onClick={() => setRenameProjectOpen(true)}
      title="Rename project"
      data-testid="project-title"
      className="group flex min-w-0 flex-col items-start rounded-md px-2 py-1 text-left hover:bg-white/[0.05]"
    >
      <span className="flex max-w-full items-center gap-1.5 truncate text-[13px] font-semibold text-zinc-50">
        <span className="truncate">{song.title || 'Untitled'}</span>
        <Pencil size={12} className="shrink-0 text-mist-500 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="micro max-w-full truncate whitespace-nowrap text-mist-500">Saved on this device</span>
    </button>
  );

  // ------------------------------------------------------------ phone layout
  if (isMobile) {
    const NAV: { id: MobileTab; label: string; icon: LucideIcon }[] = [
      { id: 'tracks', label: 'Tracks', icon: ListMusic },
      { id: 'edit', label: 'Editor', icon: Pencil },
      { id: 'sound', label: isDrumTrack(activeTrack) ? 'Kit' : 'Sound', icon: SlidersHorizontal },
      { id: 'mixer', label: 'Mixer', icon: SlidersVertical },
    ];
    return (
      <div className="app-shell flex flex-col overflow-hidden bg-ink-950 text-zinc-100">
        <header className={cx('hi flex shrink-0 items-center gap-0.5 border-b border-line bg-ink-900 px-1', short ? 'h-12' : 'h-14')}>
          <IconButton icon={ChevronLeft} label="Projects" onClick={goHome} size="lg" testId="nav-projects" />
          <div className="min-w-0 flex-1">{titleButton}</div>
          {short && (
            <div className="flex shrink-0 items-center gap-2 px-2">
              {transportEl('md')}
              {lcdEl(true)}
            </div>
          )}
          <IconButton icon={Undo2} label="Undo" onClick={history.undo} disabled={!history.canUndo} size="lg" />
          <IconButton icon={Redo2} label="Redo" onClick={history.redo} disabled={!history.canRedo} size="lg" />
          {!short && <IconButton icon={Piano} label="Synth keyboard" active={keyboardOpen} onClick={() => setKeyboardOpen((o) => !o)} size="lg" testId="keyboard-toggle" />}
          <MenuButton
            label="More"
            icon={MoreHorizontal}
            size="lg"
            testId="more-menu"
            header={<ThemeSwitcher size="lg" fullWidth />}
            items={[
              { label: 'Loop selected bar', icon: Repeat, checked: loop, onSelect: () => setLoop((l) => !l) },
              { label: 'Metronome', icon: Timer, checked: metronome, onSelect: () => setMetronome((m) => !m) },
              { label: 'Synth keyboard', icon: Piano, checked: keyboardOpen, onSelect: () => setKeyboardOpen((o) => !o), testId: 'more-keyboard' },
              { label: 'Key Finder…', icon: Search, onSelect: () => setKeyFinderOpen(true), testId: 'more-keyfinder' },
              { separator: true },
              ...fileItems,
              { separator: true },
              { label: 'Rename project…', icon: Pencil, onSelect: () => setRenameProjectOpen(true) },
              { label: 'All projects', icon: LayoutGrid, onSelect: goHome },
            ]}
          />
        </header>

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {mobileTab === 'tracks' && arrangement}
          {mobileTab === 'edit' && editor}
          {mobileTab === 'sound' && sound}
          {mobileTab === 'mixer' && mixer}
        </main>
        {keyboardEl}

        {!short && (
          <div className="hi flex h-14 shrink-0 items-center justify-between gap-2 border-t border-line bg-ink-900 px-2">
            {transportEl('lg', !roomyPhone || speed < 1)}
            {lcdEl(true)}
          </div>
        )}
        <nav aria-label="Studio" className="safe-bottom flex shrink-0 border-t border-line bg-ink-950">
          {NAV.map(({ id, label, icon: Icon }) => {
            const selected = mobileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                aria-current={selected ? 'page' : undefined}
                data-testid={`tab-${id}`}
                className={cx(
                  'relative flex flex-1 items-center justify-center font-semibold tracking-wide uppercase',
                  short ? 'h-11 flex-row gap-2 text-[11px]' : 'h-14 flex-col gap-1 text-[10px]',
                  selected ? 'bg-ink-900 text-brand-400' : 'text-mist-500 active:bg-ink-900',
                )}
              >
                {selected && <span className="absolute inset-x-0 top-0 h-0.5 bg-brand-500" aria-hidden />}
                <Icon size={short ? 17 : 19} strokeWidth={2} />
                {label}
              </button>
            );
          })}
        </nav>
        {overlays}
      </div>
    );
  }

  // ------------------------------------------------------------ desktop / tablet layout
  const rulerAndRows = 30 + (hasBarLabels(song.bars) ? LABEL_LANE_H : 0) + 44 + (song.tracks.length + 1) * (touch ? 60 : 52) + 2;
  // The touch keypad needs room, so the tracks area starts smaller when it is open.
  const autoH = Math.min(rulerAndRows, Math.round(viewportH * (keypadOpen && lowerTab === 'edit' && pitchedTrack ? 0.26 : 0.38)));
  const arrangeH = arrangeCollapsed ? 44 : arrangeHeight > 0 ? Math.max(120, Math.min(arrangeHeight, viewportH - 260)) : autoH;
  const LOWER: { id: LowerTab; label: string }[] = [
    { id: 'edit', label: 'Editor' },
    { id: 'sound', label: isDrumTrack(activeTrack) ? 'Kit' : 'Sound' },
    { id: 'mixer', label: 'Mixer' },
  ];

  return (
    <div className="app-shell flex flex-col overflow-hidden bg-ink-950 text-zinc-100">
      <header className="hi relative flex h-14 shrink-0 items-center gap-2 border-b border-line bg-ink-900 px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <IconButton icon={LayoutGrid} label="Projects" onClick={goHome} testId="nav-projects" showLabel />
          <div className="mx-1 h-5 w-px bg-line" />
          <div className="min-w-0 max-w-64">{titleButton}</div>
          <IconButton icon={Undo2} label="Undo" shortcut="Ctrl+Z" onClick={history.undo} disabled={!history.canUndo} />
          <IconButton icon={Redo2} label="Redo" shortcut="Ctrl+Y" onClick={history.redo} disabled={!history.canRedo} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {transportEl('md')}
          {lcdEl(false)}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
          <IconButton icon={Piano} label="Keyboard" shortcut="Shift+K" showLabel active={keyboardOpen} onClick={() => setKeyboardOpen((o) => !o)} testId="keyboard-toggle" />
          <MenuButton label="Export" icon={Download} items={fileItems} testId="export-menu" showLabel />
          <MenuButton
            label="Settings"
            icon={Settings2}
            testId="settings-menu"
            header={<ThemeSwitcher size={touch ? 'lg' : 'md'} fullWidth />}
            items={[{ label: 'Keyboard shortcuts', icon: Keyboard, hint: '?', onSelect: () => setShortcutsOpen(true), testId: 'open-shortcuts' }]}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        {/* The tracks area gives way (never the keyboard or the lower zone's minimum) when the window is short. */}
        <div className="flex min-h-0 shrink flex-col overflow-hidden" style={{ height: arrangeH }}>
          {arrangement}
        </div>
        {!arrangeCollapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize tracks area"
          title="Drag to resize"
          className="group relative z-10 h-[5px] shrink-0 cursor-row-resize touch-none border-y border-line bg-ink-900 hover:bg-brand-500/50"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const startY = e.clientY;
            const startH = arrangeH;
            const onMove = (ev: PointerEvent) => {
              const h = Math.max(120, Math.min(window.innerHeight - 260, startH + ev.clientY - startY));
              setArrangeHeight(h);
            };
            const onUp = (ev: PointerEvent) => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              writeNumber(ARRANGE_HEIGHT_KEY, Math.max(120, Math.min(window.innerHeight - 260, startH + ev.clientY - startY)));
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
          onDoubleClick={() => {
            setArrangeHeight(0);
            writeNumber(ARRANGE_HEIGHT_KEY, 0);
          }}
        />
        )}
        <section className={cx('flex flex-1 flex-col overflow-hidden', keyboardOpen ? 'min-h-64' : 'min-h-0')} aria-label="Lower zone">
          <div className="hi flex h-9 shrink-0 items-center gap-3 border-b border-line bg-ink-900 px-2">
            <IconButton
              icon={arrangeCollapsed ? ChevronsDown : ChevronsUp}
              label={arrangeCollapsed ? 'Show tracks' : 'Hide tracks (bigger editor)'}
              size="sm"
              onClick={() => setArrangeCollapsed((c) => !c)}
              testId="toggle-tracks"
            />
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-3.5 w-[3px] shrink-0" style={{ backgroundColor: activeTrack.color }} />
              <span className="truncate text-[13px] font-semibold text-zinc-50">{activeTrack.name}</span>
              <span className="micro hidden truncate text-mist-500 lg:inline">{trackSubtitle(activeTrack)}</span>
            </div>
            <div role="tablist" aria-label="Lower zone" className="flex h-full items-stretch">
              {LOWER.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={lowerTab === t.id}
                  data-testid={`lower-${t.id}`}
                  onClick={() => setLowerTab(t.id)}
                  className={cx(
                    'relative px-3 text-[11px] font-semibold tracking-wider uppercase transition-colors',
                    lowerTab === t.id ? 'text-brand-400' : 'text-mist-400 hover:text-zinc-100',
                  )}
                >
                  {t.label}
                  {lowerTab === t.id && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-500" />}
                </button>
              ))}
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            {lowerTab === 'edit' && editor}
            {lowerTab === 'sound' && sound}
            {lowerTab === 'mixer' && mixer}
          </div>
        </section>
        {keyboardEl}
      </div>
      {overlays}
    </div>
  );
}
