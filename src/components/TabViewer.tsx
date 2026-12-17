import * as alphaTab from '@coderline/alphatab';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { usePlayheadSelector, type PlayheadPosition } from '../state/playhead';
import type { PitchedTrack, Song } from '../types/song';
import { themeVar, useTheme } from '../theme';
import { generateAlphaTex, type AlphaTexResult } from '../utils/alphaTexGenerator';
import type { TabCursor } from '../utils/tabEditing';

/** The score's ink from the active theme's --score-* properties (src/index.css). */
function applyScoreColors(settings: alphaTab.Settings): void {
  const c = (name: string, fallback: string, alpha = 255) => {
    const hex = /^#[0-9a-f]{6}$/i.test(themeVar(name)) ? themeVar(name) : fallback;
    return new alphaTab.model.Color(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), alpha);
  };
  const res = settings.display.resources;
  res.staffLineColor = c('--score-staff', '#4a4f59');
  res.barSeparatorColor = c('--score-bar', '#6e737d');
  res.barNumberColor = c('--score-number', '#8c919b');
  res.mainGlyphColor = c('--score-glyph', '#dcdfe4');
  res.secondaryGlyphColor = c('--score-glyph', '#dcdfe4', 140);
  res.scoreInfoColor = c('--score-info', '#8c919b');
}

interface TabViewerProps {
  song: Song;
  track: PitchedTrack;
  cursor: TabCursor;
  isPlaying: boolean;
  onSelect: (barIndex: number, position: number, stringIndex?: number) => void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type AtBeat = alphaTab.model.Beat;
type AtNote = alphaTab.model.Note;

/** Index of the rendered beat that contains `tick`, using the generator's per-bar start ticks. */
function renderedBeatIndexAt(tex: AlphaTexResult, barIndex: number, tick: number): number {
  const starts = tex.beatStartTicks[barIndex];
  if (!starts || starts.length === 0) return -1;
  let idx = 0;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= tick) idx = i;
  return idx;
}

