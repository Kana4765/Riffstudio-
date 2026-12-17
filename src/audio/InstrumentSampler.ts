import { parseMidiJsSoundfont } from './DrumSampler';
import { GM_INSTRUMENTS, gmInstrument, nearestSample, playbackRateFor, type GmInstrumentId } from './gmInstruments';
import type { VoiceHandle } from './Synthesizers';

/**
 * Plays the bundled General MIDI instruments (src/audio/gmInstruments.ts) from their MIDI.js MP3 samples.
 *
 * - Each instrument is its own lazily imported chunk; `ensure()` decodes all of its notes once and caches the
 *   AudioBuffers. Nothing is fetched from the network at runtime.
 * - A note plays the nearest sample (C4 = 60, MIDI.js flat names such as "Bb3") shifted with `playbackRate`; bends,
 *   slides and vibrato move its `detune` in cents.
 * - Notes end with a short exponential release; sustained instruments (pads, choir, strings, leads) loop the middle
 *   of the sample so long notes keep sounding.
 * - An instrument whose file is a placeholder (offline install) or fails to decode is marked unavailable and
 *   `play()` returns null, so the caller uses the classic synth. Failures are never logged as errors.
 */

export type InstrumentLoader = () => Promise<string>;

export interface SampledNoteOptions {
  time: number;
  /** Sounding length in seconds, before the release. */
  duration: number;
  /** Fractional MIDI pitch. */
  midi: number;
  /** 0–1 */
  velocity: number;
  /** Pitch glide in semitones relative to `midi`, ramped between the given times (bends, slides). */
  glide?: { semitones: number; start: number; end: number };
  vibrato?: boolean;
  /** Release time constant in seconds (default 0.06; palm mutes and dead notes use shorter). */
  release?: number;
}

type LoadState = { state: 'loading'; promise: Promise<boolean> } | { state: 'ready'; buffers: Map<number, AudioBuffer>; notes: number[] } | { state: 'unavailable' };

/** Instruments that hold a note: the middle of their samples loops. */
const SUSTAINED = new Set<GmInstrumentId>(['string_ensemble_1', 'choir_aahs', 'lead_2_sawtooth', 'pad_2_warm']);
const LOOP_START = 0.7;
const LOOP_END = 2.7;
const ATTACK = 0.003;

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const maybe = ctx.decodeAudioData(data, resolve, (err) => reject(err ?? new Error('decode failed')));
    if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject);
  });
}

/** Which sample plays a note, and how far it is shifted. */
export function resolveNote(available: readonly number[], midi: number): { sample: number; rate: number } | null {
  const sample = nearestSample(available, Math.round(midi));
  return sample === null ? null : { sample, rate: playbackRateFor(sample, midi) };
}

export class InstrumentSampler {
  private readonly states = new Map<GmInstrumentId, LoadState>();

  constructor(private readonly loaders: Partial<Record<GmInstrumentId, InstrumentLoader>>) {}

  /** Whether the instrument is decoded and can play. */
  isReady(id: GmInstrumentId): boolean {
    return this.states.get(id)?.state === 'ready';
  }

  status(id: GmInstrumentId): 'idle' | 'loading' | 'ready' | 'unavailable' {
    return this.states.get(id)?.state ?? 'idle';
  }

  /** Decodes an instrument (once). Resolves false when it isn't available; never rejects. */
  ensure(ctx: BaseAudioContext, id: GmInstrumentId): Promise<boolean> {
    const s = this.states.get(id);
    if (s?.state === 'ready') return Promise.resolve(true);
    if (s?.state === 'unavailable') return Promise.resolve(false);
    if (s?.state === 'loading') return s.promise;
    const promise = this.load(ctx, id);
    this.states.set(id, { state: 'loading', promise });
    return promise;
  }

