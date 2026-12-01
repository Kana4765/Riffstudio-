import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CornerDownLeft, Delete, Grid3x3, Keyboard } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DURATIONS, type Duration, type PitchedTrack, type TabBeat, type TabNote } from '../../types/song';
import type { NoteFlag, TabCursor } from '../../utils/tabEditing';
import { DURATION_LABELS, midiToNoteName } from '../../utils/timing';
import { Chip, Divider, IconButton, Segmented, cx, selectClass } from '../ui';

export interface EditorRhythmState {
  duration: Duration;
  dotted: boolean;
  triplet: boolean;
  isRest: boolean;
}

export const TECHNIQUES: { flag: NoteFlag; label: string; name: string; key: string }[] = [
  { flag: 'palmMute', label: 'PM', name: 'Palm mute', key: 'M' },
  { flag: 'hammerOn', label: 'H/P', name: 'Hammer-on / pull-off', key: 'H' },
  { flag: 'bend', label: 'Bend', name: 'Bend', key: 'B' },
  { flag: 'slide', label: 'Slide', name: 'Slide', key: 'S' },
  { flag: 'harmonic', label: 'Harm', name: 'Natural harmonic', key: 'N' },
  { flag: 'tied', label: 'Tie', name: 'Tie to previous note', key: 'L' },
];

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
}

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
}

/** Desktop editing toolbar (Cubase / Guitar Pro style): rhythm, techniques, edit actions, bar menu. */
export function TabToolbar(p: ToolbarProps) {
  return (
    <div className="flex shrink-0 flex-col border-b border-ink-700 bg-ink-900" data-testid="tab-toolbar">
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5">
        <select
          aria-label="Tuning"
          title="Tuning of this track"
          value={p.tuningOptions.includes(p.track.tuningPreset) ? p.track.tuningPreset : 'custom'}
          onChange={(e) => p.onTuningChange(e.target.value)}
          className={cx(selectClass, 'h-8 max-w-44 text-[13px]')}
        >
          {!p.tuningOptions.includes(p.track.tuningPreset) && <option value="custom">{p.track.tuningPreset}</option>}
          {p.tuningOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <Divider />
        <Segmented
          ariaLabel="Note value"
          size="sm"
          value={p.rhythm.duration}
          onChange={p.onDuration}
          options={DURATIONS.map((d) => ({ value: d, label: DURATION_LABELS[d], title: `${DURATION_NAMES[d]} (+ / −)` }))}
        />
        <Chip size="sm" active={p.rhythm.dotted} onClick={p.onDotted} title="Dotted (.)" ariaLabel="Dotted">
          Dot
        </Chip>
        <Chip size="sm" active={p.rhythm.triplet} onClick={p.onTriplet} title="Triplet (T)" ariaLabel="Triplet">
          Triplet
        </Chip>
        <Chip size="sm" active={p.rhythm.isRest} onClick={p.onRest} title="Rest (R)">
          Rest
        </Chip>
        <Divider />
        {TECHNIQUES.map((t) => (
          <Chip key={t.flag} size="sm" active={Boolean(p.note?.[t.flag])} onClick={() => p.onFlag(t.flag)} title={`${t.name} (${t.key})`} disabled={!p.note}>
            {t.label}
          </Chip>
        ))}
        <Divider />
        <IconButton icon={CornerDownLeft} label="Insert beat" shortcut="Enter" size="sm" onClick={p.onInsert} />
        <IconButton icon={Delete} label="Delete note / beat" shortcut="Delete" size="sm" onClick={p.onDelete} />
        <div className="ml-auto flex items-center gap-1">
          {p.barMenu}
          <IconButton icon={Keyboard} label="Keyboard shortcuts" shortcut="?" size="sm" onClick={p.onShowShortcuts} />
          <IconButton icon={Grid3x3} label={p.keypadOpen ? 'Hide touch keypad' : 'Show touch keypad'} active={p.keypadOpen} size="sm" onClick={p.onToggleKeypad} />
        </div>
      </div>
      <div className="flex h-6 items-center gap-2 border-t border-ink-800 px-3 text-[11px] text-mist-400" aria-live="polite">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.track.color }} />
        <span className="truncate">{p.status}</span>
        <span className="ml-auto hidden truncate text-mist-500 lg:inline">Type 0–9 for frets · arrows move · Enter inserts a beat</span>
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
  inline,
}: StringStripProps) {
  const byString = new Map<number, TabNote>((beat?.notes ?? []).map((n) => [n.stringIndex, n]));
  return (
    <div className={cx('flex shrink-0 gap-1.5 border-b border-ink-700 bg-ink-900 px-2 py-1.5', inline ? 'flex-row-reverse items-center' : 'flex-col')}>
      <div className="flex shrink-0 items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: track.color }} />
        <span className={cx('min-w-0 truncate text-xs text-mist-300', inline ? 'hidden' : 'flex-1')}>
          Bar {cursor.barIndex + 1} · Beat {cursor.position + 1}
          {!beat && <span className="text-mist-500"> · new</span>}
        </span>
        <select
          aria-label="Tuning"
          value={tuningOptions.includes(track.tuningPreset) ? track.tuningPreset : 'custom'}
          onChange={(e) => onTuningChange(e.target.value)}
          className={cx(selectClass, 'h-9 max-w-40 text-xs')}
        >
          {!tuningOptions.includes(track.tuningPreset) && <option value="custom">{track.tuningPreset}</option>}
          {tuningOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {barMenu}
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
                'flex h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-lg leading-none',
                selected ? 'bg-brand-500/15 ring-2 ring-brand-500' : 'bg-ink-800 ring-1 ring-ink-700',
              )}
            >
              <span className="text-[10px] text-mist-400">{stringName(track, s)}</span>
              <span className={cx('mt-1 font-mono text-sm font-semibold', note || (selected && pendingDigits) ? 'text-zinc-50' : 'text-ink-500')}>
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
  /** Two rows instead of three (wide screens). */
  wide?: boolean;
  rhythm: EditorRhythmState;
  note: TabNote | undefined;
  currentFret: number | null;
  onFret: (fret: number) => void;
  onMove: (dir: 'left' | 'right' | 'up' | 'down') => void;
}

