import { ChevronDown, ChevronLeft, ChevronRight, ChevronsRight, ChevronUp, CopyPlus, CornerDownLeft, Delete, Grid3x3, Keyboard } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { CUSTOM_TUNING_OPTION } from '../../constants/presets';
import { BEND_LABELS, DURATIONS, bendTypeOf, type Duration, type PitchedTrack, type TabBeat, type TabNote } from '../../types/song';
import type { NoteFlag, TabCursor } from '../../utils/tabEditing';
import { DURATION_LABELS, midiToNoteName } from '../../utils/timing';
import { IconButton, Segmented, ToolButton, ToolGroup, cx, selectClass } from '../ui';

export interface EditorRhythmState {
  duration: Duration;
  dotted: boolean;
  triplet: boolean;
  isRest: boolean;
}

export interface Technique {
  flag: NoteFlag;
  label: string;
  name: string;
  key: string;
}

/** Picking-hand techniques, then pitch / sustain techniques. Two groups in the toolbar, one block on the keypad. */
export const PICKING_TECHNIQUES: readonly Technique[] = [
  { flag: 'palmMute', label: 'PM', name: 'Palm mute', key: 'M' },
  { flag: 'dead', label: 'X', name: 'Dead note', key: 'X' },
  { flag: 'hammerOn', label: 'H/P', name: 'Hammer-on / pull-off', key: 'H' },
  { flag: 'slide', label: 'Slide', name: 'Slide', key: 'S' },
  { flag: 'tap', label: 'Tap', name: 'Tapping', key: 'Shift+T' },
  { flag: 'tremolo', label: 'Trem', name: 'Tremolo picking', key: 'Q' },
];
export const PITCH_TECHNIQUES: readonly Technique[] = [
  { flag: 'bend', label: 'Bend', name: 'Bend (press again: ½, Full, 1½, Pre, off)', key: 'B' },
  { flag: 'vibrato', label: 'Vib', name: 'Vibrato', key: 'V' },
  { flag: 'harmonic', label: 'Harm', name: 'Natural harmonic', key: 'N' },
  { flag: 'pinchHarmonic', label: 'P.H.', name: 'Pinch harmonic', key: 'Shift+N' },
  { flag: 'letRing', label: 'L.R.', name: 'Let ring', key: 'Shift+L' },
  { flag: 'tied', label: 'Tie', name: 'Tie to previous note', key: 'L' },
];
export const TECHNIQUES: readonly Technique[] = [...PICKING_TECHNIQUES, ...PITCH_TECHNIQUES];

/** Button text: the bend shows its size once set ("Bend ½"). */
export function techniqueLabel(t: Technique, note: TabNote | undefined): string {
  if (t.flag !== 'bend') return t.label;
  const bend = note ? bendTypeOf(note.bend) : false;
  return bend ? `Bend ${BEND_LABELS[bend]}` : 'Bend';
}

const DURATION_NAMES: Record<Duration, string> = {
  1: 'Whole note',
  2: 'Half note',
  4: 'Quarter note',
  8: 'Eighth note',
  16: 'Sixteenth note',
  32: 'Thirty-second note',
};

export interface EditorActions {
  onDuration: (d: Duration) => void;
  onDotted: () => void;
  onTriplet: () => void;
  onFlag: (flag: NoteFlag) => void;
  onRest: () => void;
  onInsert: () => void;
  onDelete: () => void;
  /** Power chord on the cursor; `octave` adds the root an octave up. */
  onPowerChord: (octave: boolean) => void;
  /** Repeat the previous beat at the cursor and move on. */
  onRepeat: () => void;
}

/** Fast-entry tools shared by the toolbar and the keypad. */
export const ENTRY_TOOLS = {
  power: { label: 'P5', name: 'Power chord: root + fifth', key: 'P' },
  octave: { label: 'P8', name: 'Power chord + octave', key: 'O' },
  repeat: { name: 'Repeat previous beat', key: '/' },
} as const;

