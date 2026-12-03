import { Copy, MoreHorizontal, Palette, Pencil, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { DRUM_VOICES } from '../../constants/presets';
import { usePlayheadSelector, type PlayheadPosition } from '../../state/playhead';
import { isDrumTrack, type Bar, type Song, type Track } from '../../types/song';
import { barTicks, beatTicks } from '../../utils/timing';
import { IconButton, MenuButton, cx } from '../ui';
import { InstrumentIcon, trackSubtitle } from './trackInfo';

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
  onTrackChange: (id: string, patch: Partial<Pick<Track, 'muted' | 'solo'>>) => void;
  onRename: (id: string) => void;
  onRecolor: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddTrack: () => void;
  onAddBarAtEnd: () => void;
  /** Extra controls on the left of the header row (e.g. the bar menu). */
  toolbar?: ReactNode;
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
      <g fill="#262930">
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
          rx={5}
          fill={track.color}
          fillOpacity={muted ? 0.08 : active ? 0.3 : 0.2}
          stroke={track.color}
          strokeOpacity={muted ? 0.25 : 0.7}
          strokeWidth={1}
        />
      ))}
      <g fill={muted ? '#6b707c' : '#f1f2f4'} fillOpacity={muted ? 0.5 : 0.85}>
        {shape.marks.map((m, i) => (
          <rect key={i} x={m.x} y={m.y - 1} width={m.w} height={2.5} rx={1} />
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
    <div className="pointer-events-none absolute top-0 z-20 w-0.5 bg-go-400 shadow-[0_0_6px_rgba(74,222,128,0.7)]" style={{ left: x, height }} data-playhead-x={x} />
  );
}

export function Arrangement(props: ArrangementProps) {
  const { song, activeTrackId, selectedBar, selection, loop, zoom, touch, compact } = props;
  const selStart = g0(selection.start);
  const selEnd = g0(selection.end);
  function g0(v: number) {
    return Math.max(0, Math.min(song.bars.length - 1, v));
  }
  const rulerDrag = useRef<{ anchor: number; moved: boolean } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerW = compact ? 148 : 236;
  const laneH = compact ? 60 : touch ? 60 : 52;
  const rulerH = touch ? 36 : 30;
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

  const zoomControls = (
    <div className="flex items-center">
      <IconButton icon={ZoomOut} label="Zoom out" size="sm" disabled={zoom <= 0} onClick={() => props.onZoom(zoom - 1)} />
      <IconButton icon={ZoomIn} label="Zoom in" size="sm" disabled={zoom >= ZOOM_LEVELS.length - 1} onClick={() => props.onZoom(zoom + 1)} />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-ink-950">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-900 px-2">
        <span className="pl-1 text-sm font-semibold text-zinc-100">Tracks</span>
        <span className="text-xs text-mist-500">{song.tracks.length}</span>
        <div className="flex-1" />
        {props.toolbar}
        {zoomControls}
      </div>
      <div ref={scrollRef} className="touch-pan relative min-h-0 flex-1 overflow-auto overscroll-contain" data-testid="arrangement">
        <div className="relative" style={{ width: headerW + g.total + 56, minHeight: contentH }}>
          {/* Ruler */}
          <div className="sticky top-0 z-30 flex border-b border-ink-700 bg-ink-900" style={{ height: rulerH }}>
            <div className="sticky left-0 z-10 shrink-0 border-r border-ink-700 bg-ink-900" style={{ width: headerW }} />
            <div
              className="relative touch-none"
              style={{ width: g.total }}
              data-testid="ruler"
              onPointerDown={(e) => {
                if (e.button !== 0 || (e.target as HTMLElement).closest('[data-no-drag]')) return;
                const bar = barAt(e.clientX, e.currentTarget);
                if (e.shiftKey) {
                  props.onSelectRange(selectedBar, bar);
                  return;
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                rulerDrag.current = { anchor: bar, moved: false };
                props.onSelectBar(bar);
              }}
              onPointerMove={(e) => {
                const d = rulerDrag.current;
                if (!d) return;
                const bar = barAt(e.clientX, e.currentTarget);
                if (bar !== d.anchor || d.moved) {
                  d.moved = true;
                  props.onSelectRange(d.anchor, bar);
                }
              }}
              onPointerUp={() => {
                rulerDrag.current = null;
              }}
              onPointerCancel={() => {
                rulerDrag.current = null;
              }}
            >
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
                    title={`Bar ${i + 1} · ${bar.numerator}/${bar.denominator}${bar.tempoOverride ? ` · ${bar.tempoOverride} BPM` : ''}`}
                    className={cx(
                      'absolute top-0 flex h-full items-end gap-1 border-l px-1 pb-1 text-left',
                      selected ? 'border-brand-500 text-zinc-50' : 'border-ink-700 text-mist-400 hover:text-zinc-100',
                    )}
                    style={{ left: g.starts[i], width: g.widths[i] }}
                  >
                    {selected && loop && <span className="absolute inset-x-0 top-0 h-1.5 bg-brand-500" aria-label="Looping" />}
                    {selected && !loop && <span className="absolute inset-x-0 top-0 h-1 bg-brand-500/50" />}
                    <span className={cx('font-mono text-[11px] tabular-nums', selected && 'font-semibold')}>{i + 1}</span>
                    {sigChange && g.widths[i] >= 40 && <span className="font-mono text-[10px] text-mist-500">{`${bar.numerator}/${bar.denominator}`}</span>}
                    {bar.tempoOverride !== undefined && g.widths[i] >= 64 && <span className="font-mono text-[10px] text-brand-400">♩{bar.tempoOverride}</span>}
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
                className="absolute top-1 flex h-[22px] w-9 items-center justify-center rounded-md text-mist-400 ring-1 ring-ink-700 hover:bg-ink-800 hover:text-zinc-50"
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
                  className={cx('relative shrink-0 cursor-pointer border-b border-ink-800', active ? 'bg-ink-900' : 'bg-ink-950')}
                  style={{ width: g.total, height: laneH }}
                  onClick={(e) => onLaneClick(e, track.id)}
                  data-lane={track.id}
                >
                  <div className="pointer-events-none absolute inset-0">
                    <Lane track={track} bars={song.bars} g={g} height={laneH} active={active} />
                  </div>
                  {active && (
                    <div
                      className="pointer-events-none absolute top-1 bottom-1 rounded-md ring-2 ring-brand-500"
                      style={{ left: (g.starts[selStart] ?? 0) + 1, width: (g.starts[selEnd] ?? 0) + (g.widths[selEnd] ?? 0) - (g.starts[selStart] ?? 0) - 2 }}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {/* Add track row */}
          <div className="flex" style={{ height: laneH }}>
            <div className="sticky left-0 z-10 flex shrink-0 items-center border-r border-ink-700 bg-ink-950 px-2" style={{ width: headerW }}>
              <button
                type="button"
                onClick={props.onAddTrack}
                data-testid="add-track"
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-ink-600 text-sm font-medium text-mist-300 hover:bg-ink-800 hover:text-zinc-50"
              >
                <Plus size={16} /> Add track
              </button>
            </div>
            <div className="flex items-center px-3 text-xs text-mist-500">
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
        'flex shrink-0 items-center justify-center rounded-md text-[11px] font-bold',
        compact ? 'h-8 w-9' : 'h-[22px] w-7',
        on ? onClass : 'bg-ink-800 text-mist-400 ring-1 ring-inset ring-ink-700 hover:text-zinc-100',
      )}
    >
      {label}
    </button>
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
        'sticky left-0 z-10 flex shrink-0 cursor-pointer items-center gap-2 border-r border-b border-ink-700 pr-1 pl-3',
        active ? 'bg-ink-800' : 'bg-ink-900 hover:bg-ink-850',
      )}
      style={{ width }}
    >
      <span className="absolute top-0 bottom-0 left-0 w-1" style={{ backgroundColor: track.color }} />
      {!compact && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `${track.color}26`, color: track.color }}>
          <InstrumentIcon type={track.instrumentType} size={16} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div data-testid={`track-name-${track.name}`} className={cx('truncate text-[13px] leading-4 font-semibold', track.muted ? 'text-mist-500' : 'text-zinc-50')}>
          {track.name}
        </div>
        <div className="flex items-center gap-1">
          {ms('M', track.muted, () => onChange({ muted: !track.muted }), 'bg-amber-400 text-ink-950', 'Mute')}
          {ms('S', track.solo, () => onChange({ solo: !track.solo }), 'bg-go-500 text-ink-950', 'Solo')}
        </div>
      </div>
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
    </div>
  );
}
