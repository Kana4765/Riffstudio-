import { createDemoSong } from '../data/demoSong';
import { BUILT_IN_DRUM_KIT_IDS, DRUM_NOTES, PPQ, isDrumTrack, type BuiltInDrumKitId, type Song, type Track } from '../types/song';
import { barTicks, getBarTempo } from '../utils/timing';
import { MASTER_GAIN, MASTER_LIMITER, channelGain, compileBarEvents, createMasterBus, stringInstrument, type LimiterSettings } from './AudioEngine';
import { drumSampler, type DrumKitStatus } from './DrumSampler';
import { ElectroKit } from './ElectroKit';
import { GuitarFxChain } from './GuitarFxChain';
import { DrumBus, SynthKit, calibrateFeedbackLoop, type VoiceHandle } from './Synthesizers';

/**
 * Renders every built-in kit offline (one hit per piece) and measures it. Loaded only when the page URL contains
 * `?selftest`; the CI smoke test calls `window.__riffforgeSelfTest()` to check every kit really makes sound.
 */
export interface KitMeasurement {
  kit: BuiltInDrumKitId;
  status: DrumKitStatus;
  peak: number;
  /** Per piece, in DRUM_NOTES order: RMS level and zero-crossing rate (a rough brightness measure). */
  pieces: { note: number; rms: number; zcr: number; ringMs: number }[];
}

const SR = 44100;
const SLOT = 0.6;

export async function measureKit(kit: BuiltInDrumKitId): Promise<KitMeasurement> {
  await drumSampler.ensureKit(kit);
  const ctx = new OfflineAudioContext(1, Math.ceil(SR * (SLOT * DRUM_NOTES.length + 0.5)), SR);
  const bus = new DrumBus(ctx);
  bus.setCharacter(kit);
  bus.output.connect(ctx.destination);
  const synth = new SynthKit(ctx);
  const electro = new ElectroKit(ctx);
  DRUM_NOTES.forEach((note, i) => {
    const t = 0.05 + i * SLOT;
    const sampled = drumSampler.play(ctx, bus.out, note, 110, t, kit);
    if (!sampled) (kit === 'electro' ? electro : synth).playDrum(bus.out, note, 110, t);
  });
  const data = (await ctx.startRendering()).getChannelData(0);
  let peak = 0;
  for (const x of data) peak = Math.max(peak, Math.abs(x));
  const pieces = DRUM_NOTES.map((note, i) => {
    const from = Math.floor((0.05 + i * SLOT) * SR);
    const to = Math.min(data.length, from + Math.floor(SLOT * SR));
    let sum = 0;
    let crossings = 0;
    let last = from;
    let localPeak = 0;
    for (let j = from; j < to; j++) localPeak = Math.max(localPeak, Math.abs(data[j]));
    for (let j = from; j < to; j++) {
      sum += data[j] * data[j];
      if (j > from && Math.sign(data[j]) !== Math.sign(data[j - 1])) crossings += 1;
      if (Math.abs(data[j]) > localPeak * 0.05) last = j;
    }
    return { note, rms: Math.sqrt(sum / (to - from)), zcr: crossings / (to - from), ringMs: Math.round(((last - from) / SR) * 1000) };
  });
  return { kit, status: drumSampler.statusFor(kit), peak, pieces };
}

export async function runSelfTest(): Promise<KitMeasurement[]> {
  const out: KitMeasurement[] = [];
  for (const kit of BUILT_IN_DRUM_KIT_IDS) out.push(await measureKit(kit));
  return out;
}

// ---------------------------------------------------------------------------------------------- mix balance

export interface MixMeasurement {
  /** K-weighted loudness of each track on its own, after its fader (dB, stereo power sum). */
  stems: { name: string; kind: 'drums' | 'pitched'; loudness: number; peak: number }[];
  /** Drums vs the pair of rhythm guitars (dB), before and after the master limiter. */
  balancePre: number;
  balancePost: number;
  /** Average limiter gain reduction (dB, energy-weighted, relative to its least-reduced moments). */
  limiterGr: number;
  mixPostLimiter: number;
  peak: number;
}

