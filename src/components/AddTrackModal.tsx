import { Check } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DRUM_KITS } from '../audio/DrumSampler';
import { FX_PRESET_NAMES, INSTRUMENT_OPTIONS, TRACK_COLORS, tuningPresetsFor, type FxPresetName } from '../constants/presets';
import type { BuiltInDrumKitId, InstrumentType } from '../types/song';
import type { NewTrackOptions } from '../utils/songOps';
import { InstrumentIcon, INSTRUMENT_LABELS } from './studio/trackInfo';
import { Button, Dialog, FieldLabel, cx, inputClass, selectClass } from './ui';

interface AddTrackModalProps {
  open: boolean;
  existingCount: number;
  onCancel: () => void;
  onCreate: (opts: NewTrackOptions) => void;
}

const INSTRUMENT_BLURBS: Record<InstrumentType, string> = {
  'electric-guitar': 'Tab + drive pedals',
  'acoustic-guitar': 'Tab, clean tone',
  bass: '4 or 5 strings',
  synth: 'Keys played from tab',
  drums: 'Step grid, 5 kits',
};

/** GarageBand-style "choose an instrument" dialog, then name, colour, tuning and tone (or kit). */
export function AddTrackModal({ open, existingCount, onCancel, onCreate }: AddTrackModalProps) {
  const [instrumentType, setInstrumentType] = useState<InstrumentType>('electric-guitar');
  const [name, setName] = useState('');
  const [color, setColor] = useState(TRACK_COLORS[0]);
  const [tuningPreset, setTuningPreset] = useState('6-Str Standard E');
  const [fxPreset, setFxPreset] = useState<FxPresetName>('Crunch Rock');
  const [kit, setKit] = useState<BuiltInDrumKitId>('rock');

  const option = INSTRUMENT_OPTIONS.find((o) => o.type === instrumentType) ?? INSTRUMENT_OPTIONS[0];
  const tunings = useMemo(() => (instrumentType === 'drums' ? [] : tuningPresetsFor(instrumentType)), [instrumentType]);

  useEffect(() => {
    if (!open) return;
    setColor(TRACK_COLORS[existingCount % TRACK_COLORS.length]);
    setName('');
  }, [open, existingCount]);

  useEffect(() => {
    const opt = INSTRUMENT_OPTIONS.find((o) => o.type === instrumentType);
    if (!opt) return;
    setTuningPreset(opt.defaultTuning);
    setFxPreset(opt.defaultPreset);
  }, [instrumentType]);

  const defaultName = `${INSTRUMENT_LABELS[instrumentType]} ${existingCount + 1}`;
  const submit = () =>
    onCreate({
      instrumentType,
      name: name.trim() || defaultName,
      color,
      tuningPreset,
      fxPreset,
      kit,
    });

  return (
    <Dialog
      open={open}
      title="Add a track"
      onClose={onCancel}
      width="lg"
      testId="add-track-dialog"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="lg" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="lg" variant="primary" onClick={submit} testId="add-track-confirm">
            Add {INSTRUMENT_LABELS[instrumentType].toLowerCase()}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div role="radiogroup" aria-label="Instrument" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {INSTRUMENT_OPTIONS.map((o) => {
            const selected = o.type === instrumentType;
            return (
              <button
                key={o.type}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setInstrumentType(o.type)}
                className={cx(
                  'relative flex flex-col items-start gap-2 rounded-md border p-3 text-left transition-colors',
                  selected ? 'border-brand-500/70 bg-ink-850' : 'border-line bg-ink-950 hover:bg-ink-850',
                )}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-line" style={{ backgroundColor: `${o.defaultColor}1f`, color: o.defaultColor }}>
                  <InstrumentIcon type={o.type} size={18} />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-zinc-50">{INSTRUMENT_LABELS[o.type]}</span>
                  <span className="block text-xs text-mist-400">{INSTRUMENT_BLURBS[o.type]}</span>
                </span>
                {selected && <Check size={16} className="absolute top-3 right-3 text-brand-400" />}
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="track-name">Name</FieldLabel>
            <input
              id="track-name"
              value={name}
              placeholder={defaultName}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') submit();
              }}
              className={inputClass}
            />
          </div>
          <div>
            <FieldLabel>Colour</FieldLabel>
            <div className="flex h-11 flex-wrap items-center gap-2">
              {TRACK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  aria-pressed={c === color}
                  onClick={() => setColor(c)}
                  className={cx('h-7 w-7 rounded-[3px] ring-offset-2 ring-offset-ink-900', c === color ? 'ring-2 ring-zinc-50' : 'hover:ring-2 hover:ring-ink-500')}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          {instrumentType === 'drums' ? (
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="track-kit">Kit</FieldLabel>
              <select id="track-kit" value={kit} onChange={(e) => setKit(e.target.value as BuiltInDrumKitId)} className={cx(selectClass, 'h-11 w-full')}>
                {DRUM_KITS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label} — {k.description}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <FieldLabel htmlFor="track-tuning">Tuning</FieldLabel>
                <select id="track-tuning" value={tuningPreset} onChange={(e) => setTuningPreset(e.target.value)} className={cx(selectClass, 'h-11 w-full')}>
                  {tunings.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="track-tone">Tone</FieldLabel>
                <select id="track-tone" value={fxPreset} onChange={(e) => setFxPreset(e.target.value as FxPresetName)} className={cx(selectClass, 'h-11 w-full')}>
                  {FX_PRESET_NAMES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>
        <p className="text-xs text-mist-400">{option.label} tracks start empty. Select a bar in the new track to start writing.</p>
      </div>
    </Dialog>
  );
}