  private async load(ctx: BaseAudioContext, id: GmInstrumentId): Promise<boolean> {
    try {
      const loader = this.loaders[id];
      if (!loader) throw new Error('not bundled');
      const samples = parseMidiJsSoundfont(await loader());
      if (samples.size === 0) throw new Error('placeholder');
      const buffers = new Map<number, AudioBuffer>();
      await Promise.all(
        [...samples].map(async ([midi, b64]) => {
          try {
            buffers.set(midi, await decode(ctx, base64ToArrayBuffer(b64)));
          } catch {
            // One bad note: the neighbours cover it.
          }
        }),
      );
      if (buffers.size === 0) throw new Error('nothing decoded');
      this.states.set(id, { state: 'ready', buffers, notes: [...buffers.keys()].sort((a, b) => a - b) });
      return true;
    } catch {
      this.states.set(id, { state: 'unavailable' });
      return false;
    }
  }

  /** Plays a note into `dest`, or returns null when the instrument isn't ready (the caller then uses a synth). */
  play(ctx: BaseAudioContext, dest: AudioNode, id: GmInstrumentId, o: SampledNoteOptions): VoiceHandle | null {
    const s = this.states.get(id);
    if (s?.state !== 'ready') return null;
    const pick = resolveNote(s.notes, o.midi);
    const buffer = pick ? s.buffers.get(pick.sample) : undefined;
    if (!pick || !buffer) return null;
    const inst = gmInstrument(id);
    const t = o.time;
    const vel = Math.min(1, Math.max(0.05, o.velocity));
    const level = (inst?.level ?? 1) * (0.12 + 0.88 * Math.pow(vel, 1.4));

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = pick.rate;
    const sustained = SUSTAINED.has(id) && buffer.duration > LOOP_END + 0.1;
    if (sustained) {
      src.loop = true;
      src.loopStart = LOOP_START;
      src.loopEnd = LOOP_END;
    }
    if (o.glide && o.glide.semitones !== 0) {
      src.detune.setValueAtTime(0, Math.max(t, o.glide.start));
      src.detune.linearRampToValueAtTime(o.glide.semitones * 100, Math.max(o.glide.start, o.glide.end));
    }
    const nodes: AudioNode[] = [src];
    let lfo: OscillatorNode | null = null;
    if (o.vibrato) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      const onset = t + Math.min(0.15, Math.max(0.03, o.duration * 0.2));
      depth.gain.setValueAtTime(0, t);
      depth.gain.setValueAtTime(0, onset);
      depth.gain.linearRampToValueAtTime(30, onset + 0.15);
      lfo.connect(depth).connect(src.detune);
      lfo.start(t);
      nodes.push(lfo, depth);
    }
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(level, t + ATTACK);
    src.connect(amp).connect(dest);
    nodes.push(amp);

    const releaseTc = o.release ?? 0.06;
    const natural = sustained ? Number.POSITIVE_INFINITY : t + buffer.duration / pick.rate;
    const end = Math.min(t + Math.max(0.02, o.duration), natural);
    let stopAt = Math.min(end + releaseTc * 6, natural);
    amp.gain.setTargetAtTime(0, end, releaseTc);
    src.start(t);
    src.stop(stopAt);
    lfo?.stop(stopAt);
    src.onended = () => {
      for (const n of nodes) n.disconnect();
    };

    let releasedAt = Number.POSITIVE_INFINITY;
    return {
      get endTime() {
        return stopAt;
      },
      release(time: number) {
        if (time >= releasedAt || time >= stopAt) return;
        releasedAt = time;
        amp.gain.cancelScheduledValues(time);
        if (time <= t) {
          // Released before it started (a seek flushed it): never sound.
          amp.gain.setValueAtTime(0, time);
        } else {
          amp.gain.setTargetAtTime(0, time, 0.012);
        }
        stopAt = Math.max(time, t) + 0.08;
        try {
          src.stop(stopAt);
        } catch {
          // already stopped
        }
      },
    };
  }

  /** Instruments with a bundled file (all of GM_INSTRUMENTS in a normal build). */
  get bundled(): GmInstrumentId[] {
    return GM_INSTRUMENTS.map((i) => i.id).filter((id) => this.loaders[id] !== undefined);
  }
}
