import { useEffect, useState } from 'react';
import { isPitchedTrack, type PitchedTrack, type Track } from '../../types/song';
import { SCALES, SCALE_NAMES, harmonizePitch, type HarmonyInterval, type ScaleName } from '../../utils/songOps';
import { Button, Dialog, FieldLabel, Hint, NumberField, Segmented, cx, selectClass } from '../ui';
import type { BarRange } from './Dialogs';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

function rangeText(r: BarRange): string {
  return r.start === r.end ? `bar ${r.start + 1}` : `bars ${r.start + 1}–${r.end + 1}`;
}

// ------------------------------------------------------------------------------------------------ transpose

interface TransposeDialogProps {
  open: boolean;
  range: BarRange;
  track: PitchedTrack;
  /** Number of guitar, bass and synth tracks in the song. */
  pitchedCount: number;
  onClose: () => void;
  onApply: (semitones: number, scope: 'track' | 'all') => void;
  touch?: boolean;
}

/** Shift the selected bars up or down by semitones, on the active track or every pitched track. */
export function TransposeDialog({ open, range, track, pitchedCount, onClose, onApply, touch }: TransposeDialogProps) {
  const [semis, setSemis] = useState(0);
  const [scope, setScope] = useState<'track' | 'all'>('track');
  useEffect(() => {
    if (open) setSemis(0);
  }, [open]);
  const size = touch ? 'lg' : 'md';
  return (
    <Dialog
      open={open}
      title={`Transpose ${rangeText(range)}`}
      onClose={onClose}
      width="sm"
      testId="transpose-dialog"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            disabled={semis === 0}
            testId="transpose-apply"
            onClick={() => {
              onApply(semis, scope);
              onClose();
            }}
          >
            Transpose {semis > 0 ? `+${semis}` : semis}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <FieldLabel>Semitones</FieldLabel>
          <NumberField value={semis} min={-24} max={24} onChange={setSemis} label="Semitones" steps={[1, 12]} signed size={size} testId="transpose-semitones" />
          <Hint className="mt-1.5">±12 is an octave. Notes stay on their string; any that run off the fretboard move to the nearest string that can play them.</Hint>
        </div>
        {pitchedCount > 1 && (
          <div>
            <FieldLabel>Tracks</FieldLabel>
            <Segmented
              ariaLabel="Tracks to transpose"
              size={size}
              fullWidth
              value={scope}
              onChange={setScope}
              options={[
                { value: 'track', label: <span className="truncate">{track.name}</span> },
                { value: 'all', label: `All ${pitchedCount} guitar/bass tracks` },
              ]}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------------ harmonize

export const NEW_HARMONY_TRACK = '__new__';

export interface HarmonizeChoice {
  interval: HarmonyInterval;
  direction: 'up' | 'down';
  key: number;
  scale: ScaleName;
  /** A track id, or NEW_HARMONY_TRACK. */
  targetId: string;
}

interface HarmonizeDialogProps {
  open: boolean;
  range: BarRange;
  source: PitchedTrack;
  tracks: readonly Track[];
  onClose: () => void;
  onApply: (choice: HarmonizeChoice) => void;
  touch?: boolean;
}

/** Diatonic 3rd / 5th harmony of the selected bars, written into another guitar track (or a new one). */
export function HarmonizeDialog({ open, range, source, tracks, onClose, onApply, touch }: HarmonizeDialogProps) {
  const others = tracks.filter((t) => isPitchedTrack(t) && t.id !== source.id);
  const lowest = Math.min(...source.tuning);
  const [interval, setHarmonyInterval] = useState<HarmonyInterval>(3);
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [key, setKey] = useState(lowest % 12);
  const [scale, setScale] = useState<ScaleName>('minor');
  const [targetId, setTargetId] = useState<string>(NEW_HARMONY_TRACK);
  useEffect(() => {
    if (!open) return;
    setKey(lowest % 12);
    setTargetId(others[0]?.id ?? NEW_HARMONY_TRACK);
  }, [open, source.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = touch ? 'lg' : 'md';
  const steps = SCALES[scale].steps;
  const preview = steps
    .slice(0, 4)
    .map((s) => {
      const from = key + s + 48;
      const to = harmonizePitch(from, key, scale, interval, direction);
      return `${KEYS[from % 12]}→${KEYS[((to % 12) + 12) % 12]}`;
    })
    .join('  ');
  const target = targetId === source.id ? 'double-stops' : targetId === NEW_HARMONY_TRACK ? 'new track' : 'track';
  return (
    <Dialog
      open={open}
      title={`Harmonize ${rangeText(range)}`}
      onClose={onClose}
      width="md"
      testId="harmonize-dialog"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            testId="harmonize-apply"
            onClick={() => {
              onApply({ interval, direction, key, scale, targetId });
              onClose();
            }}
          >
            Harmonize
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel>Interval</FieldLabel>
            <Segmented
              ariaLabel="Harmony interval"
              size={size}
              fullWidth
              value={interval}
              onChange={setHarmonyInterval}
              options={[
                { value: 3, label: '3rd' },
                { value: 5, label: '5th' },
              ]}
            />
          </div>
          <div>
            <FieldLabel>Direction</FieldLabel>
            <Segmented
              ariaLabel="Harmony direction"
              size={size}
              fullWidth
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'up', label: 'Above' },
                { value: 'down', label: 'Below' },
              ]}
            />
          </div>
          <div>
            <FieldLabel htmlFor="harmony-key">Key</FieldLabel>
            <select id="harmony-key" value={key} onChange={(e) => setKey(Number(e.target.value))} className={cx(selectClass, 'w-full', touch && 'h-11')} data-testid="harmony-key">
              {KEYS.map((k, i) => (
                <option key={k} value={i}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="harmony-scale">Scale</FieldLabel>
            <select id="harmony-scale" value={scale} onChange={(e) => setScale(e.target.value as ScaleName)} className={cx(selectClass, 'w-full', touch && 'h-11')} data-testid="harmony-scale">
              {SCALE_NAMES.map((s) => (
                <option key={s} value={s}>
                  {SCALES[s].label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="harmony-target">Write the harmony to</FieldLabel>
          <select id="harmony-target" value={targetId} onChange={(e) => setTargetId(e.target.value)} className={cx(selectClass, 'w-full', touch && 'h-11')} data-testid="harmony-target">
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value={NEW_HARMONY_TRACK}>New track: {source.name} Harmony</option>
            <option value={source.id}>{source.name} itself (double-stops)</option>
          </select>
        </div>
        <div className="well rounded-md px-3 py-2">
          <div className="micro mb-1 text-mist-500">
            {KEYS[key]} {SCALES[scale].label.toLowerCase()} · {interval === 3 ? '3rd' : '5th'} {direction === 'up' ? 'above' : 'below'}
          </div>
          <div className="digits text-[13px] text-zinc-100">{preview} …</div>
        </div>
        <Hint>
          {target === 'double-stops'
            ? `Adds the harmony notes to ${source.name}'s own beats on free strings.`
            : `Copies the rhythm of ${source.name} in ${rangeText(range)} and replaces what the ${target === 'new track' ? 'new' : 'target'} track has there. Each note goes on the string nearest the original hand position.`}
        </Hint>
      </div>
    </Dialog>
  );
}
