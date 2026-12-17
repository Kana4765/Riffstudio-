import { ArrowUpDown, ChevronDown, ChevronLeft, ClipboardPaste, Clock, Copy, CopyPlus, Eraser, Flag, Gauge, Layers, Plus, Repeat, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TRACK_COLORS } from '../../constants/presets';
import { BAR_NOTE_MAX, MAX_BPM, MIN_BPM, SECTION_MAX, SECTION_NAMES, clampBpm, type Bar, type TimeSigDenominator, type TimeSigNumerator } from '../../types/song';
import { sectionAt, type SongSection } from '../../utils/songOps';
import { Button, Chip, Dialog, Divider, FieldLabel, Kbd, MenuList, Popover, Segmented, cx, inputClass } from '../ui';
import { TempoChangePanel, TimeSignaturePanel } from './Transport';

// ------------------------------------------------------------------------------------------------ bar menu

export interface BarRange {
  start: number;
  end: number;
}

export interface ClipboardInfo {
  bars: number;
  scope: 'all' | 'track';
  /** Name of the copied track (scope 'track'). */
  trackName?: string;
  /** Whether it can be pasted into the active track (scope 'track'). */
  fitsActiveTrack: boolean;
}

interface BarMenuProps {
  bars: Bar[];
  range: BarRange;
  activeTrackName: string;
  clipboard: ClipboardInfo | null;
  loop: boolean;
  onCopy: (scope: 'all' | 'track') => void;
  onPaste: (mode: 'replace' | 'insert') => void;
  onDuplicate: () => void;
  onClearTrack: () => void;
  onInsertAfter: () => void;
  onDelete: () => void;
  onTimeSignature: (numerator: number, denominator: number) => void;
  onToggleLoop: () => void;
  /** Song tempo (for the tempo-change page). */
  bpm: number;
  onSetTempoFrom: (barIndex: number, bpm: number) => void;
  onClearTempo: (barIndex: number) => void;
  onRampTempo: (fromBpm: number, toBpm: number) => void;
  /** Section marker / performance note of a bar (`null` removes it). */
  onSetLabels: (barIndex: number, labels: { section?: string | null; note?: string | null }) => void;
  onSelectSection: (section: SongSection) => void;
  onDuplicateSection: (section: SongSection) => void;
  /** Transpose / harmonize need a guitar, bass or synth track. */
  pitched: boolean;
  onTranspose: () => void;
  onHarmonize: () => void;
  /** Key Finder for the selected bars. */
  onKeyFinder: () => void;
  touch?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function rangeLabel(r: BarRange): string {
  return r.start === r.end ? `Bar ${r.start + 1}` : `Bars ${r.start + 1}–${r.end + 1}`;
}

/** "Bar N ▾" / "Bars N–M ▾": copy / paste / duplicate, insert / delete, time signature, loop. */
export function BarMenu({
  bars,
  range,
  activeTrackName,
  clipboard,
  loop,
  onCopy,
  onPaste,
  onDuplicate,
  onClearTrack,
  onInsertAfter,
  onDelete,
  onTimeSignature,
  onToggleLoop,
  bpm,
  onSetTempoFrom,
  onClearTempo,
  onRampTempo,
  onSetLabels,
  onSelectSection,
  onDuplicateSection,
  pitched,
  onTranspose,
  onHarmonize,
  onKeyFinder,
  touch,
  size = 'sm',
}: BarMenuProps) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<'menu' | 'sig' | 'tempo' | 'section'>('menu');
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setPage('menu');
  }, []);
  const first = bars[range.start] ?? bars[0];
  const count = range.end - range.start + 1;
  const multi = count > 1;
  const sameMeter = bars.slice(range.start, range.end + 1).every((b) => b.numerator === first.numerator && b.denominator === first.denominator);
  const label = rangeLabel(range);
  const what = multi ? `${count} bars` : 'bar';
  const canPaste = clipboard !== null && (clipboard.scope === 'all' || clipboard.fitsActiveTrack);
  const pasteWhat = clipboard ? `${clipboard.bars} bar${clipboard.bars === 1 ? '' : 's'}${clipboard.scope === 'track' ? ` into ${activeTrackName}` : ''}` : '';
  const run = (fn: () => void) => () => {
    fn();
    close();
  };
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="bar-menu"
        title="Bar actions: copy, paste, insert, delete, time signature, loop"
        className={cx(
          'hi flex shrink-0 items-center gap-1.5 rounded-md pr-2 pl-2.5 text-[13px] font-medium text-zinc-100 ring-1 ring-inset hover:bg-ink-800',
          multi ? 'bg-brand-500/[0.14] ring-brand-500/60' : 'bg-ink-850 ring-line',
          size === 'lg' ? 'h-11' : size === 'md' ? 'h-9' : 'h-8',
        )}
      >
        {label}
        {!multi && (
          <span className="digits text-[11px] text-mist-400">
            {first.numerator}/{first.denominator}
          </span>
        )}
        <ChevronDown size={14} className="text-mist-400" />
      </button>
      <Popover open={open} anchorRef={ref} onClose={close} title={label} align="end" width={page === 'menu' ? 300 : 320}>
        {page === 'menu' ? (
          <MenuList
            onDone={() => undefined}
            items={[
              { label: `Copy ${what} (all tracks)`, icon: Copy, hint: 'Ctrl+C', onSelect: run(() => onCopy('all')), testId: 'bar-copy' },
              { label: `Copy ${what} of ${activeTrackName} only`, icon: Copy, onSelect: run(() => onCopy('track')), testId: 'bar-copy-track' },
              {
                label: clipboard ? `Paste ${pasteWhat} here` : 'Paste',
                icon: ClipboardPaste,
                hint: 'Ctrl+V',
                disabled: !canPaste,
                onSelect: run(() => onPaste('replace')),
                testId: 'bar-paste',
              },
              {
                label: clipboard ? `Insert ${clipboard.bars} copied bar${clipboard.bars === 1 ? '' : 's'} before ${label.toLowerCase().replace(/–.*/, '')}` : 'Insert copied bars',
                icon: ClipboardPaste,
                disabled: !canPaste,
                onSelect: run(() => onPaste('insert')),
                testId: 'bar-paste-insert',
              },
              { label: `Duplicate ${what}`, icon: CopyPlus, hint: 'Ctrl+D', onSelect: run(onDuplicate), testId: 'bar-duplicate' },
              { separator: true },
              { label: 'Insert empty bar after', icon: Plus, onSelect: run(onInsertAfter), testId: 'bar-insert' },
              {
                label: sameMeter ? `Time signature (${first.numerator}/${first.denominator})…` : 'Time signature…',
                icon: Clock,
                onSelect: () => setPage('sig'),
              },
              {
                label: first.tempoOverride !== undefined && range.start > 0 ? `Tempo change (${first.tempoOverride} BPM)…` : multi ? 'Tempo change or ramp…' : 'Set tempo from this bar…',
                icon: Gauge,
                onSelect: () => setPage('tempo'),
                testId: 'bar-tempo',
              },
              {
                label: first.section ? `Section: ${first.section}…` : 'Section marker & note…',
                icon: Flag,
                onSelect: () => setPage('section'),
                testId: 'bar-section',
              },
              { label: multi ? 'Loop these bars' : 'Loop this bar', icon: Repeat, checked: loop, onSelect: run(onToggleLoop) },
              { label: multi ? 'Find the key of these bars…' : 'Find the key of this bar…', icon: Search, onSelect: run(onKeyFinder), testId: 'bar-keyfinder' },
              { separator: true },
              { label: 'Transpose…', icon: ArrowUpDown, disabled: !pitched, onSelect: run(onTranspose), testId: 'bar-transpose' },
              { label: 'Harmonize…', icon: Layers, disabled: !pitched, onSelect: run(onHarmonize), testId: 'bar-harmonize' },
              { separator: true },
              { label: `Clear ${activeTrackName} in ${multi ? 'these bars' : 'this bar'}`, icon: Eraser, onSelect: run(onClearTrack), testId: 'bar-clear' },
              {
                label: bars.length <= count ? `Clear ${what}` : `Delete ${what}`,
                icon: Trash2,
                danger: true,
                onSelect: run(onDelete),
                testId: 'bar-delete',
              },
            ]}
          />
        ) : (
          <div>
            <Button variant="ghost" size={touch ? 'lg' : 'md'} icon={ChevronLeft} onClick={() => setPage('menu')} testId="bar-menu-back">
              {label}
            </Button>
            {page === 'sig' && (
              <TimeSignaturePanel
                numerator={first.numerator}
                denominator={first.denominator}
                barNumber={range.start + 1}
                barLabel={multi ? `bars ${range.start + 1}–${range.end + 1}` : undefined}
                onChange={onTimeSignature}
              />
            )}
            {page === 'tempo' && (
              <div className="p-2">
                <TempoChangePanel
                  song={{ bpm, bars }}
                  range={range}
                  touch={touch}
                  divider={false}
                  onSetFrom={(i, v) => {
                    onSetTempoFrom(i, v);
                    close();
                  }}
                  onClear={(i) => {
                    onClearTempo(i);
                    close();
                  }}
                  onRamp={(a, b) => {
                    onRampTempo(a, b);
                    close();
                  }}
                />
              </div>
            )}
            {page === 'section' && (
              <SectionPanel
                bars={bars}
                barIndex={range.start}
                touch={touch}
                onSetLabels={(labels) => onSetLabels(range.start, labels)}
                onSelect={(s) => {
                  onSelectSection(s);
                  close();
                }}
                onDuplicate={(s) => {
                  onDuplicateSection(s);
                  close();
                }}
              />
            )}
          </div>
        )}
      </Popover>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ sections

