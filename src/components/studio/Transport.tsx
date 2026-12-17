import { Hand, Minus, Pause, Play, Plus, Repeat, SkipBack, Square, Timer, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TransportState } from '../../audio/AudioEngine';
import { usePlayheadSelector, type PlayheadPosition } from '../../state/playhead';
import { MAX_BPM, MAX_NUMERATOR, MIN_BPM, clampBpm, type Song } from '../../types/song';
import { rampSteps } from '../../utils/songOps';
import { getBarTempo } from '../../utils/timing';
import { Button, Divider, Hint, NumberField, Popover, Segmented, cx } from '../ui';

// ------------------------------------------------------------------------------------------------ transport

interface TransportProps {
  transport: TransportState;
  loop: boolean;
  metronome: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onToStart: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  size?: 'md' | 'lg';
  /** Hide loop/metronome (they live elsewhere on small phones). */
  compact?: boolean;
}

/** One key of the transport strip: flat, rectangular, lit amber when it is a toggle that is on. */
function TransportKey({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  shortcut,
  size,
  testId,
}: {
  icon: LucideIcon;
  testId?: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
  size: 'md' | 'lg';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      data-testid={testId}
      className={cx(
        'flex shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        size === 'lg' ? 'h-11 w-11' : 'h-9 w-10',
        active ? 'bg-brand-500/[0.14] text-brand-400 shadow-[inset_0_-2px_0_var(--color-brand-500)]' : 'text-mist-300 hover:bg-white/[0.05] hover:text-zinc-50 active:bg-white/[0.08]',
      )}
    >
      <Icon size={size === 'lg' ? 18 : 16} strokeWidth={2} />
    </button>
  );
}

