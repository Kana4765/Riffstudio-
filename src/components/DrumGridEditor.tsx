import { ChevronDown, Drum, Play } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { DRUM_VOICES } from '../constants/presets';
import { usePlayheadSelector, type PlayheadPosition } from '../state/playhead';
import { isChokeable, type DrumHit, type DrumMidiNote, type DrumTrack, type Song } from '../types/song';
import { GROOVES, toggleChoke, type GrooveId } from '../utils/songOps';
import { barTicks, uid } from '../utils/timing';
import { MenuButton, Segmented, ToolButton, ToolGroup, cx } from './ui';

export type GridResolution = '1/8' | '1/16' | '1/16T' | '1/32';

export const GRID_TICKS: Record<GridResolution, number> = {
  '1/8': 240,
  '1/16': 120,
  '1/16T': 80,
  '1/32': 60,
};

interface DrumGridEditorProps {
  song: Song;
  track: DrumTrack;
  selectedBar: number;
  onSelectBar: (barIndex: number) => void;
  onChangeHits: (updater: (hits: DrumHit[]) => DrumHit[], coalesceKey?: string) => void;
  onAudition: (note: DrumMidiNote, velocity: number) => void;
  /** Touch layout: 44×44 px pads, tap-to-toggle and native pan scrolling. */
  touch?: boolean;
  /** Name of the kit on this track, shown on the kit button. */
  kitLabel: string;
  onOpenKits: () => void;
  barMenu: ReactNode;
  /** Selected bars, for the groove stamps. */
  selection: { start: number; end: number };
  onStampGroove: (id: GrooveId) => void;
}

const VEL_H = 84;
const selectPlayBar = (p: PlayheadPosition | null) => (p ? p.barIndex : -1);

function cellKey(bar: number, note: number, cell: number): string {
  return `${bar}|${note}|${cell}`;
}

