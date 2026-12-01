import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Track } from '../../types/song';
import { Fader, Knob, cx } from '../ui';
import { InstrumentIcon, trackSubtitle } from './trackInfo';

interface MixerProps {
  tracks: Track[];
  activeTrackId: string;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<Pick<Track, 'volume' | 'pan' | 'muted' | 'solo'>>, coalesceKey?: string) => void;
  onAddTrack: () => void;
  compact?: boolean;
}

function panLabel(pan: number): string {
  if (Math.abs(pan) < 2) return 'C';
  return pan < 0 ? `L${Math.round(-pan)}` : `R${Math.round(pan)}`;
}

/** Fader position -> dB, matching the engine's volume^1.6 gain curve. */
function volumeDb(volume: number): string {
  if (volume <= 0.001) return '−∞';
  const db = 32 * Math.log10(volume);
  return `${db > -0.05 ? '0.0' : db.toFixed(1).replace('-', '−')}`;
}

function useHeight<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [h, setH] = useState(200);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    setH(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  return [ref, h];
}

export function Mixer({ tracks, activeTrackId, onSelect, onChange, onAddTrack, compact }: MixerProps) {
  const [faderBox, faderH] = useHeight<HTMLDivElement>();
  const stripW = compact ? 84 : 96;
  return (
    <div className="touch-pan flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden bg-ink-950 p-2" data-testid="mixer">
      <div className="flex min-h-0 flex-1 gap-1.5">
        {tracks.map((t, i) => {
          const active = t.id === activeTrackId;
          const pan = Math.round(t.pan * 100);
          return (
            <section
              key={t.id}
              aria-label={`${t.name} channel`}
              className={cx(
                'relative flex shrink-0 flex-col items-center gap-2 overflow-hidden rounded-xl pt-0 pb-2',
                active ? 'bg-ink-800 ring-2 ring-brand-500' : 'bg-ink-900 ring-1 ring-ink-700',
              )}
              style={{ width: stripW }}
            >
              <span className="h-1 w-full shrink-0" style={{ backgroundColor: t.color }} />
              <button type="button" onClick={() => onSelect(t.id)} className="flex w-full flex-col items-center gap-1 px-1.5" title={trackSubtitle(t)}>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ backgroundColor: `${t.color}26`, color: t.color }}>
                  <InstrumentIcon type={t.instrumentType} size={15} />
                </span>
                <span className="line-clamp-2 h-8 w-full text-center text-xs leading-4 font-semibold break-words text-zinc-100">{t.name}</span>
              </button>
              <Knob
                label="Pan"
                hideLabel
                size={40}
                min={-100}
                max={100}
                bipolar
                value={pan}
                color={t.color}
                format={panLabel}
                onChange={(v) => onChange(t.id, { pan: v / 100 }, `pan-${t.id}`)}
              />
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-pressed={t.muted}
                  aria-label={`Mute ${t.name}`}
                  title="Mute"
                  onClick={() => onChange(t.id, { muted: !t.muted })}
                  className={cx(
                    'h-8 w-8 rounded-md text-xs font-bold',
                    t.muted ? 'bg-amber-400 text-ink-950' : 'bg-ink-750 text-mist-300 ring-1 ring-inset ring-ink-600 hover:text-zinc-50',
                  )}
                >
                  M
                </button>
                <button
                  type="button"
                  aria-pressed={t.solo}
                  aria-label={`Solo ${t.name}`}
                  title="Solo"
                  onClick={() => onChange(t.id, { solo: !t.solo })}
                  className={cx(
                    'h-8 w-8 rounded-md text-xs font-bold',
                    t.solo ? 'bg-go-500 text-ink-950' : 'bg-ink-750 text-mist-300 ring-1 ring-inset ring-ink-600 hover:text-zinc-50',
                  )}
                >
                  S
                </button>
              </div>
              <div ref={i === 0 ? faderBox : undefined} className="flex min-h-0 w-full flex-1 justify-center">
                <Fader
                  label={`${t.name} volume`}
                  value={t.volume}
                  color={t.color}
                  height={Math.max(80, faderH)}
                  defaultValue={0.8}
                  onChange={(v) => onChange(t.id, { volume: v }, `vol-${t.id}`)}
                />
              </div>
              <span className="font-mono text-[11px] text-zinc-300 tabular-nums" title={`Volume ${Math.round(t.volume * 100)}%`}>
                {volumeDb(t.volume)} dB
              </span>
            </section>
          );
        })}
        <button
          type="button"
          onClick={onAddTrack}
          className="flex shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-600 text-sm text-mist-400 hover:bg-ink-900 hover:text-zinc-100"
          style={{ width: stripW }}
        >
          <Plus size={20} />
          Add track
        </button>
      </div>
    </div>
  );
}