interface SectionPanelProps {
  bars: Bar[];
  barIndex: number;
  touch?: boolean;
  onSetLabels: (labels: { section?: string | null; note?: string | null }) => void;
  onSelect: (section: SongSection) => void;
  onDuplicate: (section: SongSection) => void;
}

/** Section marker (preset names or a custom one) and a short performance note for one bar. */
export function SectionPanel({ bars, barIndex, touch, onSetLabels, onSelect, onDuplicate }: SectionPanelProps) {
  const bar = bars[barIndex] ?? bars[0];
  const section = sectionAt(bars, barIndex);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState(bar.note ?? '');
  useEffect(() => {
    setNote(bar.note ?? '');
    setCustom('');
  }, [barIndex, bar.note]);
  const size = touch ? 'lg' : 'md';
  const saveNote = () => {
    if ((bar.note ?? '') !== note.trim()) onSetLabels({ note: note.trim() || null });
  };
  return (
    <div className="flex flex-col gap-3 p-2" data-testid="section-panel">
      <div>
        <div className="micro mb-2 text-mist-500">Section starting at bar {barIndex + 1}</div>
        <div className="grid grid-cols-3 gap-1.5">
          {SECTION_NAMES.map((name) => (
            <Chip key={name} size={size} active={bar.section === name} onClick={() => onSetLabels({ section: bar.section === name ? null : name })} ariaLabel={`Section ${name}`}>
              {name}
            </Chip>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5">
          <input
            value={custom}
            maxLength={SECTION_MAX}
            placeholder="Custom name"
            aria-label="Custom section name"
            data-testid="section-custom"
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && custom.trim()) onSetLabels({ section: custom });
            }}
            className={cx(inputClass, !touch && 'h-9')}
          />
          <Button size={size} disabled={!custom.trim()} onClick={() => onSetLabels({ section: custom })}>
            Set
          </Button>
        </div>
        {bar.section && (
          <Button variant="ghost" size={size} className="mt-1 w-full" onClick={() => onSetLabels({ section: null })} testId="section-remove">
            Remove the {bar.section} marker
          </Button>
        )}
      </div>
      {section && (
        <>
          <Divider vertical={false} />
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <span className="truncate text-[13px] font-semibold text-zinc-100">{section.name}</span>
              <span className="digits shrink-0 text-[11px] text-mist-400">
                bars {section.start + 1}–{section.end + 1}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Button size={size} onClick={() => onSelect(section)} testId="section-select">
                Select
              </Button>
              <Button size={size} icon={CopyPlus} onClick={() => onDuplicate(section)} testId="section-duplicate">
                Duplicate
              </Button>
            </div>
          </div>
        </>
      )}
      <Divider vertical={false} />
      <div>
        <FieldLabel htmlFor="bar-note">Performance note · bar {barIndex + 1}</FieldLabel>
        <div className="flex gap-1.5">
          <input
            id="bar-note"
            value={note}
            maxLength={BAR_NOTE_MAX}
            placeholder="e.g. let the chord ring"
            data-testid="bar-note"
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') saveNote();
            }}
            className={cx(inputClass, !touch && 'h-9')}
          />
          <Button size={size} variant="primary" onClick={saveNote} disabled={(bar.note ?? '') === note.trim()} testId="bar-note-save">
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ rename / colour

