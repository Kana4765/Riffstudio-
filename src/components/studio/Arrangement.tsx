import { Copy, CopyPlus, Flag, MoreHorizontal, Palette, Pencil, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { DRUM_VOICES } from '../../constants/presets';
import { usePlayheadSelector, type PlayheadPosition } from '../../state/playhead';
import { isDrumTrack, type Bar, type Song, type Track } from '../../types/song';
import { listSections, type SongSection } from '../../utils/songOps';
import { barTicks, beatTicks } from '../../utils/timing';
import { IconButton, MenuButton, cx, type MenuEntry } from '../ui';
import { InstrumentIcon, trackSubtitle, trackTag } from './trackInfo';

export const ZOOM_LEVELS = [10, 14, 18, 24, 32, 44] as const;

interface ArrangementProps {
  song: Song;
  activeTrackId: string;
  selectedBar: number;
  /** Selected bars (inclusive); `start === end` for a single bar. */
  selection: { start: number; end: number };
  loop: boolean;
  /** Index into ZOOM_LEVELS (pixels per quarter note). */
  zoom: number;
  onZoom: (zoom: number) => void;
  touch: boolean;
  /** Narrow track headers (phones). */
  compact: boolean;
  onSelect: (trackId: string, barIndex: number) => void;
  /** Double-click / second tap on the selected bar. */
  onOpen: (trackId: string, barIndex: number) => void;
  onSelectBar: (barIndex: number) => void;
  /** Range selection: `anchor` stays the cursor bar, `end` is the other end. */
  onSelectRange: (anchor: number, end: number) => void;
  /** Click-to-seek: a click on a bar number (or the end of a drag-select) moves the playhead to that bar. */
  onSeek: (barIndex: number) => void;
  onTrackChange: (id: string, patch: Partial<Pick<Track, 'muted' | 'solo'>>) => void;
  onRename: (id: string) => void;
  onRecolor: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddTrack: () => void;
  onAddBarAtEnd: () => void;
  /** Click on a section in the ruler or the Sections menu: select its bars. */
  onSelectSection: (section: SongSection) => void;
  onDuplicateSection: (section: SongSection) => void;
  /** Extra controls on the left of the header row (e.g. the bar menu). */
  toolbar?: ReactNode;
}

/** Height of the ruler's section / note lane (only shown once the song has a marker or a note). */
export const LABEL_LANE_H = 18;

export function hasBarLabels(bars: readonly Bar[]): boolean {
  return bars.some((b) => b.section || b.note);
}

const DRUM_ROW = new Map<number, number>(DRUM_VOICES.map((v, i) => [v.note, i]));

interface Geometry {
  pxPerTick: number;
  starts: number[];
  widths: number[];
  total: number;
}

function geometry(bars: Bar[], quarterPx: number): Geometry {
  const pxPerTick = quarterPx / 480;
  const starts: number[] = [];
  const widths: number[] = [];
  let x = 0;
  for (const bar of bars) {
    starts.push(x);
    const w = Math.max(24, barTicks(bar) * pxPerTick);
    widths.push(w);
    x += w;
  }
  return { pxPerTick, starts, widths, total: x };
}

interface LaneShape {
  regions: { x: number; w: number }[];
  marks: { x: number; y: number; w: number }[];
}

/** Regions (runs of bars with content) and the notes / hits inside them, in lane coordinates. */
function laneShape(track: Track, bars: Bar[], g: Geometry, laneH: number): LaneShape {
  const filled = new Set<number>();
  const marks: LaneShape['marks'] = [];
  const top = 9;
  const usable = laneH - top * 2;
  if (isDrumTrack(track)) {
    for (const hit of track.hits) {
      const bar = bars[hit.barIndex];
      if (!bar || hit.tickOffset >= barTicks(bar)) continue;
      filled.add(hit.barIndex);
      const row = DRUM_ROW.get(hit.midiNote) ?? 0;
      marks.push({ x: g.starts[hit.barIndex] + hit.tickOffset * g.pxPerTick, y: top + (row / (DRUM_VOICES.length - 1)) * usable, w: 2 });
    }
  } else {
    const byBar = new Map<number, typeof track.beats>();
    for (const beat of track.beats) {
      const list = byBar.get(beat.barIndex);
      if (list) list.push(beat);
      else byBar.set(beat.barIndex, [beat]);
    }
    const strings = Math.max(2, track.tuning.length);
    for (const [barIndex, beats] of byBar) {
      const bar = bars[barIndex];
      if (!bar) continue;
      const total = barTicks(bar);
      beats.sort((a, b) => a.position - b.position);
      let tick = 0;
      for (const beat of beats) {
        const len = beatTicks(beat);
        if (tick >= total) break;
        if (!beat.isRest && beat.notes.length > 0) {
          filled.add(barIndex);
          const w = Math.max(2, Math.min(len, total - tick) * g.pxPerTick - 1);
          for (const n of beat.notes) {
            marks.push({ x: g.starts[barIndex] + tick * g.pxPerTick, y: top + ((n.stringIndex - 1) / (strings - 1)) * usable, w });
          }
        }
        tick += len;
      }
    }
  }
  const regions: LaneShape['regions'] = [];
  let runStart = -1;
  for (let i = 0; i <= bars.length; i++) {
    const has = i < bars.length && filled.has(i);
    if (has && runStart < 0) runStart = i;
    if (!has && runStart >= 0) {
      const end = i - 1;
      regions.push({ x: g.starts[runStart] + 1, w: g.starts[end] + g.widths[end] - g.starts[runStart] - 2 });
      runStart = -1;
    }
  }
  return { regions, marks };
}

const Lane = memo(function Lane({ track, bars, g, height, active }: { track: Track; bars: Bar[]; g: Geometry; height: number; active: boolean }) {
  const shape = useMemo(() => laneShape(track, bars, g, height), [track, bars, g, height]);
  const muted = track.muted;
  return (
    <svg width={g.total} height={height} className="block" aria-hidden>
      <g className="fill-ink-750">
        {g.starts.map((x, i) => (
          <rect key={i} x={x} y={0} width={1} height={height} />
        ))}
      </g>
      {shape.regions.map((r, i) => (
        <rect
          key={i}
          x={r.x}
          y={4}
          width={Math.max(2, r.w)}
          height={height - 8}
          rx={2}
          fill={track.color}
          fillOpacity={muted ? 0.08 : active ? 0.3 : 0.2}
          stroke={track.color}
          strokeOpacity={muted ? 0.25 : 0.7}
          strokeWidth={1}
        />
      ))}
      <g className={muted ? 'fill-mist-500' : 'fill-zinc-100'} fillOpacity={muted ? 0.5 : 0.85}>
        {shape.marks.map((m, i) => (
          <rect key={i} x={m.x} y={m.y - 1} width={m.w} height={2.5} />
        ))}
      </g>
    </svg>
  );
});

function PlayheadLine({ g, height }: { g: Geometry; height: number }) {
  const selector = useCallback(
    (p: PlayheadPosition | null) => (p && g.starts[p.barIndex] !== undefined ? Math.round(g.starts[p.barIndex] + p.tickInBar * g.pxPerTick) : -1),
    [g],
  );
  const x = usePlayheadSelector(selector);
  if (x < 0) return null;
  return (
    <div className="pointer-events-none absolute top-0 z-20 w-px bg-go-400" style={{ left: x, height }} data-playhead-x={x} />
  );
}

export function Arrangement(props: ArrangementProps) {
  const { song, activeTrackId, selectedBar, selection, loop, zoom, touch, compact } = props;
  const selStart = g0(selection.start);
  const selEnd = g0(selection.end);
  function g0(v: number) {
    return Math.max(0, Math.min(song.bars.length - 1, v));
  }
  const rulerDrag = useRef<{ anchor: number; moved: boolean; last: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerW = compact ? 148 : 252;
  const laneH = compact ? 60 : touch ? 60 : 52;
  const sections = useMemo(() => listSections(song.bars), [song.bars]);
  const labelH = hasBarLabels(song.bars) ? LABEL_LANE_H : 0;
  const rulerH = (touch ? 36 : 30) + labelH;
  const quarterPx = ZOOM_LEVELS[Math.max(0, Math.min(ZOOM_LEVELS.length - 1, zoom))];
  const g = useMemo(() => geometry(song.bars, quarterPx), [song.bars, quarterPx]);
  const contentH = rulerH + song.tracks.length * laneH + laneH;
  const lastTap = useRef<{ key: string; time: number } | null>(null);

  // Keep the selected bar visible.
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const x = g.starts[selectedBar] ?? 0;
    const w = g.widths[selectedBar] ?? 0;
    const viewLeft = sc.scrollLeft;
    const viewW = sc.clientWidth - headerW;
    if (x < viewLeft || x + w > viewLeft + viewW) sc.scrollTo({ left: Math.max(0, x - viewW / 3), behavior: 'smooth' });
  }, [selectedBar, g, headerW]);

  // Follow the playhead.
  const playBar = usePlayheadSelector(useCallback((p: PlayheadPosition | null) => (p ? p.barIndex : -1), []));
  useEffect(() => {
    if (playBar < 0) return;
    const sc = scrollRef.current;
    if (!sc) return;
    const x = g.starts[playBar] ?? 0;
    const viewW = sc.clientWidth - headerW;
    if (x < sc.scrollLeft || x + (g.widths[playBar] ?? 0) > sc.scrollLeft + viewW) sc.scrollTo({ left: Math.max(0, x - 16), behavior: 'smooth' });
  }, [playBar, g, headerW]);

  const barAt = (clientX: number, el: HTMLElement): number => {
    const x = clientX - el.getBoundingClientRect().left;
    let idx = 0;
    for (let i = 0; i < g.starts.length; i++) if (g.starts[i] <= x) idx = i;
    return idx;
  };

  const onLaneClick = (e: MouseEvent<HTMLDivElement>, trackId: string) => {
    const bar = barAt(e.clientX, e.currentTarget);
    if (e.shiftKey) {
      props.onSelectRange(selectedBar, bar);
      return;
    }
    const key = `${trackId}:${bar}`;
    const now = performance.now();
    const isRepeat = lastTap.current?.key === key && now - lastTap.current.time < 450;
    const alreadySelected = trackId === activeTrackId && bar === selectedBar;
    lastTap.current = { key, time: now };
    if (isRepeat || (touch && alreadySelected)) props.onOpen(trackId, bar);
    else props.onSelect(trackId, bar);
  };

  const current = sections.find((s) => selectedBar >= s.start && selectedBar <= s.end);
  const sectionItems: MenuEntry[] = sections.length
    ? [
        { heading: 'Jump to and select' },
        ...sections.map(
          (s, i): MenuEntry => ({
            label: s.name,
            hint: s.start === s.end ? `${s.start + 1}` : `${s.start + 1}–${s.end + 1}`,
            checked: selection.start === s.start && selection.end === s.end,
            onSelect: () => props.onSelectSection(s),
            testId: `sections-item-${i}`,
          }),
        ),
        ...(current
          ? ([{ separator: true }, { label: `Duplicate ${current.name}`, icon: CopyPlus, onSelect: () => props.onDuplicateSection(current), testId: 'sections-duplicate' }] as MenuEntry[])
          : []),
      ]
    : [{ heading: 'No sections yet' }, { label: 'Add one from the bar menu: Section marker & note', disabled: true, onSelect: () => undefined }];

  const zoomControls = (
    <div className="flex items-center">
      <IconButton icon={ZoomOut} label="Zoom out" size="sm" disabled={zoom <= 0} onClick={() => props.onZoom(zoom - 1)} />
      <IconButton icon={ZoomIn} label="Zoom in" size="sm" disabled={zoom >= ZOOM_LEVELS.length - 1} onClick={() => props.onZoom(zoom + 1)} />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-ink-950">
      <div className={cx('hi flex shrink-0 items-center gap-2 border-b border-line bg-ink-900 px-2', touch ? 'h-11' : 'h-10')}>
        <span className="micro pl-1 text-mist-300">Tracks</span>
        <span className="digits text-[11px] text-mist-500">{song.tracks.length}</span>
        <div className="flex-1" />
        {props.toolbar}
        <MenuButton label="Sections" icon={Flag} items={sectionItems} size={touch ? 'lg' : 'sm'} testId="sections-menu" />
        {zoomControls}
      </div>
      <div ref={scrollRef} className="touch-pan relative min-h-0 flex-1 overflow-auto overscroll-contain" data-testid="arrangement">
        <div className="relative" style={{ width: headerW + g.total + 56, minHeight: contentH }}>
          {/* Ruler */}
          <div className="sticky top-0 z-30 flex border-b border-line bg-ink-900" style={{ height: rulerH }}>
            <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-ink-900" style={{ width: headerW }} />
            <div
              className="relative touch-none"
              style={{ width: g.total }}
              data-testid="ruler"
              onPointerDown={(e) => {
                if (e.button !== 0 || (e.target as HTMLElement).closest('[data-no-drag]')) return;
                const bar = barAt(e.clientX, e.currentTarget);
                if (e.shiftKey) {
                  props.onSelectRange(selectedBar, bar);
                  props.onSeek(Math.min(selectedBar, bar));
                  return;
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                rulerDrag.current = { anchor: bar, moved: false, last: bar };
                props.onSelectBar(bar);
              }}
              onPointerMove={(e) => {
                const d = rulerDrag.current;
                if (!d) return;
                const bar = barAt(e.clientX, e.currentTarget);
                if (bar !== d.anchor || d.moved) {
                  d.moved = true;
                  d.last = bar;
                  props.onSelectRange(d.anchor, bar);
                }
              }}
              onPointerUp={() => {
                // Seek once the click or drag is complete (never mid-drag): a drag-select jumps to its first bar.
                const d = rulerDrag.current;
                rulerDrag.current = null;
                if (d) props.onSeek(d.moved ? Math.min(d.anchor, d.last) : d.anchor);
              }}
              onPointerCancel={() => {
                rulerDrag.current = null;
              }}
            >
              {labelH > 0 &&
                sections.map((s, i) => {
                  const x = g.starts[s.start];
                  const w = g.starts[s.end] + g.widths[s.end] - x;
                  const on = selection.start === s.start && selection.end === s.end;
                  return (
                    <button
                      key={`${s.start}-${s.name}`}
                      type="button"
                      data-no-drag
                      data-testid={`section-flag-${i}`}
                      title={`${s.name} · bars ${s.start + 1}–${s.end + 1} · click to select`}
                      onClick={() => props.onSelectSection(s)}
                      className={cx(
                        'absolute top-0 flex items-center overflow-hidden border-l-2 border-brand-500 px-1 text-left text-[10px] font-semibold tracking-wide whitespace-nowrap uppercase',
                        on ? 'bg-brand-500/25 text-brand-300' : 'bg-brand-500/[0.08] text-brand-400 hover:bg-brand-500/15',
                      )}
                      style={{ left: x, width: w, height: labelH - 2 }}
                    >
                      {s.name}
                    </button>
                  );
                })}
              {song.bars.map((bar, i) => {
                const prev = song.bars[i - 1];
                const sigChange = !prev || prev.numerator !== bar.numerator || prev.denominator !== bar.denominator;
                const selected = i >= selStart && i <= selEnd;
                return (
                  <button
                    key={bar.index}
                    type="button"
                    // Mouse and touch go through the ruler's pointer handlers (click or drag); this handles the keyboard.
                    onClick={(e) => {
                      if (e.detail === 0) props.onSelectBar(i);
                    }}
                    title={`Bar ${i + 1} · ${bar.numerator}/${bar.denominator}${bar.tempoOverride ? ` · ${bar.tempoOverride} BPM` : ''}${bar.note ? ` · ${bar.note}` : ''}`}
                    className={cx(
                      'absolute bottom-0 flex items-end gap-1 overflow-hidden border-l px-1 pb-1 text-left',
                      selected ? 'border-brand-500 text-zinc-50' : 'border-line text-mist-500 hover:text-zinc-100',
                    )}
                    style={{ left: g.starts[i], width: g.widths[i], top: labelH }}
                  >
                    {selected && loop && <span className="absolute inset-x-0 top-0 h-1.5 bg-brand-500" aria-label="Looping" />}
                    {selected && !loop && <span className="absolute inset-x-0 top-0 h-1 bg-brand-500/50" />}
                    <span className={cx('digits text-[11px]', selected && 'font-semibold')}>{i + 1}</span>
                    {sigChange && g.widths[i] >= 40 && <span className="digits text-[10px] text-mist-500">{`${bar.numerator}/${bar.denominator}`}</span>}
                    {bar.tempoOverride !== undefined && g.widths[i] >= 64 && <span className="digits text-[10px] text-brand-400">♩{bar.tempoOverride}</span>}
                    {bar.note && (
                      <span className="min-w-0 truncate text-[10px] text-warn-300" data-testid={`bar-note-${i}`}>
                        {g.widths[i] >= 56 ? bar.note : '•'}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={props.onAddBarAtEnd}
                data-no-drag
                title="Add a bar at the end"
                aria-label="Add a bar at the end"
                data-testid="add-bar-end"
                className="hi absolute top-1 flex h-[22px] w-9 items-center justify-center rounded-sm bg-ink-850 text-mist-400 ring-1 ring-line hover:bg-ink-800 hover:text-zinc-50"
                style={{ left: g.total + 6 }}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {/* Tracks */}
          {song.tracks.map((track) => {
            const active = track.id === activeTrackId;
            return (
              <div key={track.id} className="flex" style={{ height: laneH }} data-track-row={track.id}>
                <TrackHeader
                  track={track}
                  active={active}
                  width={headerW}
                  compact={compact}
                  onlyTrack={song.tracks.length <= 1}
                  onSelect={() => props.onSelect(track.id, selectedBar)}
                  onChange={(patch) => props.onTrackChange(track.id, patch)}
                  onRename={() => props.onRename(track.id)}
                  onRecolor={() => props.onRecolor(track.id)}
                  onDuplicate={() => props.onDuplicate(track.id)}
                  onDelete={() => props.onDelete(track.id)}
                />
                <div
                  className={cx('relative shrink-0 cursor-pointer border-b border-line-soft', active ? 'bg-ink-900' : 'bg-ink-950')}
                  style={{ width: g.total, height: laneH }}
                  onClick={(e) => onLaneClick(e, track.id)}
                  data-lane={track.id}
                >
                  <div className="pointer-events-none absolute inset-0">
                    <Lane track={track} bars={song.bars} g={g} height={laneH} active={active} />
                  </div>
                  {active && (
                    <div
                      className="pointer-events-none absolute top-1 bottom-1 rounded-[2px] ring-2 ring-brand-500"
                      style={{ left: (g.starts[selStart] ?? 0) + 1, width: (g.starts[selEnd] ?? 0) + (g.widths[selEnd] ?? 0) - (g.starts[selStart] ?? 0) - 2 }}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {/* Add track row */}
          <div className="flex" style={{ height: laneH }}>
            <div className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-ink-950 px-2" style={{ width: headerW }}>
              <button
                type="button"
                onClick={props.onAddTrack}
                data-testid="add-track"
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-[13px] font-medium text-mist-300 hover:border-mist-500 hover:bg-white/[0.03] hover:text-zinc-50"
              >
                <Plus size={16} /> Add track
              </button>
            </div>
            {/* Sticky to the visible area so the hint wraps inside the viewport instead of running off the right edge. */}
            <div className="sticky flex items-center px-3 py-1 text-[11px] leading-snug text-mist-500" style={{ left: headerW, width: `min(${g.total + 56}px, calc(100vw - ${headerW}px))` }}>
              {touch
                ? 'Tap a bar to select it, tap again to edit · drag along the bar numbers to select several'
                : 'Click a bar to select it, double-click to edit · drag along the bar numbers (or Shift+click) to select several'}
            </div>
          </div>

          <div className="pointer-events-none absolute top-0 bottom-0" style={{ left: headerW }}>
            <div
              className="absolute border-x border-brand-500/30 bg-brand-500/[0.06]"
              style={{
                left: g.starts[selStart] ?? 0,
                width: (g.starts[selEnd] ?? 0) + (g.widths[selEnd] ?? 0) - (g.starts[selStart] ?? 0),
                top: rulerH,
                height: song.tracks.length * laneH,
              }}
            />
            <PlayheadLine g={g} height={contentH} />
          </div>
        </div>
      </div>
    </div>
  );
}

interface TrackHeaderProps {
  track: Track;
  active: boolean;
  width: number;
  compact: boolean;
  onlyTrack: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<Pick<Track, 'muted' | 'solo'>>) => void;
  onRename: () => void;
  onRecolor: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

function TrackHeader({ track, active, width, compact, onlyTrack, onSelect, onChange, onRename, onRecolor, onDuplicate, onDelete }: TrackHeaderProps) {
  const ms = (label: 'M' | 'S', on: boolean, toggle: () => void, onClass: string, title: string) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cx(
        'flex shrink-0 items-center justify-center rounded-[3px] font-bold',
        compact ? 'h-8 w-9 text-[11px]' : 'h-[22px] w-[22px] text-[10px]',
        on ? onClass : 'hi bg-ink-850 text-mist-400 ring-1 ring-inset ring-line hover:text-zinc-100',
      )}
    >
      {label}
    </button>
  );
  const mute = ms('M', track.muted, () => onChange({ muted: !track.muted }), 'bg-brand-500 text-on-brand', 'Mute');
  const solo = ms('S', track.solo, () => onChange({ solo: !track.solo }), 'bg-go-500 text-ink-950', 'Solo');
  const menu = (
    <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <MenuButton
        label={`${track.name} options`}
        icon={MoreHorizontal}
        size="sm"
        align="start"
        items={[
          { label: 'Rename…', icon: Pencil, onSelect: onRename },
          { label: 'Colour…', icon: Palette, onSelect: onRecolor },
          { label: 'Duplicate', icon: Copy, onSelect: onDuplicate },
          { separator: true },
          { label: 'Delete track', icon: Trash2, onSelect: onDelete, danger: true, disabled: onlyTrack },
        ]}
      />
    </div>
  );
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onDoubleClick={onRename}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onSelect();
      }}
      aria-label={`${track.name}${active ? ' (selected)' : ''}`}
      data-testid={`track-${track.name}`}
      title={trackSubtitle(track)}
      className={cx(
        'sticky left-0 z-10 flex shrink-0 cursor-pointer items-center gap-2 border-r border-b border-line pr-1 pl-3',
        active ? 'bg-ink-800 shadow-[inset_-2px_0_0_var(--color-brand-500)]' : 'bg-ink-900 hover:bg-ink-850',
      )}
      style={{ width }}
    >
      {/* Full-height channel colour bar. */}
      <span className="absolute top-0 bottom-0 left-0 w-[3px]" style={{ backgroundColor: track.color }} />
      {!compact && (
        <span className="flex w-4 shrink-0 justify-center" style={{ color: track.color }}>
          <InstrumentIcon type={track.instrumentType} size={15} />
        </span>
      )}
      <div className={cx('flex min-w-0 flex-1 flex-col', compact ? 'gap-1' : 'gap-0.5')}>
        <div data-testid={`track-name-${track.name}`} className={cx('truncate text-[13px] leading-4 font-semibold', track.muted ? 'text-mist-500' : 'text-zinc-50')}>
          {track.name}
        </div>
        {compact ? (
          // Phones: the name gets the full width; mute, solo and the menu share the row below.
          <div className="flex items-center gap-1">
            {mute}
            {solo}
            <span className="flex-1" />
            {menu}
          </div>
        ) : (
          <div className="micro truncate text-mist-500">{trackTag(track)}</div>
        )}
      </div>
      {!compact && (
        <div className="flex shrink-0 items-center gap-0.5">
          {mute}
          {solo}
        </div>
      )}
      {!compact && menu}
    </div>
  );
}