export function DrumGridEditor({
  song,
  track,
  selectedBar,
  onSelectBar,
  onChangeHits,
  onAudition,
  touch = false,
  kitLabel,
  onOpenKits,
  barMenu,
  selection,
  onStampGroove,
}: DrumGridEditorProps) {
  const CELL_W = touch ? 44 : 26;
  const ROW_H = touch ? 44 : 30;
  const LABEL_W = touch ? 104 : 116;
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<string>('mouse');
  const [resolution, setResolution] = useState<GridResolution>('1/16');
  const [velocity, setVelocity] = useState(100);
  const [lane, setLane] = useState<DrumMidiNote>(38);
  /** Choke mode: taps on crash, ride and China cells choke (or un-choke) the hit instead of removing it. */
  const [chokeMode, setChokeMode] = useState(false);
  const paint = useRef<{ mode: 'add' | 'remove'; stroke: string } | null>(null);
  const velDrag = useRef<string | null>(null);
  const res = GRID_TICKS[resolution];

  const bars = useMemo(
    () =>
      song.bars.map((bar) => {
        const ticks = barTicks(bar);
        return { bar, ticks, cells: Math.ceil(ticks / res) };
      }),
    [song.bars, res],
  );

  /** Hits grouped by grid cell (hits between grid lines land in the cell that contains them). */
  const cellHits = useMemo(() => {
    const map = new Map<string, DrumHit[]>();
    for (const hit of track.hits) {
      const k = cellKey(hit.barIndex, hit.midiNote, Math.floor(hit.tickOffset / res));
      const list = map.get(k);
      if (list) list.push(hit);
      else map.set(k, [hit]);
    }
    return map;
  }, [track.hits, res]);

  const playSelector = useCallback((p: PlayheadPosition | null) => (p ? `${p.barIndex}:${Math.floor(p.tickInBar / res)}` : ''), [res]);
  const playKey = usePlayheadSelector(playSelector);
  const playBar = usePlayheadSelector(selectPlayBar);

  // Follow playback: keep the playing bar in view horizontally (the row labels stay sticky on the left).
  useEffect(() => {
    if (playBar < 0) return;
    const sc = scrollRef.current;
    const header = sc?.querySelector<HTMLElement>(`[data-bar-header="${playBar}"]`);
    if (!sc || !header) return;
    const left = header.offsetLeft - LABEL_W;
    const right = header.offsetLeft + header.offsetWidth;
    if (left < sc.scrollLeft || right > sc.scrollLeft + sc.clientWidth) {
      sc.scrollTo({ left: Math.max(0, left - 8), behavior: 'smooth' });
    }
  }, [playBar, LABEL_W]);

  // Bring the selected bar into view (e.g. after choosing it in the Tracks view).
  useEffect(() => {
    const sc = scrollRef.current;
    const header = sc?.querySelector<HTMLElement>(`[data-bar-header="${selectedBar}"]`);
    if (!sc || !header) return;
    const left = header.offsetLeft - LABEL_W;
    const right = header.offsetLeft + header.offsetWidth;
    if (left < sc.scrollLeft || right > sc.scrollLeft + sc.clientWidth) sc.scrollTo({ left: Math.max(0, left - 8), behavior: 'smooth' });
  }, [selectedBar, LABEL_W, resolution]);

  /** Choke mode on a cymbal cell: chokes / un-chokes its hit, or adds a choked hit to an empty cell. */
  const chokeCell = (barIndex: number, cell: number, note: DrumMidiNote) => {
    const existing = cellHits.get(cellKey(barIndex, note, cell)) ?? [];
    const inCell = (h: DrumHit) => h.barIndex === barIndex && h.midiNote === note && Math.floor(h.tickOffset / res) === cell;
    if (existing.length > 0) {
      onChangeHits((hits) => hits.map((h) => (inCell(h) ? toggleChoke(h) : h)));
      return;
    }
    onChangeHits((hits) => [...hits, { id: uid('hit'), barIndex, tickOffset: cell * res, midiNote: note, velocity, choke: true }]);
    onAudition(note, velocity);
  };

  const applyCell = (barIndex: number, cell: number, note: DrumMidiNote, mode: 'add' | 'remove' | 'toggle', stroke?: string) => {
    const existing = cellHits.get(cellKey(barIndex, note, cell)) ?? [];
    const effective = mode === 'toggle' ? (existing.length > 0 ? 'remove' : 'add') : mode;
    if (effective === 'add' && existing.length > 0) return effective;
    if (effective === 'remove' && existing.length === 0) return effective;
    const tickOffset = cell * res;
    const inCell = (h: DrumHit) => h.barIndex === barIndex && h.midiNote === note && Math.floor(h.tickOffset / res) === cell;
    onChangeHits((hits) => {
      if (effective === 'remove') return hits.filter((h) => !inCell(h));
      if (hits.some(inCell)) return hits;
      return [...hits, { id: uid('hit'), barIndex, tickOffset, midiNote: note, velocity }];
    }, stroke);
    if (effective === 'add') onAudition(note, velocity);
    return effective;
  };

  const onCellDown = (e: ReactPointerEvent, barIndex: number, cell: number, note: DrumMidiNote) => {
    lastPointer.current = e.pointerType;
    // Touch/pen toggles on click so a swipe can scroll the grid natively instead of painting.
    if (e.pointerType !== 'mouse') return;
    e.preventDefault();
    if (chokeMode && isChokeable(note)) {
      chokeCell(barIndex, cell, note);
      setLane(note);
      if (barIndex !== selectedBar) onSelectBar(barIndex);
      return;
    }
    const stroke = uid('stroke');
    const mode = applyCell(barIndex, cell, note, 'toggle', stroke);
    setLane(note);
    paint.current = { mode, stroke };
    if (barIndex !== selectedBar) onSelectBar(barIndex);
  };

  const onCellClick = (barIndex: number, cell: number, note: DrumMidiNote) => {
    if (lastPointer.current === 'mouse') return;
    if (chokeMode && isChokeable(note)) chokeCell(barIndex, cell, note);
    else applyCell(barIndex, cell, note, 'toggle', uid('stroke'));
    setLane(note);
    if (barIndex !== selectedBar) onSelectBar(barIndex);
  };

  const onCellEnter = (e: ReactPointerEvent, barIndex: number, cell: number, note: DrumMidiNote) => {
    if (!paint.current || e.buttons !== 1) return;
    applyCell(barIndex, cell, note, paint.current.mode, paint.current.stroke);
  };

  const setVelocityFromPointer = (clientX: number, clientY: number, stroke: string) => {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const col = el?.closest<HTMLElement>('[data-vel-bar]');
    if (!col) return;
    const barIndex = Number(col.dataset.velBar);
    const cell = Number(col.dataset.velCell);
    const hits = cellHits.get(cellKey(barIndex, lane, cell));
    if (!hits || hits.length === 0) return;
    const rect = col.getBoundingClientRect();
    const v = Math.round(Math.min(127, Math.max(1, ((rect.bottom - clientY) / rect.height) * 127)));
    const ids = new Set(hits.map((h) => h.id));
    onChangeHits((all) => all.map((h) => (ids.has(h.id) ? { ...h, velocity: v } : h)), stroke);
  };

  const laneInfo = DRUM_VOICES.find((d) => d.note === lane) ?? DRUM_VOICES[0];
  const totalWidth = bars.reduce((s, b) => s + b.cells * CELL_W + 6, 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-ink-950">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line bg-ink-900 px-2 py-1.5" data-testid="drum-toolbar">
        <button
          type="button"
          onClick={onOpenKits}
          title="Choose the drum kit"
          className={cx(
            'hi flex shrink-0 items-center gap-2 rounded-md bg-ink-850 pr-2 pl-2.5 text-[13px] font-medium text-zinc-100 ring-1 ring-inset ring-line hover:bg-ink-800',
            touch ? 'h-11' : 'h-8',
          )}
        >
          <span className="micro text-mist-500">Kit</span>
          {kitLabel}
          <ChevronDown size={14} className="text-mist-400" />
        </button>
        <span className={cx('h-5 w-px shrink-0 bg-line', touch && 'max-md:hidden')} aria-hidden />
        <div className="flex items-center gap-2">
          <span className="micro text-mist-500">Grid</span>
          <Segmented
            ariaLabel="Grid resolution"
            size={touch ? 'lg' : 'sm'}
            value={resolution}
            onChange={setResolution}
            options={(Object.keys(GRID_TICKS) as GridResolution[]).map((r) => ({ value: r, label: r }))}
          />
        </div>
        <span className={cx('h-5 w-px shrink-0 bg-line', touch && 'max-md:hidden')} aria-hidden />
        <label className="flex items-center gap-2" title="Velocity of new hits">
          <span className="micro text-mist-500">Vel</span>
          <input type="range" min={1} max={127} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} className="w-24" aria-label="New hit velocity" />
          <span className="digits w-9 rounded-[3px] border border-white/10 bg-black/60 py-0.5 text-center text-[11px] text-zinc-200">{velocity}</span>
        </label>
        <span className={cx('h-5 w-px shrink-0 bg-line', touch && 'max-md:hidden')} aria-hidden />
        <ToolGroup label="Cymbal choke">
          <ToolButton
            size={touch ? 'lg' : 'sm'}
            active={chokeMode}
            onClick={() => setChokeMode((c) => !c)}
            title="Choke mode: tap a crash, ride or China hit to choke it (grab the cymbal right after the hit)"
            testId="choke-mode"
          >
            Choke
          </ToolButton>
        </ToolGroup>
        <MenuButton
          label="Grooves"
          icon={Drum}
          showLabel={!touch}
          size={touch ? 'lg' : 'sm'}
          variant="secondary"
          align="start"
          testId="groove-menu"
          items={[
            { heading: selection.start === selection.end ? `Stamp onto bar ${selection.start + 1}` : `Stamp onto bars ${selection.start + 1}–${selection.end + 1}` },
            ...GROOVES.map((g) => ({ label: g.label, onSelect: () => onStampGroove(g.id), testId: `groove-${g.id}` })),
          ]}
        />
        <div className="ml-auto flex items-center">{barMenu}</div>
      </div>

      <div ref={scrollRef} className="touch-pan min-h-0 flex-1 overflow-auto overscroll-contain">
        <div className="relative" style={{ width: LABEL_W + totalWidth + 12 }}>
          {/* Bar header */}
          <div className="sticky top-0 z-20 flex border-b border-line bg-ink-900">
            <div className="sticky left-0 z-30 shrink-0 border-r border-line bg-ink-900" style={{ width: LABEL_W }} />
            {bars.map(({ bar, cells }) => (
              <button
                key={bar.index}
                type="button"
                data-bar-header={bar.index}
                onClick={() => onSelectBar(bar.index)}
                className={cx(
                  'digits mr-1.5 flex shrink-0 items-center gap-2 border-l-2 px-1.5 text-left text-[11px]',
                  bar.index === selectedBar ? 'border-brand-500 bg-brand-500/10 text-zinc-50' : 'border-ink-600 text-mist-500 hover:bg-white/[0.04]',
                )}
                style={{ width: cells * CELL_W, height: touch ? 36 : 28 }}
              >
                <b>{bar.index + 1}</b>
                <span>
                  {bar.numerator}/{bar.denominator}
                </span>
              </button>
            ))}
          </div>

          {/* Lanes */}
          {DRUM_VOICES.map((voice) => (
            <div key={voice.note} className="flex" style={{ height: ROW_H }}>
              <div
                className={cx(
                  'sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-b border-line px-1.5',
                  voice.note === lane ? 'bg-ink-800 shadow-[inset_-2px_0_0_var(--color-brand-500)]' : 'bg-ink-900',
                )}
                style={{ width: LABEL_W }}
              >
                <button
                  type="button"
                  aria-label={`Play ${voice.name}`}
                  title={`Play ${voice.name}`}
                  onClick={() => {
                    setLane(voice.note);
                    onAudition(voice.note, velocity);
                  }}
                  className={cx(
                    'flex shrink-0 items-center justify-center rounded-[3px] text-mist-500 hover:bg-white/[0.06] hover:text-zinc-50 active:bg-brand-500 active:text-ink-950',
                    touch ? 'h-10 w-8' : 'h-6 w-6',
                  )}
                >
                  <Play size={touch ? 14 : 11} fill="currentColor" />
                </button>
                <button
                  type="button"
                  onClick={() => setLane(voice.note)}
                  title={`${voice.name}: select to edit its velocities below`}
                  className={cx('min-w-0 flex-1 truncate text-left text-xs', voice.note === lane ? 'font-semibold text-zinc-50' : 'text-mist-300')}
                >
                  {voice.name}
                </button>
              </div>
              {bars.map(({ bar, cells }) => (
                <div key={bar.index} className="mr-1.5 flex shrink-0">
                  {Array.from({ length: cells }, (_, cell) => {
                    const hits = cellHits.get(cellKey(bar.index, voice.note, cell));
                    const hit = hits?.[0];
                    const onGrid = hit ? hit.tickOffset % res === 0 : true;
                    const beatStart = (cell * res) % (bar.denominator === 8 ? 240 * 3 : 480) === 0;
                    const playing = playKey === `${bar.index}:${cell}`;
                    return (
                      <div
                        key={cell}
                        onPointerDown={(e) => onCellDown(e, bar.index, cell, voice.note)}
                        onPointerEnter={(e) => onCellEnter(e, bar.index, cell, voice.note)}
                        onClick={() => onCellClick(bar.index, cell, voice.note)}
                        onPointerUp={() => {
                          paint.current = null;
                        }}
                        className={cx(
                          'drum-cell relative flex shrink-0 cursor-pointer items-center justify-center border-b border-line-soft',
                          beatStart ? 'border-l border-l-ink-600' : 'border-l border-l-line-soft',
                          playing ? 'bg-go-500/20' : bar.index === selectedBar ? 'bg-ink-900' : 'bg-ink-950',
                        )}
                        style={{ width: CELL_W, height: ROW_H }}
                      >
                        {hit && (
                          <span
                            className={cx(
                              'pointer-events-none block rounded-[2px]',
                              onGrid ? (touch ? 'h-[34px] w-[34px]' : 'h-[22px] w-[20px]') : touch ? 'h-[20px] w-[20px] rotate-45' : 'h-[14px] w-[14px] rotate-45',
                            )}
                            style={{
                              backgroundColor: track.color,
                              opacity: 0.25 + (hit.velocity / 127) * 0.75,
                              // Accents get a hairline white edge instead of a glow.
                              boxShadow: hit.velocity > 110 ? 'inset 0 0 0 1px rgba(255,255,255,0.6)' : undefined,
                            }}
                            title={`${voice.name} · vel ${hit.velocity}${hit.choke ? ' · choked' : ''}${hits && hits.length > 1 ? ` · ${hits.length} hits` : ''}`}
                          />
                        )}
                        {hit?.choke && <div className="pointer-events-none absolute right-[3px] bottom-[3px] h-[3px] w-2 bg-zinc-50" data-choke aria-hidden />}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}

          {/* Velocity editor for the selected lane */}
          <div className="flex border-t border-line-strong" style={{ height: VEL_H + 8 }}>
            <div
              className="sticky left-0 z-10 flex shrink-0 flex-col justify-center gap-0.5 border-r border-line bg-ink-900 px-2"
              style={{ width: LABEL_W }}
            >
              <span className="micro text-mist-500">Velocity</span>
              <span className="truncate text-xs font-semibold text-zinc-100">{laneInfo.name}</span>
            </div>
            <div
              className="flex touch-none items-end pt-2"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                velDrag.current = uid('vel');
                setVelocityFromPointer(e.clientX, e.clientY, velDrag.current);
              }}
              onPointerMove={(e) => {
                if (velDrag.current) setVelocityFromPointer(e.clientX, e.clientY, velDrag.current);
              }}
              onPointerUp={() => {
                velDrag.current = null;
              }}
              onPointerCancel={() => {
                velDrag.current = null;
              }}
            >
              {bars.map(({ bar, cells }) => (
                <div key={bar.index} className="mr-1.5 flex shrink-0 items-end">
                  {Array.from({ length: cells }, (_, cell) => {
                    const hit = cellHits.get(cellKey(bar.index, lane, cell))?.[0];
                    return (
                      <div
                        key={cell}
                        data-vel-bar={bar.index}
                        data-vel-cell={cell}
                        className="flex shrink-0 items-end justify-center border-l border-line-soft"
                        style={{ width: CELL_W, height: VEL_H }}
                      >
                        {hit && (
                          <div
                            className="pointer-events-none w-[14px]"
                            style={{ height: `${(hit.velocity / 127) * 100}%`, backgroundColor: track.color }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
