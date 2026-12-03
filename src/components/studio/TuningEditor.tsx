import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CUSTOM_TUNING_RANGE, tuningName } from '../../constants/presets';
import { useIsMobile } from '../../hooks/useMediaQuery';
import type { PitchedTrack } from '../../types/song';
import { midiToNoteName } from '../../utils/timing';
import { Button, Dialog, IconButton, ToolButton, ToolGroup, cx } from '../ui';

interface TuningEditorProps {
  open: boolean;
  track: PitchedTrack;
  onClose: () => void;
  /** Open-string pitches, highest string first. */
  onApply: (pitches: number[]) => void;
}

const clampPitch = (p: number) => Math.min(CUSTOM_TUNING_RANGE.max, Math.max(CUSTOM_TUNING_RANGE.min, p));

/**
 * Per-string tuning editor: each string goes up or down a semitone, or the whole tuning shifts at once. Frets are
 * kept when applied, so the riff sounds in the new tuning.
 */
export function TuningEditor({ open, track, onClose, onApply }: TuningEditorProps) {
  const isMobile = useIsMobile();
  const [draft, setDraft] = useState<number[]>(track.tuning);
  useEffect(() => {
    if (open) setDraft(track.tuning);
  }, [open, track.tuning]);
  const size = isMobile ? 'lg' : 'md';
  const shiftAll = (d: number) => setDraft((t) => t.map((p) => clampPitch(p + d)));
  const shiftOne = (i: number, d: number) => setDraft((t) => t.map((p, j) => (j === i ? clampPitch(p + d) : p)));
  const changed = draft.some((p, i) => p !== track.tuning[i]);
  const name = tuningName(draft);

  return (
    <Dialog
      open={open}
      title="Custom tuning"
      onClose={onClose}
      width="sm"
      testId="tuning-editor"
      footer={
        <div className="flex items-center gap-2">
          <span className="micro mr-auto truncate text-mist-500">{name}</span>
          <Button size={size} onClick={onClose}>
            Cancel
          </Button>
          <Button
            size={size}
            variant="primary"
            disabled={!changed}
            testId="tuning-apply"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Apply
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <span className="micro text-mist-500">Whole tuning</span>
          <div className="ml-auto flex items-center gap-2">
            <ToolGroup label="Shift every string">
              <ToolButton size={size} onClick={() => shiftAll(-1)} ariaLabel="All strings down a semitone" title="All strings −1">
                <Minus size={15} /> 1
              </ToolButton>
              <ToolButton size={size} onClick={() => shiftAll(1)} ariaLabel="All strings up a semitone" title="All strings +1">
                <Plus size={15} /> 1
              </ToolButton>
            </ToolGroup>
            <IconButton icon={RotateCcw} label="Reset to the current tuning" size={size} variant="secondary" disabled={!changed} onClick={() => setDraft(track.tuning)} />
          </div>
        </div>

        <div className="overflow-hidden rounded-md border border-line" role="group" aria-label="Strings">
          {draft.map((pitch, i) => {
            const delta = pitch - (track.tuning[i] ?? pitch);
            return (
              <div key={i} className={cx('flex items-center gap-3 px-3', isMobile ? 'h-14' : 'h-11', i > 0 && 'border-t border-line-soft')}>
                <span className="micro w-12 shrink-0 text-mist-500">Str {i + 1}</span>
                <span className="digits w-12 text-[15px] font-semibold text-zinc-50" data-testid={`tuning-string-${i + 1}`}>
                  {midiToNoteName(pitch)}
                </span>
                <span className={cx('digits w-10 text-xs', delta === 0 ? 'text-mist-500' : 'text-brand-400')}>
                  {delta === 0 ? '·' : delta > 0 ? `+${delta}` : `−${-delta}`}
                </span>
                <div className="ml-auto flex items-center gap-1">
                  <IconButton
                    icon={Minus}
                    label={`String ${i + 1} down a semitone`}
                    size={size}
                    variant="secondary"
                    disabled={pitch <= CUSTOM_TUNING_RANGE.min}
                    onClick={() => shiftOne(i, -1)}
                  />
                  <IconButton
                    icon={Plus}
                    label={`String ${i + 1} up a semitone`}
                    size={size}
                    variant="secondary"
                    disabled={pitch >= CUSTOM_TUNING_RANGE.max}
                    onClick={() => shiftOne(i, 1)}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-xs leading-relaxed text-mist-500">Frets stay where they are, so the part plays in the new tuning. String 1 is the highest.</p>
      </div>
    </Dialog>
  );
}
