import { Piano } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Song, Track } from '../../types/song';
import { TOO_FEW_MESSAGE, findSongKey, type DetectableScale } from '../../utils/keyFinder';
import { pitchClassName, relativeKey, rootName, scalePitchClasses, spellScale, usesFlats } from '../../utils/musicTheory';
import { Button, Chip, Dialog, FieldLabel, Hint, Segmented } from '../ui';
import type { BarRange } from './Dialogs';

interface KeyFinderDialogProps {
  open: boolean;
  song: Song;
  range: BarRange;
  activeTrack: Track;
  onClose: () => void;
  onUseInKeyboard: (root: number, scale: DetectableScale) => void;
  touch?: boolean;
}

function rangeText(r: BarRange): string {
  return r.start === r.end ? `Bar ${r.start + 1}` : `Bars ${r.start + 1}–${r.end + 1}`;
}

/** Which key the selected bars are in: the best three keys, the scale, chromatic notes, and a hand-off to the keyboard. */
export function KeyFinderDialog({ open, song, range, activeTrack, onClose, onUseInKeyboard, touch }: KeyFinderDialogProps) {
  const pitched = activeTrack.instrumentType !== 'drums';
  const [scope, setScope] = useState<'all' | 'track'>('all');
  const [pick, setPick] = useState(0);
  const result = useMemo(
    () => (open ? findSongKey(song, { start: range.start, end: range.end, trackId: scope === 'track' && pitched ? activeTrack.id : undefined }) : null),
    [open, song, range.start, range.end, scope, pitched, activeTrack.id],
  );
  useEffect(() => setPick(0), [result]);
  const chosen = result?.candidates[pick] ?? result?.candidates[0];
  const size = touch ? 'lg' : 'md';
  return (
    <Dialog
      open={open}
      title={`Key Finder · ${rangeText(range)}`}
      onClose={onClose}
      width="md"
      testId="key-finder"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="lg" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="lg"
            icon={Piano}
            disabled={!chosen}
            testId="key-use-keyboard"
            onClick={() => {
              if (!chosen) return;
              onUseInKeyboard(chosen.root, chosen.scale);
              onClose();
            }}
          >
            Use in Synth Keyboard
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented
          ariaLabel="Tracks to analyse"
          size={size}
          fullWidth
          value={pitched ? scope : 'all'}
          onChange={setScope}
          options={[
            { value: 'all', label: 'All unmuted pitched tracks', testId: 'key-scope-all' },
            { value: 'track', label: pitched ? <span className="truncate">{activeTrack.name} only</span> : 'Selected track only', testId: 'key-scope-track' },
          ]}
        />
        {!result || result.candidates.length === 0 ? (
          <Hint>No guitar, bass or synth notes in {rangeText(range).toLowerCase()}. Select bars with notes (drum tracks are ignored).</Hint>
        ) : (
          <>
            <div className="well flex items-end justify-between gap-3 rounded-md px-3 py-3" data-testid="key-result">
              <div className="min-w-0">
                <div className="micro mb-1 text-mist-500">Detected key</div>
                <div className="truncate text-xl font-semibold text-zinc-50" data-testid="key-name">
                  {chosen?.name}
                </div>
              </div>
              <div className="text-right">
                <div className="micro mb-1 text-mist-500">Confidence</div>
                <div className="digits text-lg font-semibold text-brand-300">{Math.round((chosen?.confidence ?? 0) * 100)}%</div>
              </div>
            </div>
            {result.tooFew && (
              <div className="rounded-md bg-warn-500/15 px-3 py-2 text-[13px] text-warn-200 ring-1 ring-inset ring-warn-500/40" data-testid="key-too-few">
                {TOO_FEW_MESSAGE}. These keys all contain the notes played.
              </div>
            )}
            <div>
              <FieldLabel>Candidates</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {result.candidates.map((c, i) => (
                  <Chip key={`${c.root}-${c.scale}`} size={size} active={i === pick} onClick={() => setPick(i)} ariaLabel={`${c.name}, ${Math.round(c.confidence * 100)} percent`}>
                    {c.name} <span className="digits opacity-75">{Math.round(c.confidence * 100)}%</span>
                  </Chip>
                ))}
              </div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
              <dt className="text-mist-400">Scale</dt>
              <dd className="digits font-medium text-zinc-100" data-testid="key-scale-notes">
                {findScaleNotes(chosen).join('  ')}
              </dd>
              <dt className="text-mist-400">Relative</dt>
              <dd className="text-zinc-100">{relativeOf(chosen)}</dd>
              <dt className="text-mist-400">Out of key</dt>
              <dd className="text-zinc-100" data-testid="key-out">
                {outOf(result.pitchClasses, result.histogram, chosen)}
              </dd>
              <dt className="text-mist-400">Notes</dt>
              <dd className="digits text-zinc-100">
                {result.notes} in {result.pitchClasses.length} pitch class{result.pitchClasses.length === 1 ? '' : 'es'}
              </dd>
            </dl>
          </>
        )}
      </div>
    </Dialog>
  );
}

// Details of the chosen candidate.

function findScaleNotes(c: { root: number; scale: DetectableScale } | undefined): string[] {
  return c ? spellScale(c.root, c.scale) : [];
}

function relativeOf(c: { root: number; scale: DetectableScale } | undefined): string {
  if (!c) return '';
  const r = relativeKey(c.root, c.scale);
  return `${rootName(r.root, r.scale)} ${r.scale === 'major' ? 'major' : 'minor'}`;
}

function outOf(pcs: number[], histogram: number[], c: { root: number; scale: DetectableScale } | undefined): string {
  if (!c) return '';
  const inKey = scalePitchClasses(c.root, c.scale);
  const out = pcs
    .filter((pc) => !inKey.includes(pc))
    .sort((a, b) => histogram[b] - histogram[a])
    .map((pc) => pitchClassName(pc, usesFlats(c.root, c.scale)));
  return out.length ? `${out.join(', ')} (chromatic / passing)` : 'None: every note is in the key';
}