/** Offline bounce of `tracks` of a song, mirroring AudioEngine's routing and event dispatch. */
async function bounce(
  song: Song,
  tracks: Track[],
  withMaster: boolean | 'gain-only',
  masterGain = MASTER_GAIN,
  limiter: LimiterSettings = MASTER_LIMITER,
): Promise<AudioBuffer> {
  let seconds = 1.5;
  song.bars.forEach((bar, i) => (seconds += (barTicks(bar) * 60) / (getBarTempo(song, i) * PPQ)));
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * seconds), SR);
  // K-weighting (ITU-R BS.1770 approximation): +4 dB high shelf and a 38 Hz highpass.
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 1681;
  shelf.gain.value = 4;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 38;
  hp.Q.value = 0.5;
  shelf.connect(hp).connect(ctx.destination);
  const sum = ctx.createGain();
  if (withMaster === 'gain-only') {
    // The master bus's gain stage without its limiter, to measure what the limiter does.
    const g = ctx.createGain();
    g.gain.value = masterGain;
    sum.connect(g).connect(shelf);
  } else sum.connect(withMaster ? createMasterBus(ctx, shelf, masterGain, limiter).master : shelf);

  const synth = new SynthKit(ctx);
  synth.setLoopCalibration(await calibrateFeedbackLoop(SR));
  const electro = new ElectroKit(ctx);
  const inputs = new Map<string, AudioNode>();
  const drumOuts = new Map<string, DrumBus>();
  for (const track of tracks) {
    const fader = ctx.createGain();
    fader.gain.value = channelGain(track);
    const pan = ctx.createStereoPanner();
    pan.pan.value = track.pan;
    fader.connect(pan).connect(sum);
    if (isDrumTrack(track)) {
      const bus = new DrumBus(ctx);
      bus.setCharacter(drumSampler.baseKitOf(track.kit ?? 'rock', track.kitBase));
      bus.output.connect(fader);
      drumOuts.set(track.id, bus);
      await drumSampler.ensureKit(track.kit ?? 'rock', track.kitBase);
    } else {
      const fx = new GuitarFxChain(ctx, track.fxChain);
      fx.output.connect(fader);
      inputs.set(track.id, fx.input);
    }
  }
  const strings = new Map<string, VoiceHandle>();
  const openHats = new Map<string, VoiceHandle>();
  let barStart = 0.05;
  song.bars.forEach((bar, barIndex) => {
    const spt = 60 / (getBarTempo(song, barIndex) * PPQ);
    for (const ev of compileBarEvents(song, barIndex)) {
      if (ev.kind === 'click') continue;
      const track = tracks.find((t) => t.id === ev.trackId);
      if (!track) continue;
      const time = barStart + ev.tick * spt;
      if (ev.kind === 'drum') {
        const bus = drumOuts.get(ev.trackId);
        if (!bus || !isDrumTrack(track)) continue;
        if (ev.midiNote === 42 || ev.midiNote === 46) openHats.get(ev.trackId)?.release(time);
        const kit = track.kit ?? 'rock';
        const voice =
          drumSampler.play(ctx, bus.out, ev.midiNote, ev.velocity, time, kit, track.kitBase) ??
          (drumSampler.baseKitOf(kit, track.kitBase) === 'electro' ? electro : synth).playDrum(bus.out, ev.midiNote, ev.velocity, time);
        if (ev.midiNote === 46) openHats.set(ev.trackId, voice);
        continue;
      }
      const dest = inputs.get(ev.trackId);
      if (!dest || isDrumTrack(track)) continue;
      const duration = ev.durationTicks * spt;
      strings.get(ev.stringKey)?.release(time);
      const glide = ev.bend
        ? { semitones: 2, start: time + duration * 0.08, end: time + duration * 0.4 }
        : ev.slideSemis !== 0
          ? { semitones: ev.slideSemis, start: time + duration * 0.45, end: time + duration * 0.92 }
          : undefined;
      const o = { time, duration: ev.palmMute ? Math.min(duration, 0.2) : duration, midi: ev.midi, velocity: ev.velocity, palmMute: ev.palmMute, glide };
      const voice =
        track.instrumentType === 'synth'
          ? synth.playKeys(dest, o)
          : synth.playString(dest, { ...o, hammerOn: ev.hammerOn, harmonic: ev.harmonic, instrument: stringInstrument(track) });
      strings.set(ev.stringKey, voice);
    }
    barStart += barTicks(bar) * spt;
  });
  return ctx.startRendering();
}

function loudness(buf: AudioBuffer): { loudness: number; peak: number } {
  let ms = 0;
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let s = 0;
    for (const x of d) {
      s += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    ms += s / d.length;
  }
  return { loudness: 10 * Math.log10(ms + 1e-12), peak };
}

