import { Check, CheckCircle2, Library, Loader2, Play, TriangleAlert, Volume2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { DRUM_KITS, builtInKitLabel, type DrumKitStatus } from '../../audio/DrumSampler';
import { CUSTOM_PRESET, FX_PRESET_NAMES } from '../../constants/presets';
import { KIT_PIECE_NOTES, type CustomKitSummary } from '../../services/drumKitStorage';
import { isBuiltInKit, type BuiltInDrumKitId, type DistortionSettings, type DrumTrack, type FxChainSettings, type OverdriveSettings, type PitchedTrack } from '../../types/song';
import { instrumentsFor, trackSound, type GmInstrumentId } from '../../audio/gmInstruments';
import type { TrackSound } from '../../types/song';
import { Button, FieldLabel, Hint, Knob, Segmented, cx, selectClass } from '../ui';

// ------------------------------------------------------------------------------------------------ pedalboard

interface PedalboardProps {
  track: PitchedTrack;
  onChange: (fx: FxChainSettings, coalesceKey?: string) => void;
  onPreset: (preset: string) => void;
  onTest: () => void;
  /** Sound engine / sampled instrument of the track. */
  onSound: (sound: Partial<TrackSound>) => void;
  /** Load state of the track's sampled instrument. */
  instrumentStatus: 'idle' | 'loading' | 'ready' | 'unavailable';
  compact?: boolean;
}

/** Pedal paint, from the matte console palette (ochre overdrive, rust distortion). */
const PEDAL_COLORS = { overdrive: '#b88946', distortion: '#b85643' } as const;

function Pedal({
  name,
  color,
  enabled,
  onToggle,
  children,
}: {
  name: string;
  color: string;
  enabled: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${name} pedal`}
      className={cx('flex min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-ink-900 transition-colors', enabled ? 'border-line-strong' : 'border-line')}
    >
      {/* Enclosure paint strip and name plate. */}
      <span className="h-1 w-full shrink-0" style={{ backgroundColor: color, opacity: enabled ? 1 : 0.35 }} aria-hidden />
      <header className="hi flex items-center gap-2 border-b border-line bg-ink-850 px-3 py-2">
        <span className={cx('h-2 w-2 rounded-full ring-1 ring-black/60', enabled ? 'bg-led-on' : 'bg-led-off')} aria-hidden />
        <h3 className="micro" style={{ color: enabled ? color : 'var(--color-mist-400)' }}>
          {name}
        </h3>
        <span className="micro ml-auto text-mist-500">{enabled ? 'On' : 'Bypass'}</span>
      </header>
      <div className="flex flex-1 items-start justify-around gap-2 px-3 py-3">{children}</div>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={enabled}
        title={enabled ? `Bypass ${name}` : `Turn ${name} on`}
        className="hi mx-3 mb-3 flex h-11 items-center justify-center gap-2 rounded-md bg-ink-850 text-[13px] font-semibold ring-1 ring-inset ring-line hover:bg-ink-800 active:bg-ink-750"
      >
        <span className={cx('h-2.5 w-5 rounded-[2px] ring-1 ring-black/60', enabled ? 'bg-brand-500' : 'bg-ink-700')} />
        <span className={enabled ? 'text-zinc-50' : 'text-mist-400'}>{enabled ? 'On' : 'Bypassed'}</span>
      </button>
    </section>
  );
}

/** Sampled GM instrument or classic synth, and which instrument (the FX pedals apply to both). */
function InstrumentPicker({ track, onSound, status, compact }: { track: PitchedTrack; onSound: (s: Partial<TrackSound>) => void; status: PedalboardProps['instrumentStatus']; compact?: boolean }) {
  const sound = trackSound(track);
  const sampled = sound.engine === 'sampled';
  const size = compact ? 'lg' : 'md';
  const note =
    !sampled
      ? track.instrumentType === 'synth'
        ? 'Classic synth: detuned saw and triangle keys.'
        : 'Classic synth: Karplus-Strong strings, the tightest for palm-muted chugs.'
      : status === 'unavailable'
        ? 'These samples aren’t available in this build, so the classic synth plays instead.'
        : status === 'loading'
          ? 'Loading samples…'
          : track.instrumentType === 'electric-guitar' && sound.instrument === 'electric_guitar_clean'
            ? 'FluidR3 General MIDI samples. Palm-muted notes use the muted-guitar samples; the pedals below drive it like an amp.'
            : 'FluidR3 General MIDI samples, through the pedals below.';
  return (
    <div className="flex flex-col gap-2" data-testid="instrument-picker">
      <FieldLabel>Sound</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<TrackSound['engine']>
          ariaLabel="Sound engine"
          size={size}
          value={sound.engine}
          onChange={(engine) => onSound({ engine })}
          options={[
            { value: 'sampled', label: 'GM sampled', testId: 'engine-sampled' },
            { value: 'classic', label: 'Classic synth', testId: 'engine-classic' },
          ]}
        />
        <select
          aria-label="Sampled instrument"
          data-testid="instrument-select"
          disabled={!sampled}
          value={sound.instrument}
          onChange={(e) => onSound({ engine: 'sampled', instrument: e.target.value as GmInstrumentId })}
          className={cx(selectClass, compact ? 'h-11 min-w-52 flex-1' : 'h-8 w-56', !sampled && 'opacity-50')}
        >
          {instrumentsFor(track.instrumentType).map((i) => (
            <option key={i.id} value={i.id}>
              {i.label} · GM {i.program + 1}
            </option>
          ))}
        </select>
      </div>
      <Hint>{note}</Hint>
    </div>
  );
}

export function Pedalboard({ track, onChange, onPreset, onTest, onSound, instrumentStatus, compact }: PedalboardProps) {
  const fx = track.fxChain;
  const knob = compact ? 56 : 60;
  const setOd = (patch: Partial<OverdriveSettings>, key?: string) => onChange({ ...fx, preset: CUSTOM_PRESET, overdrive: { ...fx.overdrive, ...patch } }, key);
  const setDs = (patch: Partial<DistortionSettings>, key?: string) => onChange({ ...fx, preset: CUSTOM_PRESET, distortion: { ...fx.distortion, ...patch } }, key);
  const k = (p: string) => `fx-${track.id}-${p}`;
  const isCustom = !FX_PRESET_NAMES.includes(fx.preset as (typeof FX_PRESET_NAMES)[number]);
  return (
    <div className="touch-pan flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-ink-950 p-4" data-testid="pedalboard">
      <InstrumentPicker track={track} onSound={onSound} status={instrumentStatus} compact={compact} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <div className="micro text-mist-500">Tone preset</div>
          <div className="text-sm font-semibold text-zinc-50">{isCustom ? `${fx.preset} (edited)` : fx.preset}</div>
        </div>
        <Button icon={Volume2} onClick={onTest} size={compact ? 'lg' : 'md'}>
          Play test chord
        </Button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tone presets">
        {FX_PRESET_NAMES.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPreset(p)}
            aria-pressed={fx.preset === p}
            className={cx(
              'flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ring-1 ring-inset transition-colors',
              fx.preset === p ? 'bg-brand-500/[0.14] text-brand-300 ring-brand-500/70' : 'hi bg-ink-850 text-zinc-200 ring-line hover:bg-ink-800',
            )}
          >
            {fx.preset === p && <Check size={14} />}
            {p}
          </button>
        ))}
      </div>
      <div className={cx('flex gap-3', compact ? 'flex-col' : 'flex-row')}>
        <Pedal name="Overdrive" color={PEDAL_COLORS.overdrive} enabled={fx.overdrive.enabled} onToggle={() => setOd({ enabled: !fx.overdrive.enabled })}>
          <Knob label="Drive" size={knob} color={PEDAL_COLORS.overdrive} value={fx.overdrive.drive} onChange={(v) => setOd({ drive: v }, k('od-drive'))} disabled={!fx.overdrive.enabled} />
          <Knob label="Tone" size={knob} color={PEDAL_COLORS.overdrive} value={fx.overdrive.tone} onChange={(v) => setOd({ tone: v }, k('od-tone'))} disabled={!fx.overdrive.enabled} />
          <Knob label="Level" size={knob} color={PEDAL_COLORS.overdrive} value={fx.overdrive.level} onChange={(v) => setOd({ level: v }, k('od-level'))} disabled={!fx.overdrive.enabled} />
        </Pedal>
        <Pedal name="Distortion" color={PEDAL_COLORS.distortion} enabled={fx.distortion.enabled} onToggle={() => setDs({ enabled: !fx.distortion.enabled })}>
          <Knob label="Gain" size={knob} color={PEDAL_COLORS.distortion} value={fx.distortion.gain} onChange={(v) => setDs({ gain: v }, k('ds-gain'))} disabled={!fx.distortion.enabled} />
          <Knob label="Tone" size={knob} color={PEDAL_COLORS.distortion} value={fx.distortion.tone} onChange={(v) => setDs({ tone: v }, k('ds-tone'))} disabled={!fx.distortion.enabled} />
          <Knob label="Level" size={knob} color={PEDAL_COLORS.distortion} value={fx.distortion.level} onChange={(v) => setDs({ level: v }, k('ds-level'))} disabled={!fx.distortion.enabled} />
        </Pedal>
      </div>
      <Hint>
        Signal chain: {track.name} → Overdrive → Distortion → amp. Drag a knob up or down (or use the arrow keys); double-click resets it. Changing
        a knob turns the preset into a custom tone.
      </Hint>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ kit picker

/** Kit paint, from the matte console palette (TRACK_COLORS). */
const KIT_COLORS: Record<BuiltInDrumKitId, string> = {
  rock: '#b85643',
  metal: '#a04b52',
  jazz: '#4e7896',
  pop: '#a3626b',
  electro: '#588568',
};

function KitStatusLine({ status, custom }: { status: DrumKitStatus; custom: CustomKitSummary | null }) {
  if (custom)
    return (
      <span className="flex items-center gap-1.5 text-xs text-mist-400">
        <CheckCircle2 size={14} className="text-go-400" /> {custom.pieces.length} of {KIT_PIECE_NOTES.length} pieces are your samples; the rest use {builtInKitLabel(custom.baseKit)}
      </span>
    );
  if (status.state === 'ready' || status.state === 'machine')
    return (
      <span className="flex items-center gap-1.5 text-xs text-mist-400">
        <CheckCircle2 size={14} className="text-go-400" />
        {status.state === 'ready' ? `Recorded kit loaded${status.source ? ` · ${status.source}` : ''}` : 'Synthesised drum machine'}
      </span>
    );
  if (status.state === 'loading' || status.state === 'idle')
    return (
      <span className="flex items-center gap-1.5 text-xs text-mist-400">
        <Loader2 size={14} className="animate-spin" /> Loading kit…
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 text-xs text-warn-300" title={status.reason}>
      <TriangleAlert size={14} /> Samples unavailable, using synth drums
    </span>
  );
}

interface KitPickerProps {
  track: DrumTrack;
  customKits: CustomKitSummary[];
  status: DrumKitStatus;
  onSelectKit: (kitId: string) => void;
  onPreview: (kitId: string) => void;
  onManageKits: () => void;
  compact?: boolean;
}

export function KitPicker({ track, customKits, status, onSelectKit, onPreview, onManageKits, compact }: KitPickerProps) {
  const current = track.kit ?? 'rock';
  const customKit = isBuiltInKit(current) ? null : (customKits.find((k) => k.id === current) ?? null);
  const missingCustom = !isBuiltInKit(current) && !customKit;
  const card = (id: string, name: string, description: string, color: string, extra?: ReactNode) => {
    const selected = id === current;
    return (
      <div
        key={id}
        className={cx('relative flex items-center gap-3 rounded-md border p-2.5 transition-colors', selected ? 'border-brand-500/70 bg-ink-850' : 'border-line bg-ink-900 hover:bg-ink-850')}
      >
        <button type="button" onClick={() => onSelectKit(id)} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-3 text-left" data-testid={`kit-${id}`}>
          <span className="micro flex h-10 w-10 shrink-0 items-center justify-center rounded-[3px] border border-line" style={{ backgroundColor: `${color}1f`, color }}>
            {name.slice(0, 2)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-50">
              {name}
              {selected && <Check size={15} className="text-brand-400" />}
            </span>
            <span className="block truncate text-xs text-mist-400">{description}</span>
            {extra}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onPreview(id)}
          aria-label={`Preview ${name}`}
          title="Preview"
          className="hi flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-ink-850 text-zinc-100 ring-1 ring-inset ring-line hover:bg-ink-800 active:bg-ink-750"
        >
          <Play size={14} fill="currentColor" strokeWidth={0} />
        </button>
      </div>
    );
  };
  return (
    <div className="touch-pan flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-ink-950 p-4" data-testid="kit-picker">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <div className="micro text-mist-500">Drum kit</div>
          <KitStatusLine status={status} custom={customKit} />
        </div>
      </div>
      <div className={cx('grid gap-2', compact ? 'grid-cols-1' : 'grid-cols-2 xl:grid-cols-3')}>
        {DRUM_KITS.map((k) => card(k.id, k.label, k.description, KIT_COLORS[k.id]))}
      </div>
      <div className="flex items-center gap-2 pt-2">
        <h3 className="micro mr-auto text-mist-300">Your kits</h3>
        <Button icon={Library} onClick={onManageKits} size={compact ? 'lg' : 'md'} testId="manage-kits">
          Manage kits
        </Button>
      </div>
      {customKits.length === 0 && !missingCustom ? (
        <Hint>Make your own kit from recordings: create a kit, then upload or record a sample for each drum. Empty pieces use a built-in kit.</Hint>
      ) : (
        <div className={cx('grid gap-2', compact ? 'grid-cols-1' : 'grid-cols-2 xl:grid-cols-3')}>
          {customKits.map((k) =>
            card(k.id, k.name, `${k.pieces.length}/${KIT_PIECE_NOTES.length} own samples · falls back to ${builtInKitLabel(k.baseKit)}`, 'var(--color-mist-400)'),
          )}
          {missingCustom &&
            card(
              current,
              track.kitName ?? 'Custom kit',
              `Not on this device · playing ${builtInKitLabel(track.kitBase ?? 'rock')}`,
              'var(--color-mist-400)',
            )}
        </div>
      )}
    </div>
  );
}
