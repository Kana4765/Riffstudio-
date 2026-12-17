import { Circle, Lock, Minus, Plus, Search, Tags, Wand2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { KeyboardVoice } from '../../audio/AudioEngine';
import {
  DEFAULT_LOW_OCTAVE,
  DESKTOP_OCTAVES,
  PC_KEYS,
  PHONE_OCTAVES,
  clampLowOctave,
  isBlackKey,
  keyRange,
  keyRole,
  lowCMidi,
  maxLowOctave,
  MIN_LOW_OCTAVE,
  playableNote,
  type RecGrid,
} from '../../utils/keyboardLayout';
import { SCALES, SCALE_IDS, midiName, pitchClassName, rootName, usesFlats, type ScaleId } from '../../utils/musicTheory';
import { IconButton, Segmented, ToolButton, ToolGroup, cx, selectClass } from '../ui';

/** Synth Keyboard settings (saved on the device). */
export interface KeyboardSettings {
  root: number;
  scale: ScaleId;
  lock: boolean;
  labels: boolean;
  voice: KeyboardVoice;
  lowOctave: number;
  grid: RecGrid;
}

export const DEFAULT_KEYBOARD: KeyboardSettings = { root: 4, scale: 'minor', lock: false, labels: false, voice: 'guide', lowOctave: DEFAULT_LOW_OCTAVE, grid: 16 };

export const KEYBOARD_VOICES: readonly { id: KeyboardVoice; label: string }[] = [
  { id: 'guide', label: 'Vocal guide' },
  { id: 'acoustic_grand_piano', label: 'Grand Piano' },
  { id: 'electric_piano_1', label: 'Electric Piano' },
  { id: 'choir_aahs', label: 'Choir' },
  { id: 'pad_2_warm', label: 'Warm Pad' },
];

const KEY_NAMES = Array.from({ length: 12 }, (_, i) => i);

interface KeyboardPanelProps {
  settings: KeyboardSettings;
  onChange: (patch: Partial<KeyboardSettings>) => void;
  /** Starts a held note; returns its handle (or null when nothing plays). */
  onNoteOn: (midi: number) => number | null;
  onNoteOff: (handle: number) => void;
  /** "Detect from selection": runs the Key Finder on the selected bars and applies the key. */
  onDetect: () => void;
  onOpenKeyFinder: () => void;
  recording: boolean;
  onToggleRec: () => void;
  /** Track that receives recorded notes ("Keys (new)" before one exists). */
  recTarget: string;
  /** Text describing the selection ("bars 5–8"). */
  selectionText: string;
  onClose: () => void;
  isMobile: boolean;
  touch: boolean;
}

/**
 * Playable keyboard for sketching vocal lines and melodies over the song: key and scale highlighting, Lock to Key,
 * multi-touch glissando, octave shift, PC-keyboard input and capture into a synth track. Docked under the editor
 * on desktop and slid up above the tab bar on phones (it never covers the transport).
 */
export function KeyboardPanel(p: KeyboardPanelProps) {
  const { settings: s, onChange, isMobile, touch } = p;
  const octaves = isMobile ? PHONE_OCTAVES : DESKTOP_OCTAVES;
  const lowOctave = clampLowOctave(s.lowOctave, octaves);
  const keys = useMemo(() => keyRange(lowOctave, octaves), [lowOctave, octaves]);
  const whites = keys.filter((m) => !isBlackKey(m));
  const flats = usesFlats(s.root, s.scale);
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  const size = touch ? 'lg' : 'md';

  // ---------------------------------------------------------------- notes (pointer, PC keys)
  const voices = useRef(new Map<string, { midi: number; handle: number | null }>());
  // The note callbacks change whenever the parent re-renders; read them through a ref so that a re-render never
  // counts as "the panel closed" and cuts off the notes being held.
  const callbacks = useRef({ on: p.onNoteOn, off: p.onNoteOff });
  callbacks.current = { on: p.onNoteOn, off: p.onNoteOff };
  const refresh = () => setHeld(new Set([...voices.current.values()].map((v) => v.midi)));
  const start = useCallback(
    (key: string, midi: number) => {
      const note = playableNote(midi, s.root, s.scale, s.lock);
      if (note === null) return;
      voices.current.set(key, { midi: note, handle: callbacks.current.on(note) });
      refresh();
    },
    [s.root, s.scale, s.lock],
  );
  const end = useCallback((key: string) => {
    const v = voices.current.get(key);
    if (!v) return;
    if (v.handle !== null) callbacks.current.off(v.handle);
    voices.current.delete(key);
    refresh();
  }, []);
  // Release everything when the panel closes or the range changes.
  useEffect(
    () => () => {
      for (const k of [...voices.current.keys()]) end(k);
    },
    [lowOctave, end],
  );

  const keyAt = (x: number, y: number): number | null => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-midi]');
    return el ? Number(el.dataset.midi) : null;
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const midi = keyAt(e.clientX, e.clientY);
    if (midi !== null) start(`p${e.pointerId}`, midi);
  };
  // Glissando: sliding onto another key releases the old note and plays the new one.
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const key = `p${e.pointerId}`;
    const current = voices.current.get(key);
    if (!current && !(e.buttons & 1)) return;
    const midi = keyAt(e.clientX, e.clientY);
    if (midi === null || midi === current?.midi) return;
    if (current && playableNote(midi, s.root, s.scale, s.lock) === null) return;
    end(key);
    start(key, midi);
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => end(`p${e.pointerId}`);

  // PC keyboard: only while the panel is open and focus isn't in a text field. Captured before the editor's shortcuts.
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const offset = PC_KEYS[e.code];
      if (offset === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      start(`k${e.code}`, lowCMidi(lowOctave) + offset);
    };
    const up = (e: KeyboardEvent) => {
      if (PC_KEYS[e.code] === undefined) return;
      e.stopPropagation();
      end(`k${e.code}`);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [lowOctave, start, end]);

  // ---------------------------------------------------------------- layout
  const whiteW = 100 / whites.length;
  const whiteIndex = (midi: number) => whites.findIndex((w) => w > midi) - 1;
  const label = (midi: number, role: 'root' | 'in' | 'out') => {
    if (s.labels) return midiName(midi, flats);
    return role === 'out' ? '' : pitchClassName(midi, flats);
  };
  const rangeText = `${midiName(keys[0])}–${midiName(keys[keys.length - 1])}`;

  const controls = (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <select
        aria-label="Root note"
        data-testid="kb-root"
        value={s.root}
        onChange={(e) => onChange({ root: Number(e.target.value) })}
        className={cx(selectClass, touch ? 'h-11 w-16' : 'h-8 w-16')}
      >
        {KEY_NAMES.map((pc) => (
          <option key={pc} value={pc}>
            {rootName(pc, s.scale)}
          </option>
        ))}
      </select>
      <select
        aria-label="Scale"
        data-testid="kb-scale"
        value={s.scale}
        onChange={(e) => onChange({ scale: e.target.value as ScaleId })}
        className={cx(selectClass, touch ? 'h-11 w-40' : 'h-8 w-40')}
      >
        {SCALE_IDS.map((id) => (
          <option key={id} value={id}>
            {SCALES[id].label}
          </option>
        ))}
      </select>
      <IconButton icon={Wand2} label={`Detect from selection (${p.selectionText})`} showLabel={!isMobile} variant="secondary" size={size} onClick={p.onDetect} testId="kb-detect" />
      <IconButton icon={Search} label="Key Finder" size={size} onClick={p.onOpenKeyFinder} testId="kb-keyfinder" />
      <span className={cx('h-5 w-px shrink-0 bg-line', isMobile && 'hidden')} aria-hidden />
      <select
        aria-label="Keyboard sound"
        data-testid="kb-voice"
        value={s.voice}
        onChange={(e) => onChange({ voice: e.target.value as KeyboardVoice })}
        className={cx(selectClass, touch ? 'h-11 w-36' : 'h-8 w-36')}
      >
        {KEYBOARD_VOICES.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </select>
      <ToolGroup label="Keyboard options">
        <ToolButton size={size} active={s.lock} onClick={() => onChange({ lock: !s.lock })} title="Lock to Key: only notes in the key play" testId="kb-lock">
          <Lock size={14} /> Lock
        </ToolButton>
        <ToolButton size={size} active={s.labels} onClick={() => onChange({ labels: !s.labels })} title="Key labels (C3, D3 …)" testId="kb-labels">
          <Tags size={14} /> Labels
        </ToolButton>
      </ToolGroup>
      <div className="flex items-center gap-1" role="group" aria-label="Octave">
        <IconButton icon={Minus} label="Octave down" variant="secondary" size="lg" disabled={lowOctave <= MIN_LOW_OCTAVE} onClick={() => onChange({ lowOctave: lowOctave - 1 })} testId="kb-oct-down" />
        <span className="digits w-14 text-center text-xs text-mist-300" data-testid="kb-range">
          {rangeText}
        </span>
        <IconButton icon={Plus} label="Octave up" variant="secondary" size="lg" disabled={lowOctave >= maxLowOctave(octaves)} onClick={() => onChange({ lowOctave: lowOctave + 1 })} testId="kb-oct-up" />
      </div>
      <div className="flex items-center gap-1.5">
        <IconButton icon={Circle} label={isMobile ? (p.recording ? 'Stop rec' : 'Rec') : p.recording ? 'Stop recording' : `Record into ${p.recTarget}`} active={p.recording} tone="danger" variant="secondary" size={size} showLabel onClick={p.onToggleRec} testId="kb-rec" />
        <Segmented<RecGrid>
          ariaLabel="Recording grid"
          size={touch ? 'lg' : 'sm'}
          value={s.grid}
          onChange={(grid) => onChange({ grid })}
          options={[
            { value: 8, label: '1/8' },
            { value: 16, label: '1/16' },
          ]}
        />
      </div>
      {!isMobile && (
        <div className="ml-auto flex items-center">
          <IconButton icon={X} label="Close keyboard" size="sm" onClick={p.onClose} testId="kb-close" />
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label="Synth keyboard"
      data-testid="keyboard-panel"
      data-no-drag
      className={cx('hi kb-slide relative z-10 flex shrink-0 flex-col gap-2 border-t border-line-strong bg-ink-900 px-2 pt-2', isMobile ? 'pb-2' : 'pb-2.5')}
    >
      <div className="flex items-center gap-2">
        <span className="micro text-mist-300">Keyboard</span>
        <span className="truncate text-[11px] text-mist-500">
          {p.recording ? `Recording into ${p.recTarget} · ${s.grid === 8 ? 'eighths' : 'sixteenths'}` : isMobile ? 'Slide across keys for a glissando' : 'Play with the mouse, touch or Z–M / Q–I'}
        </span>
        {isMobile && (
          <div className="ml-auto">
            <IconButton icon={X} label="Close keyboard" size="lg" onClick={p.onClose} testId="kb-close" />
          </div>
        )}
      </div>
      {controls}
      <div
        className={cx('relative w-full touch-none select-none', isMobile ? 'h-36' : 'h-32')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        data-testid="kb-keys"
      >
        <div className="absolute inset-0 flex">
          {whites.map((midi) => {
            const role = keyRole(midi, s.root, s.scale);
            const down = held.has(midi);
            const locked = s.lock && role === 'out';
            return (
              <div
                key={midi}
                data-midi={midi}
                data-role={role}
                data-held={down || undefined}
                aria-label={midiName(midi, flats)}
                className={cx(
                  'relative flex h-full flex-1 items-end justify-center overflow-hidden rounded-b-sm border-r border-line bg-key-white pb-1.5 first:rounded-bl-sm',
                  locked && 'cursor-not-allowed',
                )}
              >
                <span
                  className={cx(
                    'pointer-events-none absolute inset-0',
                    down ? 'bg-go-500/70' : role === 'root' ? 'bg-brand-500' : role === 'in' ? 'bg-brand-500/[0.16]' : locked ? 'bg-key-black/30' : 'bg-key-black/[0.08]',
                  )}
                  aria-hidden
                />
                <span
                  className={cx(
                    'pointer-events-none relative text-[10px] leading-none',
                    role === 'root' && !down ? 'font-bold text-on-brand' : role === 'out' ? 'text-key-black/50' : 'font-medium text-key-black',
                  )}
                >
                  {label(midi, role)}
                </span>
              </div>
            );
          })}
        </div>
        {keys.filter(isBlackKey).map((midi) => {
          const role = keyRole(midi, s.root, s.scale);
          const down = held.has(midi);
          const locked = s.lock && role === 'out';
          const left = (whiteIndex(midi) + 1) * whiteW - whiteW * 0.31;
          return (
            <div
              key={midi}
              data-midi={midi}
              data-role={role}
              data-held={down || undefined}
              aria-label={midiName(midi, flats)}
              className={cx('absolute top-0 flex h-[60%] items-end justify-center overflow-hidden rounded-b-sm bg-key-black pb-1 ring-1 ring-line', locked && 'cursor-not-allowed')}
              style={{ left: `${left}%`, width: `${whiteW * 0.62}%` }}
            >
              <span
                className={cx(
                  'pointer-events-none absolute inset-0',
                  down ? 'bg-go-500/80' : role === 'root' ? 'bg-brand-500' : role === 'in' ? 'bg-brand-500/45' : locked ? 'bg-key-white/[0.04]' : '',
                )}
                aria-hidden
              />
              <span className={cx('pointer-events-none relative text-[9px] leading-none', role === 'root' ? 'font-bold text-on-brand' : role === 'out' ? 'text-key-white/40' : 'text-key-white')}>
                {label(midi, role)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