const FRETS = Array.from({ length: 25 }, (_, i) => i);
const FRET_MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);

/** Touch note keypad: fret strip, cursor pad, and rhythm / technique chips. Every target is ≥ 44 px. */
export function NoteKeypad(p: KeypadProps) {
  const [mode, setMode] = useState<'rhythm' | 'technique'>('rhythm');
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (p.currentFret === null) return;
    strip.current?.querySelector<HTMLElement>(`[data-fret="${p.currentFret}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [p.currentFret]);

  const pad = (label: string, onClick: () => void, icon: ReactNode, extra?: string) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink-800 text-zinc-100 ring-1 ring-inset ring-ink-700 active:bg-ink-700', extra)}
    >
      {icon}
    </button>
  );

  const modeRow = (
    <>
      <Segmented
        ariaLabel="Keypad mode"
        size="lg"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'rhythm', label: 'Rhythm' },
          { value: 'technique', label: 'Technique' },
        ]}
      />
      <div className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {mode === 'rhythm' ? (
          <>
            {DURATIONS.map((d) => (
              <Chip key={d} size="lg" active={p.rhythm.duration === d} onClick={() => p.onDuration(d)} title={DURATION_NAMES[d]}>
                {DURATION_LABELS[d]}
              </Chip>
            ))}
            <Chip size="lg" active={p.rhythm.dotted} onClick={p.onDotted} title="Dotted">
              Dot
            </Chip>
            <Chip size="lg" active={p.rhythm.triplet} onClick={p.onTriplet} title="Triplet">
              3
            </Chip>
            <Chip size="lg" active={p.rhythm.isRest} onClick={p.onRest} title="Rest">
              Rest
            </Chip>
          </>
        ) : (
          TECHNIQUES.map((t) => (
            <Chip key={t.flag} size="lg" active={Boolean(p.note?.[t.flag])} onClick={() => p.onFlag(t.flag)} title={t.name} disabled={!p.note}>
              {t.label}
            </Chip>
          ))
        )}
      </div>
    </>
  );

  return (
    <div className={cx('shrink-0 border-t border-ink-700 bg-ink-900 px-2 pt-2 pb-2', p.safeBottom && 'safe-bottom')} data-testid="note-keypad">
      <div className="mx-auto flex max-w-5xl flex-col gap-2">
        <div ref={strip} className="touch-pan no-scrollbar flex gap-1 overflow-x-auto" role="group" aria-label="Fret">
          {FRETS.map((f) => (
            <button
              key={f}
              type="button"
              data-fret={f}
              aria-label={`Fret ${f}`}
              onClick={() => p.onFret(f)}
              className={cx(
                'relative h-11 w-11 shrink-0 rounded-xl font-mono text-[15px] font-semibold',
                p.currentFret === f ? 'bg-brand-500 text-ink-950' : 'bg-ink-800 text-zinc-100 ring-1 ring-inset ring-ink-700 active:bg-ink-700',
              )}
            >
              {f}
              {FRET_MARKERS.has(f) && p.currentFret !== f && <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-mist-500" />}
            </button>
          ))}
        </div>
        <div className={cx('flex items-center gap-1', p.wide ? 'flex-nowrap' : 'flex-wrap')}>
          <div className="flex shrink-0 items-center gap-1">
            {pad('Previous beat', () => p.onMove('left'), <ChevronLeft size={20} />)}
            {pad('String up', () => p.onMove('up'), <ChevronUp size={20} />)}
            {pad('String down', () => p.onMove('down'), <ChevronDown size={20} />)}
            {pad('Next beat', () => p.onMove('right'), <ChevronRight size={20} />)}
          </div>
          {p.wide ? <div className="mx-1 h-8 w-px shrink-0 bg-ink-700" /> : <div className="flex-1" />}
          {p.wide && modeRow}
          <div className={cx('flex shrink-0 items-center gap-1', p.wide && 'ml-1')}>
            {pad('Insert beat', p.onInsert, <CornerDownLeft size={19} />)}
            {pad('Delete', p.onDelete, <Delete size={19} />, 'text-danger-400')}
          </div>
        </div>
        {!p.wide && <div className="flex items-center gap-1.5">{modeRow}</div>}
      </div>
    </div>
  );
}
