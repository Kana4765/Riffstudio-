import { createDemoSong } from '../data/demoSong';
import { BUILT_IN_DRUM_KIT_IDS, DRUM_NOTES, PPQ, isDrumTrack, type BuiltInDrumKitId, type Song, type Track } from '../types/song';
import { barTicks, getBarTempo } from '../utils/timing';
import { MASTER_GAIN, channelGain, compileBarEvents, createMasterBus, stringInstrument } from './AudioEngine';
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
  /** Loudness of the full mix before and after the master limiter, and the output peak. */
  mixPreLimiter: number;
  mixPostLimiter: number;
  /** Loudness the drums add to the final (limited) mix: full mix minus the mix without drums, as power. */
  drumsPostLimiter: number;
  /** Limiter gain reduction over the song (dB, 10 ms blocks with signal): average and 95th percentile. */
  limiterAvgGr: number;
  limiterP95Gr: number;
  peak: number;
}

/** Offline bounce of `tracks` of a song, mirroring AudioEngine's routing and event dispatch. */
async function bounce(song: Song, tracks: Track[], withMaster: boolean | 'gain-only', masterGain = MASTER_GAIN): Promise<AudioBuffer> {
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
  } else sum.connect(withMaster ? createMasterBus(ctx, shelf, masterGain).master : shelf);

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

/** Per-10 ms gain of `post` relative to `pre`, normalised so the least-reduced blocks are 0 dB. */
function gainReduction(pre: AudioBuffer, post: AudioBuffer): { avg: number; p95: number } {
  const block = Math.floor(SR * 0.01);
  const a = pre.getChannelData(0);
  const b = post.getChannelData(0);
  const ratios: number[] = [];
  for (let i = 0; i + block <= Math.min(a.length, b.length); i += block) {
    let ea = 0;
    let eb = 0;
    for (let j = i; j < i + block; j++) {
      ea += a[j] * a[j];
      eb += b[j] * b[j];
    }
    if (ea / block > 1e-5) ratios.push(10 * Math.log10(eb / ea));
  }
  if (ratios.length === 0) return { avg: 0, p95: 0 };
  ratios.sort((x, y) => x - y);
  const top = ratios[Math.floor(ratios.length * 0.99)];
  const grs = ratios.map((r) => top - r);
  return { avg: grs.reduce((s, x) => s + x, 0) / grs.length, p95: [...grs].sort((x, y) => x - y)[Math.floor(grs.length * 0.95)] };
}

/** Bounces the demo song (and each of its tracks alone) to measure the drums against the other instruments. */
export async function measureMix(kit: BuiltInDrumKitId = 'rock', masterGain = MASTER_GAIN): Promise<MixMeasurement> {
  const song = createDemoSong();
  song.tracks = song.tracks.map((t) => (isDrumTrack(t) ? { ...t, kit } : t));
  const stems: MixMeasurement['stems'] = [];
  for (const t of song.tracks) {
    const m = loudness(await bounce(song, [t], false));
    stems.push({ name: t.name, kind: isDrumTrack(t) ? 'drums' : 'pitched', ...m });
  }
  const pre = loudness(await bounce(song, song.tracks, false));
  const post = loudness(await bounce(song, song.tracks, true, masterGain));
  const noDrums = loudness(await bounce(song, song.tracks.filter((t) => !isDrumTrack(t)), true, masterGain));
  const added = 10 ** (post.loudness / 10) - 10 ** (noDrums.loudness / 10);
  const gr = gainReduction(await bounce(song, song.tracks, 'gain-only', masterGain), await bounce(song, song.tracks, true, masterGain));
  return {
    stems,
    mixPreLimiter: pre.loudness,
    mixPostLimiter: post.loudness,
    drumsPostLimiter: added > 0 ? 10 * Math.log10(added) : -120,
    limiterAvgGr: gr.avg,
    limiterP95Gr: gr.p95,
    peak: post.peak,
  };
}
