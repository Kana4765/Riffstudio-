import { BUILT_IN_DRUM_KIT_IDS, DRUM_NOTES, type BuiltInDrumKitId } from '../types/song';
import { drumSampler, type DrumKitStatus } from './DrumSampler';
import { ElectroKit } from './ElectroKit';
import { DrumBus, SynthKit } from './Synthesizers';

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