function energyBlocks(buf: AudioBuffer, block: number, offset = 0): Float64Array {
  const n = Math.floor((buf.length - offset) / block);
  const out = new Float64Array(Math.max(0, n));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let j = offset + i * block, end = j + block; j < end; j++) e += d[j] * d[j];
      out[i] += e;
    }
  }
  return out;
}

/** Delay (samples) of `post` against `pre`: the limiter's look-ahead. */
function findLag(pre: AudioBuffer, post: AudioBuffer): number {
  const a = pre.getChannelData(0);
  const b = post.getChannelData(0);
  let best = 0;
  let bestScore = -Infinity;
  for (let lag = 0; lag <= 1024; lag++) {
    let score = 0;
    for (let i = 0; i + lag < b.length && i < a.length; i += 7) score += a[i] * b[i + lag];
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  return best;
}

/**
 * The limiter applies one time-varying gain to the whole mix. Recover it per 5 ms block from the mix before and
 * after the limiter, then apply it to individual stems to see how loud each one ends up in the limited mix.
 */
function limiterGains(pre: AudioBuffer, post: AudioBuffer): { gains: Float64Array; lag: number } {
  const lag = findLag(pre, post);
  const ePre = energyBlocks(pre, BLOCK);
  const ePost = energyBlocks(post, BLOCK, lag);
  const n = Math.min(ePre.length, ePost.length);
  const gains = new Float64Array(n);
  let floor = 0;
  for (let i = 0; i < n; i++) floor = Math.max(floor, ePre[i]);
  for (let i = 0; i < n; i++) gains[i] = ePre[i] > floor * 1e-6 ? ePost[i] / ePre[i] : 0;
  return { gains, lag };
}

const BLOCK = 220;

function weightedEnergy(stem: AudioBuffer, gains: Float64Array | null, scale: number): number {
  const e = energyBlocks(stem, BLOCK);
  let sum = 0;
  for (let i = 0; i < e.length; i++) sum += e[i] * scale * scale * (gains ? (gains[i] ?? 0) : 1);
  return sum;
}

/** Bounces the demo song (and each of its tracks alone) to measure the drums against the other instruments. */
export async function measureMix(
  kit: BuiltInDrumKitId = 'rock',
  masterGain = MASTER_GAIN,
  limiter: LimiterSettings = MASTER_LIMITER,
): Promise<MixMeasurement> {
  const song = createDemoSong();
  song.tracks = song.tracks.map((t) => (isDrumTrack(t) ? { ...t, kit } : t));
  const stems: MixMeasurement['stems'] = [];
  const buffers = new Map<string, AudioBuffer>();
  for (const t of song.tracks) {
    const buf = await bounce(song, [t], false);
    buffers.set(t.id, buf);
    stems.push({ name: t.name, kind: isDrumTrack(t) ? 'drums' : 'pitched', ...loudness(buf) });
  }
  const pre = await bounce(song, song.tracks, 'gain-only', masterGain);
  const post = await bounce(song, song.tracks, true, masterGain, limiter);
  const { gains } = limiterGains(pre, post);
  const drums = song.tracks.filter((t) => isDrumTrack(t));
  const rhythm = song.tracks.filter((t) => /Rhythm/.test(t.name));
  const energy = (ts: Track[], g: Float64Array | null) => ts.reduce((s, t) => s + weightedEnergy(buffers.get(t.id) as AudioBuffer, g, masterGain), 0);
  const balancePre = 10 * Math.log10(energy(drums, null) / energy(rhythm, null));
  const balancePost = 10 * Math.log10(energy(drums, gains) / energy(rhythm, gains));
  // Gain reduction: energy-weighted average gain vs the 99th-percentile (least reduced) gain.
  const ePre = energyBlocks(pre, BLOCK);
  const sorted = [...gains].filter((g) => g > 0).sort((x, y) => x - y);
  const top = sorted[Math.floor(sorted.length * 0.99)] ?? 1;
  let num = 0;
  let den = 0;
  for (let i = 0; i < gains.length; i++) {
    if (gains[i] <= 0) continue;
    num += ePre[i] * (gains[i] / top);
    den += ePre[i];
  }
  const out = loudness(post);
  return { stems, balancePre, balancePost, limiterGr: -10 * Math.log10(num / den), mixPostLimiter: out.loudness, peak: out.peak };
}