function stringName(track: PitchedTrack, stringIndex: number): string {
  const pitch = track.tuning[stringIndex - 1];
  return pitch === undefined ? '' : midiToNoteName(pitch).replace(/-?\d+$/, '');
}

export function cursorStatus(track: PitchedTrack, cursor: TabCursor, beat: TabBeat | undefined, pendingDigits: string): string {
  const s = `Bar ${cursor.barIndex + 1} · Beat ${cursor.position + 1} · String ${cursor.stringIndex} (${stringName(track, cursor.stringIndex)})`;
  if (pendingDigits) return `${s} · fret ${pendingDigits}…`;
  return beat ? s : `${s} · new beat`;
}

interface ToolbarProps extends EditorActions {
  track: PitchedTrack;
  rhythm: EditorRhythmState;
  note: TabNote | undefined;
  tuningOptions: string[];
  onTuningChange: (preset: string) => void;
  status: string;
  keypadOpen: boolean;
  onToggleKeypad: () => void;
  onShowShortcuts: () => void;
  barMenu: ReactNode;
  autoAdvance: boolean;
  onToggleAutoAdvance: () => void;
}

/** Desktop editing toolbar (Guitar Pro / Cubase style): grouped segment bars for rhythm, techniques and edits. */
export function TabToolbar(p: ToolbarProps) {
  return (
    <div className="flex shrink-0 flex-col border-b border-line bg-ink-900" data-testid="tab-toolbar">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
        <select
          aria-label="Tuning"
          title="Tuning of this track"
          value={p.tuningOptions.includes(p.track.tuningPreset) ? p.track.tuningPreset : 'custom'}
          onChange={(e) => p.onTuningChange(e.target.value)}
          className={cx(selectClass, 'h-8 max-w-40')}
        >
          {!p.tuningOptions.includes(p.track.tuningPreset) && <option value="custom">{p.track.tuningPreset}</option>}
          {p.tuningOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          <option value={CUSTOM_TUNING_OPTION}>Custom…</option>
        </select>
        <Segmented
          ariaLabel="Note value"
          size="sm"
          value={p.rhythm.duration}
          onChange={p.onDuration}
          options={DURATIONS.map((d) => ({ value: d, label: DURATION_LABELS[d], title: `${DURATION_NAMES[d]} (+ / −)` }))}
        />
        <ToolGroup label="Rhythm modifiers">
          <ToolButton active={p.rhythm.dotted} onClick={p.onDotted} title="Dotted (.)" ariaLabel="Dotted">
            Dot
          </ToolButton>
          <ToolButton active={p.rhythm.triplet} onClick={p.onTriplet} title="Triplet (T)" ariaLabel="Triplet">
            3
          </ToolButton>
          <ToolButton active={p.rhythm.isRest} onClick={p.onRest} title="Rest (R)">
            Rest
          </ToolButton>
        </ToolGroup>
        <ToolGroup label="Entry">
          <ToolButton onClick={() => p.onPowerChord(false)} title={`${ENTRY_TOOLS.power.name} (${ENTRY_TOOLS.power.key})`} testId="power-chord">
            {ENTRY_TOOLS.power.label}
          </ToolButton>
          <ToolButton onClick={() => p.onPowerChord(true)} title={`${ENTRY_TOOLS.octave.name} (${ENTRY_TOOLS.octave.key})`} testId="power-octave">
            {ENTRY_TOOLS.octave.label}
          </ToolButton>
          <ToolButton onClick={p.onRepeat} title={`${ENTRY_TOOLS.repeat.name} (${ENTRY_TOOLS.repeat.key})`} ariaLabel={ENTRY_TOOLS.repeat.name} testId="repeat-beat">
            <CopyPlus size={15} />
          </ToolButton>
          <ToolButton active={p.autoAdvance} onClick={p.onToggleAutoAdvance} title="Auto-advance: move to the next beat after each fret or chord" testId="auto-advance">
            <ChevronsRight size={15} /> Auto
          </ToolButton>
        </ToolGroup>
        <ToolGroup label="Picking techniques">
          {PICKING_TECHNIQUES.map((t) => (
            <ToolButton key={t.flag} active={Boolean(p.note?.[t.flag])} onClick={() => p.onFlag(t.flag)} title={`${t.name} (${t.key})`} disabled={!p.note}>
              {t.label}
            </ToolButton>
          ))}
        </ToolGroup>
        <ToolGroup label="Pitch techniques">
          {PITCH_TECHNIQUES.map((t) => (
            <ToolButton key={t.flag} active={Boolean(p.note?.[t.flag])} onClick={() => p.onFlag(t.flag)} title={`${t.name} (${t.key})`} disabled={!p.note}>
              {techniqueLabel(t, p.note)}
            </ToolButton>
          ))}
        </ToolGroup>
        <ToolGroup label="Edit">
          <ToolButton onClick={p.onInsert} title="Insert beat (Enter)" ariaLabel="Insert beat">
            <CornerDownLeft size={15} />
          </ToolButton>
          <ToolButton onClick={p.onDelete} title="Delete note / beat (Delete)" ariaLabel="Delete note / beat">
            <Delete size={15} />
          </ToolButton>
        </ToolGroup>
        <div className="ml-auto flex items-center gap-1">
          {p.barMenu}
          <IconButton icon={Keyboard} label="Keyboard shortcuts" shortcut="?" size="sm" onClick={p.onShowShortcuts} />
          <IconButton
            icon={Grid3x3}
            label={p.keypadOpen ? 'Hide touch keypad' : 'Show touch keypad'}
            active={p.keypadOpen}
            size="sm"
            onClick={p.onToggleKeypad}
            testId="toggle-keypad"
          />
        </div>
      </div>
      <div className="flex h-6 items-center gap-2 border-t border-line-soft bg-ink-950/40 px-3 text-[11px] text-mist-400" aria-live="polite">
        <span className="h-2.5 w-[3px] shrink-0" style={{ backgroundColor: p.track.color }} />
        <span className="digits truncate">{p.status}</span>
        <span className="ml-auto hidden truncate text-mist-500 lg:inline">0–9 frets · arrows move · Enter inserts a beat · ? shortcuts</span>
      </div>
    </div>
  );
}

interface StringStripProps {
  track: PitchedTrack;
  cursor: TabCursor;
  beat: TabBeat | undefined;
  pendingDigits: string;
  tuningOptions: string[];
  onSelectString: (s: number) => void;
  onTuningChange: (preset: string) => void;
  barMenu: ReactNode;
  keypadOpen: boolean;
  onToggleKeypad: () => void;
  autoAdvance: boolean;
  onToggleAutoAdvance: () => void;
  /** One row (phones in landscape). */
  inline?: boolean;
}

/** Phone header above the tab: the strings of the cursor beat (tap to pick a string) and the tuning. */
export function StringStrip({
  track,
  cursor,
  beat,
  pendingDigits,
  tuningOptions,
  onSelectString,
  onTuningChange,
  barMenu,
  keypadOpen,
  onToggleKeypad,
  autoAdvance,
  onToggleAutoAdvance,
  inline,
}: StringStripProps) {
  const byString = new Map<number, TabNote>((beat?.notes ?? []).map((n) => [n.stringIndex, n]));
  return (
    <div className={cx('flex shrink-0 gap-1.5 border-b border-line bg-ink-900 px-2 py-1.5', inline ? 'flex-row-reverse items-center' : 'flex-col')}>
      <div className="flex shrink-0 items-center gap-2">
        <span className="h-3.5 w-[3px] shrink-0" style={{ backgroundColor: track.color }} />
        <span className={cx('digits min-w-0 truncate text-[11px] text-mist-300', inline ? 'hidden' : 'flex-1')}>
          BEAT {cursor.position + 1}
          {!beat && <span className="text-mist-500"> · NEW</span>}
        </span>
        <select
          aria-label="Tuning"
          value={tuningOptions.includes(track.tuningPreset) ? track.tuningPreset : 'custom'}
          onChange={(e) => onTuningChange(e.target.value)}
          className={cx(selectClass, 'h-9 max-w-36 text-xs')}
        >
          {!tuningOptions.includes(track.tuningPreset) && <option value="custom">{track.tuningPreset}</option>}
          {tuningOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          <option value={CUSTOM_TUNING_OPTION}>Custom…</option>
        </select>
        {barMenu}
        <IconButton icon={ChevronsRight} label="Auto-advance" active={autoAdvance} size="md" onClick={onToggleAutoAdvance} testId="auto-advance" />
        <IconButton icon={Grid3x3} label={keypadOpen ? 'Hide keypad' : 'Show keypad'} active={keypadOpen} size="md" onClick={onToggleKeypad} testId="toggle-keypad" />
      </div>
      <div className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto" role="radiogroup" aria-label="String">
        {track.tuning.map((_, i) => {
          const s = i + 1;
          const note = byString.get(s);
          const selected = cursor.stringIndex === s;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`String ${s} (${stringName(track, s)})${note ? `, fret ${note.fret}` : ''}`}
              onClick={() => onSelectString(s)}
              className={cx(
                'flex h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-[4px] leading-none transition-colors',
                selected ? 'bg-brand-500/[0.12] ring-1 ring-brand-500' : 'hi bg-ink-850 ring-1 ring-line',
              )}
            >
              <span className={cx('text-[10px] font-semibold', selected ? 'text-brand-300' : 'text-mist-500')}>{stringName(track, s)}</span>
              <span className={cx('digits mt-1 text-sm font-semibold', note || (selected && pendingDigits) ? 'text-zinc-50' : 'text-ink-500')}>
                {selected && pendingDigits ? pendingDigits : note ? (note.harmonic ? `<${note.fret}>` : note.fret) : '–'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface KeypadProps extends EditorActions {
  /** Pad the bottom for the Android navigation bar (only when the keypad is the bottom-most element). */
  safeBottom?: boolean;
  /**
   * Landscape phones: below 880 px the string up/down keys give way (the strings are tapped in the strip above), so
   * frets and cursor still share one row and the keypad stays two rows high.
   */
  shortScreen?: boolean;
  rhythm: EditorRhythmState;
  note: TabNote | undefined;
  currentFret: number | null;
  onFret: (fret: number) => void;
  onMove: (dir: 'left' | 'right' | 'up' | 'down') => void;
}

const OCTAVE = 12;
const FRET_MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const KEY = 'flex items-center justify-center rounded-[4px] transition-colors';
const KEY_OFF = 'hi bg-ink-850 text-zinc-100 ring-1 ring-inset ring-line active:bg-ink-750';
const KEY_ON = 'bg-brand-500 text-on-brand';
const KEY_TOGGLE_ON = 'bg-brand-500/[0.14] text-brand-300 ring-1 ring-inset ring-brand-500/70';

/**
 * Touch note keypad. A 0–12 fret pad with a +12 octave key (so frets 13–24 are one tap away, no scrolling), the
 * cursor pad, and the rhythm and technique rows always visible together. Every target is at least 40 px.
 */
export function NoteKeypad(p: KeypadProps) {
  const [octave, setOctave] = useState(false);
  // Follow the note under the cursor: a fret above 12 shows the upper octave, one below 12 the lower.
  useEffect(() => {
    if (p.currentFret === null) return;
    if (p.currentFret > OCTAVE) setOctave(true);
    else if (p.currentFret < OCTAVE) setOctave(false);
  }, [p.currentFret]);
  const base = octave ? OCTAVE : 0;
  const frets = Array.from({ length: OCTAVE + 1 }, (_, i) => base + i);

  const fretKeys = (
    <>
      {frets.map((f) => (
        <button
          key={f}
          type="button"
          data-fret={f}
          aria-label={`Fret ${f}`}
          onClick={() => p.onFret(f)}
          className={cx(KEY, 'digits relative h-11 min-w-10 text-[15px] font-semibold', p.currentFret === f ? KEY_ON : KEY_OFF)}
        >
          {f}
          {FRET_MARKERS.has(f) && p.currentFret !== f && <span className="absolute bottom-1 left-1/2 h-[3px] w-[3px] -translate-x-1/2 bg-mist-500" />}
        </button>
      ))}
      <button
        type="button"
        aria-label={octave ? 'Show frets 0–12' : 'Show frets 12–24'}
        aria-pressed={octave}
        title={octave ? 'Frets 0–12' : 'Frets 12–24'}
        onClick={() => setOctave((o) => !o)}
        data-testid="fret-octave"
        className={cx(KEY, 'digits h-11 min-w-10 text-[13px] font-bold', octave ? KEY_TOGGLE_ON : KEY_OFF)}
      >
        +12
      </button>
    </>
  );

  const navKey = (label: string, onClick: () => void, icon: ReactNode, extra?: string) => (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cx(KEY, KEY_OFF, 'h-11 min-w-10', extra)}>
      {icon}
    </button>
  );
  const cursorKeys = (withVertical: boolean) => (
    <>
      {navKey('Previous beat', () => p.onMove('left'), <ChevronLeft size={19} />)}
      {withVertical && navKey('String up', () => p.onMove('up'), <ChevronUp size={19} />)}
      {withVertical && navKey('String down', () => p.onMove('down'), <ChevronDown size={19} />)}
      {navKey('Next beat', () => p.onMove('right'), <ChevronRight size={19} />)}
      {navKey('Insert beat', p.onInsert, <CornerDownLeft size={18} />)}
      {navKey('Delete', p.onDelete, <Delete size={18} />, 'text-danger-400')}
    </>
  );
  const entryKeys = (extra?: string) => (
    <>
      <button type="button" title={ENTRY_TOOLS.power.name} onClick={() => p.onPowerChord(false)} className={cx(KEY, KEY_OFF, 'digits h-11 min-w-10 text-[13px] font-semibold', extra)}>
        {ENTRY_TOOLS.power.label}
      </button>
      <button type="button" title={ENTRY_TOOLS.octave.name} onClick={() => p.onPowerChord(true)} className={cx(KEY, KEY_OFF, 'digits h-11 min-w-10 text-[13px] font-semibold', extra)}>
        {ENTRY_TOOLS.octave.label}
      </button>
      {navKey(ENTRY_TOOLS.repeat.name, p.onRepeat, <CopyPlus size={18} />, extra)}
    </>
  );

  const toggle = (label: ReactNode, active: boolean, onClick: () => void, title: string, disabled?: boolean, aria?: string, extra?: string) => (
    <button
      type="button"
      title={title}
      aria-label={aria}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(KEY, 'h-10 min-w-10 px-1 text-[13px] font-semibold disabled:opacity-35', active ? KEY_ON : KEY_OFF, extra)}
    >
      {label}
    </button>
  );
  const rhythmKeys = (
    <>
      {DURATIONS.map((d) => (
        <span key={d} className="contents">
          {toggle(DURATION_LABELS[d], p.rhythm.duration === d, () => p.onDuration(d), DURATION_NAMES[d])}
        </span>
      ))}
      {toggle('Dot', p.rhythm.dotted, p.onDotted, 'Dotted')}
      {toggle('3', p.rhythm.triplet, p.onTriplet, 'Triplet', false, 'Triplet')}
      {toggle('Rest', p.rhythm.isRest, p.onRest, 'Rest')}
    </>
  );
  const techniqueKeys = TECHNIQUES.map((t) => (
    <span key={t.flag} className="contents">
      {toggle(t.flag === 'bend' ? techniqueLabel(t, p.note).replace('Bend ', 'B ') : t.label, Boolean(p.note?.[t.flag]), () => p.onFlag(t.flag), t.name, !p.note)}
    </span>
  ));

  // Landscape phones: two rows. Frets + cursor on top; rhythm + a strip of entry and technique keys below. The strip
  // scrolls sideways when it is narrower than its keys (string up/down give way: tap the strings in the strip above).
  if (p.shortScreen) {
    return (
      <div className={cx('@container shrink-0 border-t border-line bg-ink-900 px-2 pt-1.5 pb-1.5', p.safeBottom && 'safe-bottom')} data-testid="note-keypad">
        <div className="mx-auto flex max-w-5xl flex-wrap gap-x-2 gap-y-1">
          <div className="grid grow basis-full grid-cols-7 gap-[3px] @min-[600px]:basis-[599px] @min-[600px]:grid-cols-14" role="group" aria-label="Fret">
            {fretKeys}
          </div>
          <div className="grid grow basis-[169px] grid-cols-4 gap-[3px]" role="group" aria-label="Cursor">
            {cursorKeys(false)}
          </div>
          <div className="grid grow basis-[255px] grid-cols-5 gap-[3px] @min-[384px]:basis-[384px] @min-[384px]:grid-cols-9" role="group" aria-label="Rhythm">
            {rhythmKeys}
          </div>
          <div className="touch-pan no-scrollbar flex min-w-0 grow basis-[200px] gap-[3px] overflow-x-auto overscroll-contain" role="group" aria-label="Technique">
            {entryKeys('w-11 shrink-0 h-10')}
            <span className="mx-0.5 w-px shrink-0 self-stretch bg-line" aria-hidden />
            {TECHNIQUES.map((t) => (
              <span key={t.flag} className="contents">
                {toggle(t.flag === 'bend' ? techniqueLabel(t, p.note).replace('Bend ', 'B ') : t.label, Boolean(p.note?.[t.flag]), () => p.onFlag(t.flag), t.name, !p.note, undefined, 'w-11 shrink-0')}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Four groups that wrap by the space they have (container queries, so a tablet pane and a phone behave alike).
  // Each group's basis is its 40 px-per-key minimum (keys 3 px apart), so no key ever gets smaller:
  // ≥ 990 px → two rows: frets + cursor/entry | rhythm + techniques; portrait phones → the fret pad as 2 × 7,
  // cursor/entry and rhythm one row each, techniques 2 × 6.
  return (
    <div className={cx('@container shrink-0 border-t border-line bg-ink-900 px-2 pt-2 pb-2', p.safeBottom && 'safe-bottom')} data-testid="note-keypad">
      <div className="mx-auto flex max-w-5xl flex-wrap gap-x-2 gap-y-1.5">
        <div className="grid grow basis-full grid-cols-7 gap-[3px] @min-[600px]:basis-[599px] @min-[600px]:grid-cols-14" role="group" aria-label="Fret">
          {fretKeys}
        </div>
        <div className="grid grow basis-[255px] grid-cols-5 gap-[3px] @min-[384px]:basis-[384px] @min-[384px]:grid-cols-9" role="group" aria-label="Cursor and entry">
          {cursorKeys(true)}
          {entryKeys()}
        </div>
        <div className="grid grow basis-[255px] grid-cols-5 gap-[3px] @min-[384px]:basis-[384px] @min-[384px]:grid-cols-9" role="group" aria-label="Rhythm">
          {rhythmKeys}
        </div>
        <div className="grid grow basis-[255px] grid-cols-6 gap-[3px] @min-[513px]:basis-[513px] @min-[513px]:grid-cols-12" role="group" aria-label="Technique">
          {techniqueKeys}
        </div>
      </div>
    </div>
  );
}
