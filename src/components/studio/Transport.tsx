import { Hand, Minus, Pause, Play, Plus, Repeat, SkipBack, Square, Timer } from 'lucide-react';
import { useRef, useState } from 'react';
import type { TransportState } from '../../audio/AudioEngine';
import { usePlayheadSelector, type PlayheadPosition } from '../../state/playhead';
import { MAX_BPM, MAX_NUMERATOR, MIN_BPM, clampBpm, type Song } from '../../types/song';
import { getBarTempo } from '../../utils/timing';
import { Button, IconButton, Popover, Segmented, cx } from '../ui';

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

export function Transport({ transport, loop, metronome, onPlayPause, onStop, onToStart, onToggleLoop, onToggleMetronome, size = 'md', compact }: TransportProps) {
  const playing = transport === 'playing';
  return (
    <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Transport">
      <IconButton icon={SkipBack} label="Go to start" onClick={onToStart} size={size} shortcut="Home" />
      <button
        type="button"
        onClick={onPlayPause}
        title={playing ? 'Pause (Space)' : 'Play (Space)'}
        aria-label={playing ? 'Pause' : 'Play'}
        aria-pressed={playing}
        data-testid="play"
        className={cx(
          'inline-flex shrink-0 items-center justify-center rounded-full transition-colors',
          size === 'lg' ? 'h-11 w-11' : 'h-9 w-9',
          playing ? 'bg-go-500 text-ink-950 hover:bg-go-400' : 'bg-zinc-100 text-ink-950 hover:bg-white',
        )}
      >
        {playing ? <Pause size={size === 'lg' ? 20 : 17} fill="currentColor" /> : <Play size={size === 'lg' ? 20 : 17} fill="currentColor" className="ml-0.5" />}
      </button>
      <IconButton icon={Square} label="Stop" onClick={onStop} disabled={transport === 'stopped'} size={size} />
      {!compact && (
        <>
          <IconButton icon={Repeat} label="Loop selected bar" onClick={onToggleLoop} active={loop} size={size} shortcut="C" />
          <IconButton icon={Timer} label="Metronome" onClick={onToggleMetronome} active={metronome} size={size} shortcut="K" />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ LCD

const selectBar = (p: PlayheadPosition | null) => (p ? p.barIndex : -1);
const selectBeat = (p: PlayheadPosition | null) => (p ? Math.floor(p.tickInBar / 480) : -1);

function Position({ selectedBar }: { selectedBar: number }) {
  const playBar = usePlayheadSelector(selectBar);
  const playBeat = usePlayheadSelector(selectBeat);
  const bar = playBar >= 0 ? playBar : selectedBar;
  return (
    <span className={cx('font-mono text-[15px] font-semibold tabular-nums', playBar >= 0 ? 'text-go-400' : 'text-zinc-50')} aria-label="Position (bar.beat)">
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
  /** Smaller variant for phones. */
  compact?: boolean;
}

/** DAW-style display: position · tempo · time signature. Tempo and meter open editors. */
export function Lcd({ song, selectedBar, speed, onBpmChange, onSpeedChange, onTimeSignature, compact }: LcdProps) {
  const [tempoOpen, setTempoOpen] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const tempoRef = useRef<HTMLButtonElement>(null);
  const sigRef = useRef<HTMLButtonElement>(null);
  const bar = song.bars[selectedBar] ?? song.bars[0];
  const tempo = getBarTempo(song, selectedBar);
  const cell = 'flex h-full flex-col items-center justify-center px-3 leading-none';
  return (
    <div className={cx('flex shrink-0 items-stretch overflow-hidden rounded-lg bg-ink-950 ring-1 ring-inset ring-ink-700', compact ? 'h-10' : 'h-11')}>
      <div className={cx(cell, 'min-w-14')}>
        <Position selectedBar={selectedBar} />
        {!compact && <span className="mt-1 text-[10px] text-mist-500">Bar</span>}
      </div>
      <button
        ref={tempoRef}
        type="button"
        onClick={() => setTempoOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={tempoOpen}
        data-testid="tempo-button"
        title="Tempo and practice speed"
        className={cx(cell, 'border-l border-ink-700 hover:bg-ink-800')}
      >
        <span className="font-mono text-[15px] font-semibold text-zinc-50 tabular-nums">
          {Math.round(tempo)}
          {speed < 1 && <span className="ml-1 text-[11px] text-brand-400">×{Math.round(speed * 100)}%</span>}
        </span>
        {!compact && <span className="mt-1 text-[10px] text-mist-500">BPM</span>}
      </button>
      <button
        ref={sigRef}
        type="button"
        onClick={() => setSigOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={sigOpen}
        title={`Time signature of bar ${selectedBar + 1}`}
        className={cx(cell, 'border-l border-ink-700 hover:bg-ink-800')}
      >
        <span className="font-mono text-[15px] font-semibold text-zinc-50 tabular-nums">
          {bar.numerator}/{bar.denominator}
        </span>
        {!compact && <span className="mt-1 text-[10px] text-mist-500">Bar {selectedBar + 1}</span>}
      </button>
      <Popover open={tempoOpen} anchorRef={tempoRef} onClose={() => setTempoOpen(false)} title="Tempo" align="center" width={300}>
        <TempoPanel bpm={song.bpm} speed={speed} onBpmChange={onBpmChange} onSpeedChange={onSpeedChange} />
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
}

/**
 * Song tempo with a free-form draft while typing (so "1" on the way to "140" is never clamped; it is clamped to
 * 30–300 on Enter or blur), ±1/±5 steps, tap tempo and the practice-speed slider.
 */
export function TempoPanel({ bpm, speed, onBpmChange, onSpeedChange }: TempoPanelProps) {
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
      className="flex h-11 min-w-11 items-center justify-center rounded-lg bg-ink-800 font-mono text-sm text-zinc-200 ring-1 ring-inset ring-ink-700 hover:bg-ink-750 disabled:opacity-35"
    >
      {Math.abs(d) === 1 ? d > 0 ? <Plus size={16} /> : <Minus size={16} /> : d > 0 ? `+${d}` : d}
    </button>
  );
  return (
    <div className="flex flex-col gap-4 p-2">
      <div>
        <div className="mb-2 text-xs font-medium text-mist-400">Song tempo</div>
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
            className="h-11 w-full min-w-0 flex-1 rounded-lg bg-ink-950 text-center font-mono text-xl font-semibold text-zinc-50 ring-1 ring-inset ring-ink-700 outline-none focus:ring-2 focus:ring-brand-500"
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
            'mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium ring-1 ring-inset transition-colors',
            tapFlash ? 'bg-brand-500 text-ink-950 ring-brand-500' : 'bg-ink-800 text-zinc-100 ring-ink-700 hover:bg-ink-750',
          )}
        >
          <Hand size={16} /> Tap tempo
        </button>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between text-xs font-medium text-mist-400">
          <span>Practice speed</span>
          <span className="font-mono text-zinc-200">{Math.round(speed * 100)}%</span>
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
              'h-11 rounded-lg font-mono text-sm font-semibold ring-1 ring-inset',
              n === numerator && d === denominator ? 'bg-brand-500 text-ink-950 ring-brand-500' : 'bg-ink-800 text-zinc-100 ring-ink-700 hover:bg-ink-750',
            )}
          >
            {n}/{d}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <div className="mb-1.5 text-xs font-medium text-mist-400">Beats</div>
          <div className="flex items-center gap-1.5">
            <Button size="lg" className="w-11 px-0" aria-label="Fewer beats" disabled={numerator <= 1} onClick={() => onChange(numerator - 1, denominator)} icon={Minus} />
            <span className="w-8 text-center font-mono text-lg font-semibold text-zinc-50 tabular-nums">{numerator}</span>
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
          <div className="mb-1.5 text-xs font-medium text-mist-400">Beat value</div>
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