/** Hardware transport: one housing, rectangular keys, green Play while running. */
export function Transport({ transport, loop, metronome, onPlayPause, onStop, onToStart, onToggleLoop, onToggleMetronome, size = 'md', compact }: TransportProps) {
  const playing = transport === 'playing';
  const iconSize = size === 'lg' ? 18 : 16;
  return (
    <div className="hi flex shrink-0 items-stretch divide-x divide-line overflow-hidden rounded-md border border-line bg-ink-850" role="group" aria-label="Transport">
      <TransportKey icon={SkipBack} label="Go to start" onClick={onToStart} size={size} shortcut="Home" testId="to-start" />
      <button
        type="button"
        onClick={onPlayPause}
        title={playing ? 'Pause (Space)' : 'Play (Space)'}
        aria-label={playing ? 'Pause' : 'Play'}
        aria-pressed={playing}
        data-testid="play"
        className={cx(
          'flex shrink-0 items-center justify-center transition-colors',
          size === 'lg' ? 'h-11 w-14' : 'h-9 w-12',
          playing ? 'bg-go-500/15 text-go-400 shadow-[inset_0_-2px_0_var(--color-go-500)]' : 'text-zinc-50 hover:bg-white/[0.06] active:bg-white/[0.1]',
        )}
      >
        {playing ? <Pause size={iconSize} fill="currentColor" strokeWidth={0} /> : <Play size={iconSize} fill="currentColor" strokeWidth={0} />}
      </button>
      <TransportKey icon={Square} label={transport === 'stopped' ? 'Stop: back to bar 1' : 'Stop'} onClick={onStop} size={size} testId="stop" />
      {!compact && (
        <>
          <TransportKey icon={Repeat} label="Loop selected bar" onClick={onToggleLoop} active={loop} size={size} shortcut="C" />
          <TransportKey icon={Timer} label="Metronome" onClick={onToggleMetronome} active={metronome} size={size} shortcut="K" />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ LCD

const selectBar = (p: PlayheadPosition | null) => (p ? p.barIndex : -1);
const selectBeat = (p: PlayheadPosition | null) => (p ? Math.floor(p.tickInBar / 480) : -1);

function Position({ selectedBar, compact }: { selectedBar: number; compact?: boolean }) {
  const playBar = usePlayheadSelector(selectBar);
  const playBeat = usePlayheadSelector(selectBeat);
  const bar = playBar >= 0 ? playBar : selectedBar;
  return (
    <span className={cx('digits font-semibold', compact ? 'text-sm' : 'text-[15px]', playBar >= 0 ? 'text-go-400' : 'text-zinc-50')} aria-label="Position (bar.beat)">
      {bar + 1}.{playBeat >= 0 ? playBeat + 1 : 1}
    </span>
  );
}

interface LcdProps {
  song: Song;
  selectedBar: number;
  speed: number;
  onBpmChange: (bpm: number) => void;
  onSpeedChange: (speed: number) => void;
  onTimeSignature: (numerator: number, denominator: number) => void;
  /** Tempo changes for the selected bars (shown under the song tempo). */
  tempoChange?: ReactNode;
  /** Smaller variant for phones. */
  compact?: boolean;
}

/** Caption above an LCD value. */
function LcdCaption({ children }: { children: string }) {
  return <span className="mb-1 text-[9px] leading-none font-semibold tracking-[0.12em] text-mist-500 uppercase">{children}</span>;
}

/**
 * Recessed "dark glass" readout: position, tempo, meter and practice speed in one housing, monospaced tabular digits
 * so nothing jitters while playing. Tempo, meter and speed open their editors.
 */
export function Lcd({ song, selectedBar, speed, onBpmChange, onSpeedChange, onTimeSignature, tempoChange, compact }: LcdProps) {
  const [tempoAnchor, setTempoAnchor] = useState<'bpm' | 'speed' | null>(null);
  const [sigOpen, setSigOpen] = useState(false);
  const tempoRef = useRef<HTMLButtonElement>(null);
  const speedRef = useRef<HTMLButtonElement>(null);
  const sigRef = useRef<HTMLButtonElement>(null);
  const bar = song.bars[selectedBar] ?? song.bars[0];
  const tempo = getBarTempo(song, selectedBar);
  const slowed = speed < 1;
  const cell = cx('flex h-full flex-col items-center justify-center leading-none', compact ? 'px-2' : 'px-3');
  const button = cx(cell, 'transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]');
  const value = cx('digits font-semibold', compact ? 'text-sm' : 'text-[15px]');
  const toggleTempo = (from: 'bpm' | 'speed') => setTempoAnchor((a) => (a === from ? null : from));
  return (
    <div
      className="well flex h-10 shrink-0 items-stretch divide-x divide-line overflow-hidden rounded-md ring-1 ring-inset ring-line"
      data-testid="lcd"
    >
      <div className={cx(cell, compact ? 'min-w-12' : 'min-w-16')}>
        <LcdCaption>Bar</LcdCaption>
        <Position selectedBar={selectedBar} compact={compact} />
      </div>
      <button
        ref={tempoRef}
        type="button"
        onClick={() => toggleTempo('bpm')}
        aria-haspopup="dialog"
        aria-expanded={tempoAnchor === 'bpm'}
        data-testid="tempo-button"
        title="Tempo and practice speed"
        className={button}
      >
        <LcdCaption>BPM</LcdCaption>
        <span className={cx(value, 'text-zinc-50')}>{Math.round(tempo)}</span>
      </button>
      <button
        ref={sigRef}
        type="button"
        onClick={() => setSigOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={sigOpen}
        data-testid="meter-button"
        title={`Time signature of bar ${selectedBar + 1}`}
        className={button}
      >
        <LcdCaption>Sig</LcdCaption>
        <span className={cx(value, 'text-zinc-50')}>
          {bar.numerator}/{bar.denominator}
        </span>
      </button>
      {(!compact || slowed) && (
        <button
          ref={speedRef}
          type="button"
          onClick={() => toggleTempo('speed')}
          aria-haspopup="dialog"
          aria-expanded={tempoAnchor === 'speed'}
          data-testid="speed-button"
          title="Practice speed"
          className={button}
        >
          <LcdCaption>Speed</LcdCaption>
          <span className={cx(value, slowed ? 'text-brand-400' : 'text-zinc-50')}>{Math.round(speed * 100)}%</span>
        </button>
      )}
      <Popover
        open={tempoAnchor !== null}
        anchorRef={tempoAnchor === 'speed' ? speedRef : tempoRef}
        onClose={() => setTempoAnchor(null)}
        title="Tempo"
        align="center"
        width={320}
      >
        <TempoPanel bpm={song.bpm} speed={speed} onBpmChange={onBpmChange} onSpeedChange={onSpeedChange}>
          {tempoAnchor === 'bpm' && tempoChange}
        </TempoPanel>
      </Popover>
      <Popover open={sigOpen} anchorRef={sigRef} onClose={() => setSigOpen(false)} title={`Time signature · bar ${selectedBar + 1}`} align="center" width={300}>
        <TimeSignaturePanel numerator={bar.numerator} denominator={bar.denominator} barNumber={selectedBar + 1} onChange={onTimeSignature} />
      </Popover>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ tempo

const TAP_RESET_MS = 2000;
const TAP_WINDOW = 4;

interface TempoPanelProps {
  bpm: number;
  speed: number;
  onBpmChange: (bpm: number) => void;
  onSpeedChange: (speed: number) => void;
  /** Extra section between the song tempo and the practice speed (tempo changes). */
  children?: ReactNode;
}

/**
 * Song tempo with a free-form draft while typing (so "1" on the way to "140" is never clamped; it is clamped to
 * 30–300 on Enter or blur), ±1/±5 steps, tap tempo and the practice-speed slider.
 */
export function TempoPanel({ bpm, speed, onBpmChange, onSpeedChange, children }: TempoPanelProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const taps = useRef<number[]>([]);
  const [tapFlash, setTapFlash] = useState(false);
  const setDraftBoth = (v: string | null) => {
    draftRef.current = v;
    setDraft(v);
  };
  const commit = () => {
    const v = draftRef.current;
    setDraftBoth(null);
    if (v === null) return;
    const parsed = Number.parseInt(v, 10);
    if (Number.isFinite(parsed)) onBpmChange(clampBpm(parsed));
  };
  const step = (d: number) => {
    setDraftBoth(null);
    onBpmChange(clampBpm(bpm + d));
  };
  const tap = () => {
    const now = performance.now();
    const list = taps.current;
    if (list.length > 0 && now - list[list.length - 1] > TAP_RESET_MS) list.length = 0;
    list.push(now);
    if (list.length > TAP_WINDOW) list.splice(0, list.length - TAP_WINDOW);
    setTapFlash(true);
    window.setTimeout(() => setTapFlash(false), 90);
    if (list.length >= 2) {
      const avg = (list[list.length - 1] - list[0]) / (list.length - 1);
      if (avg > 0) onBpmChange(clampBpm(60000 / avg));
    }
  };
  const stepBtn = (d: number) => (
    <button
      type="button"
      onClick={() => step(d)}
      disabled={(d < 0 && bpm <= MIN_BPM) || (d > 0 && bpm >= MAX_BPM)}
      aria-label={`${d > 0 ? 'Increase' : 'Decrease'} tempo by ${Math.abs(d)}`}
      className="hi digits flex h-11 min-w-11 items-center justify-center rounded-md bg-ink-850 text-sm text-zinc-200 ring-1 ring-inset ring-line hover:bg-ink-800 active:bg-ink-750 disabled:opacity-35"
    >
      {Math.abs(d) === 1 ? d > 0 ? <Plus size={16} /> : <Minus size={16} /> : d > 0 ? `+${d}` : d}
    </button>
  );
  return (
    <div className="flex flex-col gap-4 p-2">
      <div>
        <div className="micro mb-2 text-mist-500">Song tempo</div>
        <div className="flex items-center gap-1.5">
          {stepBtn(-5)}
          {stepBtn(-1)}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Tempo (BPM)"
            data-testid="bpm-input"
            title={`${MIN_BPM}–${MAX_BPM} BPM · Enter to apply · Esc to cancel`}
            value={draft ?? String(Math.round(bpm))}
            onFocus={(e) => {
              setDraftBoth(String(Math.round(bpm)));
              e.target.select();
            }}
            onChange={(e) => setDraftBoth(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftBoth(null);
                e.currentTarget.blur();
              }
            }}
            className="well digits h-11 w-full min-w-0 flex-1 rounded-md text-center text-xl font-semibold text-zinc-50 ring-1 ring-inset ring-line outline-none focus:ring-brand-500"
          />
          {stepBtn(1)}
          {stepBtn(5)}
        </div>
        <button
          type="button"
          onClick={tap}
          aria-label="Tap tempo"
          title="Tap at least twice; averages the last 4 taps"
          className={cx(
            'hi mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-md text-sm font-medium ring-1 ring-inset transition-colors',
            tapFlash ? 'bg-brand-500 text-on-brand ring-brand-500' : 'bg-ink-850 text-zinc-100 ring-line hover:bg-ink-800',
          )}
        >
          <Hand size={16} /> Tap tempo
        </button>
      </div>
      {children}
      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="micro text-mist-500">Practice speed</span>
          <span className="digits text-xs text-zinc-200">{Math.round(speed * 100)}%</span>
        </div>
        <input
          type="range"
          min={50}
          max={100}
          step={5}
          value={Math.round(speed * 100)}
          aria-label="Practice speed"
          onChange={(e) => onSpeedChange(Number(e.target.value) / 100)}
          className="w-full"
        />
        <p className="mt-1 text-xs text-mist-500">Slows playback down without changing the song.</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ tempo changes

interface TempoChangePanelProps {
  song: Pick<Song, 'bpm' | 'bars'>;
  /** Selected bars (inclusive). */
  range: { start: number; end: number };
  onSetFrom: (barIndex: number, bpm: number) => void;
  onClear: (barIndex: number) => void;
  onRamp: (fromBpm: number, toBpm: number) => void;
  /** 44px controls on phones and tablets. */
  touch?: boolean;
  /** Hairline above the panel (when it follows the song tempo). */
  divider?: boolean;
}

/**
 * Tempo from the selected bar onwards, and a per-bar stepped ramp (accelerando / ritardando) across a multi-bar
 * selection. Used in the tempo popover and the bar menu.
 */
export function TempoChangePanel({ song, range, onSetFrom, onClear, onRamp, touch, divider = true }: TempoChangePanelProps) {
  const { start, end } = range;
  const current = getBarTempo(song, start);
  const multi = end > start;
  const [bpm, setBpm] = useState(current);
  const [rampFrom, setRampFrom] = useState(current);
  const [rampTo, setRampTo] = useState(() => clampBpm(current + 20));
  useEffect(() => {
    setBpm(current);
    setRampFrom(current);
    setRampTo(clampBpm(current + 20));
  }, [start, end, current]);
  const size = touch ? 'lg' : 'md';
  const hasChange = start > 0 && song.bars[start]?.tempoOverride !== undefined;
  const steps = rampSteps(start, end, rampFrom, rampTo);
  const preview = steps.length > 4 ? `${steps.slice(0, 3).join(' → ')} → … → ${steps[steps.length - 1]}` : steps.join(' → ');
  return (
    <div className="flex flex-col gap-3" data-testid="tempo-change">
      {divider && <Divider vertical={false} />}
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="micro text-mist-500">{start === 0 ? 'Tempo from the start' : `Tempo from bar ${start + 1}`}</span>
          <span className="digits text-[11px] text-mist-400">now {current}</span>
        </div>
        <NumberField value={bpm} min={MIN_BPM} max={MAX_BPM} onChange={setBpm} label="Tempo from this bar (BPM)" steps={[1, 5]} size={size} testId="tempo-from-field" />
        <div className="mt-2 flex gap-1.5">
          <Button variant="primary" size={size} className="flex-1" testId="tempo-set-from" disabled={bpm === current && !hasChange} onClick={() => onSetFrom(start, bpm)}>
            {start === 0 ? 'Set song tempo' : `Set from bar ${start + 1}`}
          </Button>
          {hasChange && (
            <Button size={size} testId="tempo-clear" onClick={() => onClear(start)}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {multi && (
        <div>
          <div className="micro mb-2 text-mist-500">
            Ramp · bars {start + 1}–{end + 1}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-[11px] text-mist-400">Bar {start + 1}</div>
              <NumberField value={rampFrom} min={MIN_BPM} max={MAX_BPM} onChange={setRampFrom} label="Ramp start tempo (BPM)" size={size} testId="ramp-from" />
            </div>
            <div>
              <div className="mb-1 text-[11px] text-mist-400">Bar {end + 1}</div>
              <NumberField value={rampTo} min={MIN_BPM} max={MAX_BPM} onChange={setRampTo} label="Ramp end tempo (BPM)" size={size} testId="ramp-to" />
            </div>
          </div>
          <Hint className="digits mt-1.5">{preview}</Hint>
          <Button size={size} className="mt-2 w-full" testId="tempo-ramp" onClick={() => onRamp(rampFrom, rampTo)}>
            Ramp across {end - start + 1} bars
          </Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ time signature

const PRESETS: readonly [number, number][] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [5, 4],
  [6, 8],
  [7, 8],
  [9, 8],
  [12, 8],
];

interface TimeSignaturePanelProps {
  numerator: number;
  denominator: number;
  barNumber: number;
  /** Overrides "bar N" in the footnote (e.g. "bars 3–6"). */
  barLabel?: string;
  onChange: (numerator: number, denominator: number) => void;
}

export function TimeSignaturePanel({ numerator, denominator, barNumber, barLabel, onChange }: TimeSignaturePanelProps) {
  return (
    <div className="flex flex-col gap-4 p-2">
      <div className="grid grid-cols-4 gap-1.5">
        {PRESETS.map(([n, d]) => (
          <button
            key={`${n}/${d}`}
            type="button"
            onClick={() => onChange(n, d)}
            className={cx(
              'digits h-11 rounded-md text-sm font-semibold ring-1 ring-inset transition-colors',
              n === numerator && d === denominator
                ? 'bg-brand-500/[0.14] text-brand-300 ring-brand-500/70'
                : 'hi bg-ink-850 text-zinc-100 ring-line hover:bg-ink-800',
            )}
          >
            {n}/{d}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <div className="micro mb-1.5 text-mist-500">Beats</div>
          <div className="flex items-center gap-1.5">
            <Button size="lg" className="w-11 px-0" aria-label="Fewer beats" disabled={numerator <= 1} onClick={() => onChange(numerator - 1, denominator)} icon={Minus} />
            <span className="digits w-8 text-center text-lg font-semibold text-zinc-50">{numerator}</span>
            <Button
              size="lg"
              className="w-11 px-0"
              aria-label="More beats"
              disabled={numerator >= MAX_NUMERATOR}
              onClick={() => onChange(numerator + 1, denominator)}
              icon={Plus}
            />
          </div>
        </div>
        <div>
          <div className="micro mb-1.5 text-mist-500">Beat value</div>
          <Segmented
            ariaLabel="Beat value"
            size="lg"
            value={denominator}
            onChange={(d) => onChange(numerator, d)}
            options={[2, 4, 8, 16].map((d) => ({ value: d, label: String(d) }))}
          />
        </div>
      </div>
      <p className="text-xs text-mist-500">Applies to {barLabel ?? `bar ${barNumber}`}. New bars copy the meter of the bar before them.</p>
    </div>
  );
}
