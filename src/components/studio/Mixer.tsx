import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Track } from '../../types/song';
import { Fader, Knob, cx } from '../ui';
import { InstrumentIcon, trackSubtitle, trackTag } from './trackInfo';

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
  const stripW = compact ? 84 : 92;
  const msButton = (label: 'M' | 'S', on: boolean, onClass: string, aria: string, toggle: () => void) => (
    <button
      type="button"
      aria-pressed={on}
      aria-label={aria}
      title={label === 'M' ? 'Mute' : 'Solo'}
      onClick={toggle}
      className={cx(
        'rounded-[3px] text-[11px] font-bold transition-colors',
        compact ? 'h-9 w-9' : 'h-7 w-8',
        on ? onClass : 'hi bg-ink-850 text-mist-400 ring-1 ring-inset ring-line hover:text-zinc-50',
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="touch-pan flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden bg-ink-950 p-2" data-testid="mixer">
      <div className="flex min-h-0 flex-1 gap-1">
        {tracks.map((t, i) => {
          const active = t.id === activeTrackId;
          const pan = Math.round(t.pan * 100);
          return (
            <section
              key={t.id}
              aria-label={`${t.name} channel`}
              className={cx(
                'relative flex shrink-0 flex-col items-center overflow-hidden rounded-md border',
                active ? 'border-brand-500/70 bg-ink-850' : 'border-line bg-ink-900',
              )}
              style={{ width: stripW }}
            >
              {/* Channel colour bar and name plate. */}
              <span className="h-[3px] w-full shrink-0" style={{ backgroundColor: t.color }} />
              <button
                type="button"
                onClick={() => onSelect(t.id)}
                className="flex w-full flex-col items-center gap-0.5 border-b border-line px-1.5 pt-1.5 pb-1.5"
                title={trackSubtitle(t)}
              >
                <span className="flex items-center gap-1" style={{ color: t.color }}>
                  <InstrumentIcon type={t.instrumentType} size={12} />
                  <span className="digits text-[10px] text-mist-500">{String(i + 1).padStart(2, '0')}</span>
                </span>
                <span className={cx('line-clamp-2 h-8 w-full text-center text-xs leading-4 font-semibold break-words', active ? 'text-zinc-50' : 'text-zinc-200')}>{t.name}</span>
                <span className="micro w-full truncate text-center text-mist-500">{trackTag(t)}</span>
              </button>
              <div className="flex flex-col items-center pt-2">
                <span className="micro mb-0.5 text-mist-500">Pan</span>
                <Knob
                  label="Pan"
                  hideLabel
                  size={38}
                  min={-100}
                  max={100}
                  bipolar
                  value={pan}
                  color={t.color}
                  format={panLabel}
                  onChange={(v) => onChange(t.id, { pan: v / 100 }, `pan-${t.id}`)}
                />
              </div>
              <div className="flex gap-1 py-2">
                {msButton('M', t.muted, 'bg-brand-500 text-on-brand', `Mute ${t.name}`, () => onChange(t.id, { muted: !t.muted }))}
                {msButton('S', t.solo, 'bg-go-500 text-ink-950', `Solo ${t.name}`, () => onChange(t.id, { solo: !t.solo }))}
              </div>
              {/* Recessed fader slot. */}
              <div className="flex min-h-0 w-full flex-1 px-2">
                <div ref={i === 0 ? faderBox : undefined} className="well flex min-h-0 w-full flex-1 justify-center rounded-[3px] py-2 ring-1 ring-inset ring-line">
                  <Fader
                    label={`${t.name} volume`}
                    value={t.volume}
                    color={t.color}
                    height={Math.max(72, faderH - 16)}
                    defaultValue={0.8}
                    onChange={(v) => onChange(t.id, { volume: v }, `vol-${t.id}`)}
                  />
                </div>
              </div>
              <span
                className="digits my-2 min-w-14 rounded-[3px] border border-white/10 bg-black/60 px-1.5 py-0.5 text-center text-[11px] text-zinc-200"
                title={`Volume ${Math.round(t.volume * 100)}%`}
              >
                {volumeDb(t.volume)} dB
              </span>
            </section>
          );
        })}
        <button
          type="button"
          onClick={onAddTrack}
          className="flex shrink-0 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-strong text-[13px] text-mist-400 hover:border-mist-500 hover:bg-white/[0.03] hover:text-zinc-100"
          style={{ width: stripW }}
        >
          <Plus size={18} />
          Add track
        </button>
      </div>
    </div>
  );
}