export function TabViewer({ song, track, cursor, isPlaying, onSelect }: TabViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const texRef = useRef<AlphaTexResult | null>(null);
  const trackRef = useRef(track);
  const onSelectRef = useRef(onSelect);
  const [renderVersion, setRenderVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cursorRect, setCursorRect] = useState<Rect | null>(null);
  const [slowRender, setSlowRender] = useState(false);

  // If alphaTab never finishes (e.g. its music font is blocked), say so instead of spinning forever.
  useEffect(() => {
    if (!loading) {
      setSlowRender(false);
      return;
    }
    const t = window.setTimeout(() => setSlowRender(true), 12_000);
    return () => window.clearTimeout(t);
  }, [loading]);

  const theme = useTheme();
  const rendering = useRef(false);
  const staleInk = useRef(false);
  const tex = useMemo(() => generateAlphaTex(song, track), [song, track]);
  texRef.current = tex;
  trackRef.current = track;
  onSelectRef.current = onSelect;

  const selectFromBeat = useCallback((beat: AtBeat, note: AtNote | null) => {
    const barIndex = beat.voice.bar.index;
    const emitted = texRef.current?.emittedBeatIds[barIndex] ?? [];
    const position = Math.min(beat.index, emitted.length);
    const strings = trackRef.current.tuning.length;
    const stringIndex = note ? Math.min(strings, Math.max(1, strings - note.string + 1)) : undefined;
    onSelectRef.current(barIndex, position, stringIndex);
  }, []);

  // Create the alphaTab renderer once. The internal player is disabled: AudioEngine owns playback.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const settings = new alphaTab.Settings();
    settings.core.engine = 'svg';
    settings.core.logLevel = alphaTab.LogLevel.Warning;
    settings.core.includeNoteBounds = true;
    // The alphaTab Vite plugin copies Bravura to <app root>/font/, but alphaTab guesses the font folder from its
    // own script (assets/alphaTab.core-*.js) and looks in assets/font/, which 404s. Without its music font
    // alphaTab never starts rendering, so point it at the real folder (works for http://tauri.localhost on
    // Android, WebView2 on Windows, and the web build).
    settings.core.fontDirectory = new URL('./font/', document.baseURI).href;
    settings.display.staveProfile = alphaTab.StaveProfile.Tab;
    settings.display.layoutMode = alphaTab.LayoutMode.Page;
    settings.display.scale = window.innerWidth < 640 ? 0.9 : 1;
    // Colours of the active theme, and no title block: song details live in the app chrome.
    applyScoreColors(settings);
    for (const el of [
      alphaTab.NotationElement.ScoreTitle,
      alphaTab.NotationElement.ScoreSubTitle,
      alphaTab.NotationElement.ScoreArtist,
      alphaTab.NotationElement.ScoreAlbum,
      alphaTab.NotationElement.ScoreWords,
      alphaTab.NotationElement.ScoreMusic,
      alphaTab.NotationElement.ScoreWordsAndMusic,
      alphaTab.NotationElement.ScoreCopyright,
      alphaTab.NotationElement.GuitarTuning,
      alphaTab.NotationElement.TrackNames,
    ]) {
      settings.notation.elements.set(el, false);
    }
    settings.notation.rhythmMode = alphaTab.TabRhythmMode.ShowWithBars;
    settings.player.enablePlayer = false;

    const api = new alphaTab.AlphaTabApi(host, settings);
    apiRef.current = api;
    api.renderStarted.on(() => {
      rendering.current = true;
      setLoading(true);
    });
    api.postRenderFinished.on(() => {
      rendering.current = false;
      // A theme switch during a render: that render used the old ink, so paint once more.
      if (staleInk.current) {
        staleInk.current = false;
        applyScoreColors(api.settings);
        api.updateSettings();
        api.render();
        return;
      }
      setLoading(false);
      setRenderVersion((v) => v + 1);
    });
    api.error.on((e: Error) => {
      rendering.current = false;
      staleInk.current = false;
      setLoading(false);
      setError(e.message || String(e));
    });
    api.beatMouseDown.on((beat: AtBeat) => selectFromBeat(beat, null));
    return () => {
      apiRef.current = null;
      api.destroy();
    };
  }, [selectFromBeat]);

  // A theme switch repaints the score in the new theme's ink.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    if (!api.score || rendering.current) {
      staleInk.current = true;
      return;
    }
    applyScoreColors(api.settings);
    api.updateSettings();
    api.render();
  }, [theme]);

  // Recompile + re-render whenever the song or active track changes.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    setError(null);
    try {
      api.tex(tex.tex);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [tex.tex]);

  const surfaceOffset = useCallback((): { x: number; y: number } | null => {
    const host = hostRef.current;
    const wrap = wrapRef.current;
    if (!host || !wrap) return null;
    const surface = host.querySelector<HTMLElement>('.at-surface') ?? host;
    const s = surface.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    return { x: s.left - w.left, y: s.top - w.top };
  }, []);

  const rectForRenderedBeat = useCallback(
    (barIndex: number, beatIndex: number): Rect | null => {
      const api = apiRef.current;
      const lookup = api?.renderer.boundsLookup;
      const voice = api?.score?.tracks[0]?.staves[0]?.bars[barIndex]?.voices[0];
      if (!lookup || !voice || voice.beats.length === 0) return null;
      const beat = voice.beats[Math.max(0, Math.min(beatIndex, voice.beats.length - 1))];
      const bounds = lookup.findBeat(beat);
      const off = surfaceOffset();
      if (!bounds || !off) return null;
      const vb = bounds.visualBounds;
      const bar = bounds.barBounds.realBounds;
      return { x: vb.x + off.x - 4, y: bar.y + off.y, w: Math.max(14, vb.w + 8), h: bar.h };
    },
    [surfaceOffset],
  );

  /**
   * Keeps a rect comfortably inside the score viewport. The viewport ends above the touch dock (they are
   * siblings in a flex column), and a 20% bottom margin means the playing system scrolls up before it reaches it.
   */
  const scrollIntoView = useCallback((rect: Rect) => {
    const sc = scrollRef.current;
    const wrap = wrapRef.current;
    if (!sc || !wrap) return;
    const offset = wrap.offsetTop;
    const top = rect.y + offset;
    const bottom = top + rect.h;
    const margin = Math.min(120, sc.clientHeight * 0.2);
    if (top < sc.scrollTop + 8 || bottom > sc.scrollTop + sc.clientHeight - margin) {
      // Leave room above the staff for tempo, P.M. and other markings.
      sc.scrollTo({ top: Math.max(0, top - Math.max(56, sc.clientHeight * 0.18)), behavior: 'smooth' });
    }
    const left = rect.x;
    if (left < sc.scrollLeft || left + rect.w > sc.scrollLeft + sc.clientWidth) {
      sc.scrollTo({ left: Math.max(0, left - sc.clientWidth / 3), behavior: 'smooth' });
    }
  }, []);

  // Editor cursor overlay.
  useLayoutEffect(() => {
    const emitted = tex.emittedBeatIds[cursor.barIndex] ?? [];
    const idx = Math.min(cursor.position, emitted.length);
    const rect = rectForRenderedBeat(cursor.barIndex, idx);
    setCursorRect(rect);
    if (rect && !isPlaying) scrollIntoView(rect);
  }, [cursor.barIndex, cursor.position, tex, renderVersion, rectForRenderedBeat, isPlaying, scrollIntoView]);

  const lastPointer = useRef('mouse');

  /** Mouse selects on press; touch/pen select on click so swiping scrolls the score instead of moving the cursor. */
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    lastPointer.current = e.pointerType;
    if (e.pointerType === 'mouse') selectAt(e.clientX, e.clientY);
  };

  const onClick = (e: { clientX: number; clientY: number }) => {
    if (lastPointer.current !== 'mouse') selectAt(e.clientX, e.clientY);
  };

  const selectAt = (clientX: number, clientY: number) => {
    const api = apiRef.current;
    const lookup = api?.renderer.boundsLookup;
    const host = hostRef.current;
    if (!lookup || !host) return;
    const surface = host.querySelector<HTMLElement>('.at-surface') ?? host;
    const r = surface.getBoundingClientRect();
    const x = clientX - r.left;
    const y = clientY - r.top;
    const beat = lookup.getBeatAtPos(x, y);
    if (!beat) return;
    selectFromBeat(beat, lookup.getNoteAtPos(beat, x, y));
  };

  return (
    <div ref={scrollRef} className="touch-pan relative min-h-0 flex-1 overflow-auto overscroll-contain bg-well px-2 py-3 sm:px-4" data-testid="tab-viewer">
      {tex.overflowBars.length > 0 && (
        <div className="sticky top-0 z-20 mb-2 flex items-center gap-2 rounded-md bg-warn-500/15 px-3 py-2 text-xs text-warn-200 ring-1 ring-warn-500/40">
          <AlertTriangle size={14} />
          Bar {tex.overflowBars.map((b) => b + 1).join(', ')} {tex.overflowBars.length > 1 ? 'are' : 'is'} too full — beats past the bar
          line are hidden and muted. Shorten or delete beats.
        </div>
      )}
      {slowRender && !error && (
        <div className="mb-2 rounded-md bg-warn-500/15 px-3 py-2 text-xs text-warn-200 ring-1 ring-warn-500/40">
          The tablature is taking unusually long to draw. Playback and editing still work; if this persists, restart the app.
        </div>
      )}
      {error && (
        <div className="mb-2 rounded-md bg-danger-500/15 px-3 py-2 text-xs text-danger-400 ring-1 ring-danger-500/40">
          Notation error: {error}
        </div>
      )}
      <div ref={wrapRef} className="relative mx-auto max-w-[1400px]" onPointerDown={onPointerDown} onClick={onClick}>
        <div ref={hostRef} className="alphatab-host min-h-[220px]" />
        {cursorRect && (
          <div
            className="pointer-events-none absolute z-10 rounded-md bg-brand-500/15 ring-2 ring-brand-500"
            style={{ left: cursorRect.x, top: cursorRect.y, width: cursorRect.w, height: cursorRect.h }}
          />
        )}
        <PlayheadOverlay
          tex={tex}
          renderVersion={renderVersion}
          rectForRenderedBeat={rectForRenderedBeat}
          onFollow={scrollIntoView}
        />
        {loading && (
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5 rounded-[3px] bg-ink-850/95 px-2 py-1 text-[11px] text-mist-300 ring-1 ring-line">
            <Loader2 size={12} className="animate-spin" /> Rendering
          </div>
        )}
      </div>
    </div>
  );
}

function PlayheadOverlay({
  tex,
  renderVersion,
  rectForRenderedBeat,
  onFollow,
}: {
  tex: AlphaTexResult;
  renderVersion: number;
  rectForRenderedBeat: (bar: number, beat: number) => Rect | null;
  onFollow: (rect: Rect) => void;
}) {
  const selector = useCallback(
    (p: PlayheadPosition | null) => (p ? `${p.barIndex}:${renderedBeatIndexAt(tex, p.barIndex, p.tickInBar)}` : null),
    [tex],
  );
  const key = usePlayheadSelector(selector);
  const [rect, setRect] = useState<Rect | null>(null);

  useLayoutEffect(() => {
    if (!key) {
      setRect(null);
      return;
    }
    const [bar, beat] = key.split(':').map(Number);
    const r = beat >= 0 ? rectForRenderedBeat(bar, beat) : null;
    setRect(r);
    if (r) onFollow(r);
  }, [key, renderVersion, rectForRenderedBeat, onFollow]);

  if (!rect) return null;
  return (
    <div
      className="pointer-events-none absolute z-10 rounded-md bg-go-400/20 ring-2 ring-go-400"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    />
  );
}