interface RenameDialogProps {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  onClose: () => void;
  onSubmit: (value: string) => void;
}

export function RenameDialog({ open, title, label, initial, onClose, onSubmit }: RenameDialogProps) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (open) setValue(initial);
  }, [open, initial]);
  const submit = () => {
    const v = value.trim();
    if (v) onSubmit(v);
    onClose();
  };
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      width="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} size="lg">
            Cancel
          </Button>
          <Button variant="primary" size="lg" onClick={submit} disabled={!value.trim()}>
            Save
          </Button>
        </div>
      }
    >
      <FieldLabel htmlFor="rename-input">{label}</FieldLabel>
      <input
        id="rename-input"
        autoFocus
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') submit();
        }}
        onFocus={(e) => e.target.select()}
        className={inputClass}
      />
    </Dialog>
  );
}

interface ColorDialogProps {
  open: boolean;
  trackName: string;
  value: string;
  onClose: () => void;
  onSelect: (color: string) => void;
}

export function ColorDialog({ open, trackName, value, onClose, onSelect }: ColorDialogProps) {
  return (
    <Dialog open={open} title={`Colour · ${trackName}`} onClose={onClose} width="sm">
      <div className="grid grid-cols-5 gap-3 py-1">
        {TRACK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            aria-pressed={c === value}
            onClick={() => {
              onSelect(c);
              onClose();
            }}
            className={cx('aspect-square w-full rounded-[3px] ring-offset-2 ring-offset-ink-900', c === value ? 'ring-2 ring-zinc-50' : 'hover:ring-2 hover:ring-ink-500')}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------------ shortcuts

/** Key combos per action; '|' separates alternatives (shown as "/"). */
const SHORTCUTS: [string, string[]][] = [
  ['Play / pause', ['Space']],
  ['Go to start', ['Home']],
  ['Loop selected bar', ['C']],
  ['Metronome', ['K']],
  ['Synth keyboard (open / close)', ['Shift', 'K']],
  ['Keyboard notes (while it is open)', ['Z', '…', 'M', '|', 'Q', '…', 'I']],
  ['Undo', ['Ctrl', 'Z']],
  ['Redo', ['Ctrl', 'Y']],
  ['Save project file', ['Ctrl', 'S']],
  ['Select several bars', ['Shift', 'click']],
  ['Copy bars (all tracks) / this track only', ['Ctrl', 'C', '|', 'Ctrl', 'Shift', 'C']],
  ['Paste over the selection / insert before it', ['Ctrl', 'V', '|', 'Ctrl', 'Shift', 'V']],
  ['Duplicate the selected bars', ['Ctrl', 'D']],
  ['Move cursor', ['←', '→', '↑', '↓']],
  ['Enter fret (two digits for 10–24)', ['0', '…', '9']],
  ['Power chord / with octave', ['P', '|', 'O']],
  ['Repeat previous beat', ['/']],
  ['Longer / shorter note', ['+', '−']],
  ['Dotted / triplet', ['.', 'T']],
  ['Rest', ['R']],
  ['Palm mute · dead note · hammer-on', ['M', 'X', 'H']],
  ['Bend (again: ½ · Full · 1½ · Pre · off)', ['B']],
  ['Slide · vibrato · tremolo picking', ['S', 'V', 'Q']],
  ['Harmonic / pinch harmonic', ['N', '|', 'Shift', 'N']],
  ['Tie / let ring', ['L', '|', 'Shift', 'L']],
  ['Tapping', ['Shift', 'T']],
  ['Insert beat', ['Enter']],
  ['Delete note / beat', ['Del']],
  ['Show this list', ['?']],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} title="Keyboard shortcuts" onClose={onClose} width="md">
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-sm">
        {SHORTCUTS.map(([name, keys]) => (
          <div key={name} className="contents">
            <dt className="text-mist-300">{name}</dt>
            <dd className="flex items-center justify-end gap-1">
              {keys.map((k, i) => (k === '|' ? <span key={i} className="px-0.5 text-mist-500">/</span> : <Kbd key={i}>{k}</Kbd>))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------------ new project

export interface NewProjectValues {
  title: string;
  bpm: number;
  numerator: TimeSigNumerator;
  denominator: TimeSigDenominator;
}

const METERS: readonly [number, number][] = [
  [4, 4],
  [3, 4],
  [6, 8],
  [5, 4],
  [7, 8],
];

export function NewProjectDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (v: NewProjectValues) => void }) {
  const [title, setTitle] = useState('');
  const [bpm, setBpm] = useState('120');
  const [meter, setMeter] = useState('4/4');
  useEffect(() => {
    if (open) {
      setTitle('');
      setBpm('120');
      setMeter('4/4');
    }
  }, [open]);
  const submit = () => {
    const [n, d] = meter.split('/').map(Number);
    const parsed = Number.parseInt(bpm, 10);
    onCreate({
      title: title.trim() || 'Untitled song',
      bpm: clampBpm(Number.isFinite(parsed) ? parsed : 120),
      numerator: n as TimeSigNumerator,
      denominator: d as TimeSigDenominator,
    });
  };
  return (
    <Dialog
      open={open}
      title="New empty project"
      onClose={onClose}
      width="sm"
      testId="new-project-dialog"
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} size="lg">
            Cancel
          </Button>
          <Button variant="primary" size="lg" onClick={submit} testId="create-project">
            Create project
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div>
          <FieldLabel htmlFor="np-title">Song title</FieldLabel>
          <input id="np-title" autoFocus value={title} placeholder="Untitled song" maxLength={80} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </div>
        <div>
          <FieldLabel htmlFor="np-bpm">Tempo (BPM)</FieldLabel>
          <input
            id="np-bpm"
            inputMode="numeric"
            value={bpm}
            title={`${MIN_BPM}–${MAX_BPM} BPM`}
            onChange={(e) => setBpm(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
            onBlur={() => {
              const parsed = Number.parseInt(bpm, 10);
              setBpm(String(clampBpm(Number.isFinite(parsed) ? parsed : 120)));
            }}
            className={cx(inputClass, 'font-mono')}
          />
        </div>
        <div>
          <FieldLabel>Time signature</FieldLabel>
          <Segmented
            ariaLabel="Time signature"
            size="lg"
            fullWidth
            value={meter}
            onChange={setMeter}
            options={METERS.map(([n, d]) => ({ value: `${n}/${d}`, label: `${n}/${d}` }))}
          />
        </div>
        <p className="text-xs text-mist-400">Starts with 8 bars and an electric guitar, a bass and a drum track. You can add or remove tracks later.</p>
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}
