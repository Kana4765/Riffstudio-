import type { CustomDrumKit } from '../services/drumKitStorage';
import { isBuiltInKit, type BuiltInDrumKitId, type DrumKitId } from '../types/song';
import type { DrumOutput, VoiceHandle } from './Synthesizers';
import { trimLeadingSilence } from './trimSilence';

/**
 * Built-in drum kits and the recorded-sample player.
 *
 * Every built-in kit plays a recorded General MIDI drum set in MIDI.js format
 * (`MIDI.Soundfont.percussion = { "C2": "data:audio/mp3;base64,..." }`). Each set is its own lazily imported local
 * chunk (Vite `?raw`), so there is no network access at runtime and only the sets a song uses get decoded:
 *  - Rock    — FluidR3_GM standard kit (downloaded on `npm install` by scripts/fetch-drum-kits.mjs), toms and snare
 *              tuned down, hard hits, big room, driven bus
 *  - Metal   — GeneralUser GS Power kit: gated kick with extra beater click and scooped mids, cracking snare,
 *              even "triggered" velocity, heavy bus compression
 *  - Jazz    — GeneralUser GS Jazz kit: small kick, wide soft dynamics, ride forward, open room, light bus
 *  - Pop     — GeneralUser GS Standard kit: tight, polished, crisp snare
 *  - Electro — GeneralUser GS 808/909 kit: 808 boom kick, 909 snare, 808 hats, toms and cymbal
 * The GeneralUser kits are rendered by scripts/render-generaluser-kits.py and committed to the repository.
 * A recorded set that fails to load falls back to FluidR3 with the same voicing (Electro falls back to the
 * synthesised drum machine in ElectroKit.ts).
 *
 * Custom kits (IndexedDB, see drumKitStorage.ts) are decoded and auto-trimmed on demand and cached per kit id.
 * A custom sample plays at its natural recorded pitch; empty slots fall back to the kit's built-in `baseKit`.
 * Any note with no sample anywhere makes `play()` return null, and the caller then uses a synth.
 */

export type DrumKitStatus =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; samples: number; failed: number; source?: string }
  | { state: 'machine' }
  | { state: 'unavailable'; reason: string };

export type DrumBank = 'fluidr3' | 'gu-power' | 'gu-jazz' | 'gu-standard' | 'gu-808';

const BANK_LABELS: Record<DrumBank, string> = {
  fluidr3: 'FluidR3 Standard',
  'gu-power': 'GeneralUser GS Power',
  'gu-jazz': 'GeneralUser GS Jazz',
  'gu-standard': 'GeneralUser GS Standard',
  'gu-808': 'GeneralUser GS 808/909',
};

/** Each set is a separate local chunk, imported only when a kit that uses it is selected. */
const BANK_SOURCES: Record<DrumBank, () => Promise<string>> = {
  fluidr3: async () => (await import('../assets/drumkits/fluidr3-percussion-mp3.js?raw')).default,
  'gu-power': async () => (await import('../assets/drumkits/generaluser/metal-mp3.js?raw')).default,
  'gu-jazz': async () => (await import('../assets/drumkits/generaluser/jazz-mp3.js?raw')).default,
  'gu-standard': async () => (await import('../assets/drumkits/generaluser/pop-mp3.js?raw')).default,
  'gu-808': async () => (await import('../assets/drumkits/generaluser/electro-mp3.js?raw')).default,
};

export interface DrumKitInfo {
  id: BuiltInDrumKitId;
  label: string;
  description: string;
  /** Recorded set the kit plays. */
  bank: DrumBank;
}

export const DRUM_KITS: readonly DrumKitInfo[] = [
  { id: 'rock', label: 'Rock', description: 'Big, roomy rock kit with low toms', bank: 'fluidr3' },
  { id: 'metal', label: 'Metal', description: 'Gated clicky kick, cracking snare, even hits', bank: 'gu-power' },
  { id: 'jazz', label: 'Jazz', description: 'Small kit, soft dynamics, ride forward', bank: 'gu-jazz' },
  { id: 'pop', label: 'Pop', description: 'Tight, polished studio kit', bank: 'gu-standard' },
  { id: 'electro', label: 'Electro', description: '808 kick, 909 snare, 808 hats and toms', bank: 'gu-808' },
];

export function kitInfo(id: BuiltInDrumKitId): DrumKitInfo {
  return DRUM_KITS.find((k) => k.id === id) ?? DRUM_KITS[0];
}

export function builtInKitLabel(id: BuiltInDrumKitId): string {
  return kitInfo(id).label;
}

interface EqBand {
  type: 'peaking' | 'lowshelf' | 'highshelf' | 'highpass';
  freq: number;
  gain?: number;
  q?: number;
}

export interface Voicing {
  /** Semitone shift per GM note (playbackRate). */
  pitch: Partial<Record<number, number>>;
  /** Linear gain trim per GM note. */
  gain: Partial<Record<number, number>>;
  /** Room-reverb send per GM note. */
  room: Partial<Record<number, number>>;
  /** Overall kit gain. */
  level: number;
  /** Velocity response: level = floor + (1 - floor) * v^curve. */
  velCurve: number;
  velFloor: number;
  /** Lowpass cutoff of the softest hit (harder hits open up to full bandwidth). */
  softCutoff: number;
  /** Extra EQ per GM note. */
  eq?: Partial<Record<number, readonly EqBand[]>>;
  /** Longest ring per GM note in seconds; longer samples fade out over 80 ms (gating). */
  maxLength?: Partial<Record<number, number>>;
}

const ROOM_DEFAULT: Partial<Record<number, number>> = {
  36: 0,
  38: 0.32,
  42: 0.06,
  46: 0.1,
  41: 0.28,
  45: 0.26,
  48: 0.24,
  49: 0.22,
  51: 0.14,
  53: 0.12,
  52: 0.2,
};

const TOMS = [41, 45, 48] as const;
const each = <T,>(notes: readonly number[], value: T): Partial<Record<number, T>> => Object.fromEntries(notes.map((n) => [n, value]));

/**
 * Per-kit voicing. The GeneralUser kits are rendered about 12 dB hotter than FluidR3, so their `level` brings their
 * kick and snare to roughly the Rock kit's loudness (Metal ~2 dB hotter, Jazz ~1 dB softer); CI checks this.
 */
export const KIT_VOICINGS: Record<BuiltInDrumKitId, Voicing> = {
  rock: {
    pitch: { 36: -1, 38: -1.5, 41: -2, 45: -2, 48: -2, 49: -0.5, 52: -0.5 },
    gain: { 36: 1.25, 38: 1.15, 42: 0.7, 46: 0.75, 41: 1.1, 45: 1.05, 48: 1.0, 49: 0.85, 51: 0.7, 53: 0.7, 52: 0.85 },
    room: { ...ROOM_DEFAULT, 38: 0.5, 41: 0.42, 45: 0.4, 48: 0.38, 49: 0.3 },
    level: 1.0,
    velCurve: 1.6,
    velFloor: 0,
    softCutoff: 3500,
  },
  metal: {
    pitch: { 41: -1, 45: -1, 48: -1 },
    gain: { 36: 1.3, 38: 1.15, 42: 1.1, 46: 1.0, 41: 1.05, 45: 1.0, 48: 1.0, 49: 0.85, 51: 1.0, 53: 1.0, 52: 0.9 },
    room: { ...ROOM_DEFAULT, 38: 0.24, 41: 0.2, 45: 0.2, 48: 0.18, 49: 0.18, 52: 0.16 },
    level: 0.24,
    // Triggered-sounding: every hit lands close to full level.
    velCurve: 1,
    velFloor: 0.5,
    softCutoff: 9000,
    eq: {
      36: [
        { type: 'highpass', freq: 35 },
        { type: 'lowshelf', freq: 75, gain: 3 },
        { type: 'peaking', freq: 380, gain: -8, q: 1.2 },
        { type: 'peaking', freq: 4200, gain: 10, q: 1.3 },
      ],
      38: [
        { type: 'peaking', freq: 220, gain: 3, q: 1 },
        { type: 'peaking', freq: 5000, gain: 4, q: 0.8 },
      ],
      ...each(TOMS, [
        { type: 'peaking', freq: 450, gain: -4, q: 1 },
        { type: 'peaking', freq: 4000, gain: 3, q: 1 },
      ] as const),
    },
    maxLength: { 36: 0.3, 41: 1.2, 45: 1.0, 48: 0.9 },
  },
  jazz: {
    pitch: { 41: 2, 45: 2, 48: 2 },
    gain: { 36: 0.85, 38: 0.9, 42: 1.1, 46: 1.0, 41: 1.0, 45: 1.0, 48: 1.0, 49: 0.75, 51: 1.3, 53: 1.3, 52: 0.7 },
    room: { ...ROOM_DEFAULT, 36: 0.14, 38: 0.45, 41: 0.42, 45: 0.42, 48: 0.4, 49: 0.36, 51: 0.32, 53: 0.32 },
    level: 0.36,
    // Wide dynamics: ghost notes really are quiet.
    velCurve: 2.1,
    velFloor: 0,
    softCutoff: 2200,
    eq: {
      36: [{ type: 'highpass', freq: 45 }],
      51: [{ type: 'peaking', freq: 6500, gain: 2, q: 0.8 }],
    },
  },
  pop: {
    pitch: {},
    gain: { 36: 1.15, 38: 1.0, 42: 1.0, 46: 0.95, 41: 1.0, 45: 1.0, 48: 1.0, 49: 0.8, 51: 1.0, 53: 1.0, 52: 0.8 },
    room: { ...ROOM_DEFAULT, 38: 0.38, 41: 0.22, 45: 0.22, 48: 0.2 },
    level: 0.28,
    velCurve: 1.4,
    velFloor: 0.1,
    softCutoff: 4500,
    eq: {
      36: [
        { type: 'lowshelf', freq: 60, gain: 3 },
        { type: 'peaking', freq: 320, gain: -4, q: 1 },
        { type: 'peaking', freq: 3000, gain: 3, q: 1 },
      ],
      38: [
        { type: 'peaking', freq: 200, gain: 2, q: 1 },
        { type: 'highshelf', freq: 6000, gain: 3 },
      ],
      42: [{ type: 'highshelf', freq: 8000, gain: 2 }],
    },
    maxLength: { 41: 1.4, 45: 1.4, 48: 1.2 },
  },
  electro: {
    pitch: {},
    gain: { 36: 1.1, 38: 0.95, 42: 1.0, 46: 0.95, 41: 1.0, 45: 1.0, 48: 1.0, 49: 0.9, 51: 0.85, 53: 0.85, 52: 0.8 },
    room: { 38: 0.2, 41: 0.12, 45: 0.12, 48: 0.12, 49: 0.12, 51: 0.08, 53: 0.08, 52: 0.12 },
    level: 0.21,
    velCurve: 1.2,
    velFloor: 0.2,
    softCutoff: 6000,
  },
};

const SAMPLE_PATTERN = /["']([A-G][b#]?-?\d+)["']\s*:\s*["']data:audio\/mp3;base64,([^"']+)["']/g;

const SEMITONES: Record<string, number> = {
  C: 0,
  Db: 1,
  'C#': 1,
  D: 2,
  Eb: 3,
  'D#': 3,
  E: 4,
  F: 5,
  Gb: 6,
  'F#': 6,
  G: 7,
  Ab: 8,
  'G#': 8,
  A: 9,
  Bb: 10,
  'A#': 10,
  B: 11,
};

/** MIDI.js note name ("C2", "Gb2", "Db3", "C#-1") to MIDI number, with C4 = 60 (so C2 = 36). */
export function noteNameToMidi(name: string): number | null {
  const m = /^([A-G][b#]?)(-?\d+)$/.exec(name);
  if (!m) return null;
  const semitone = SEMITONES[m[1]];
  if (semitone === undefined) return null;
  const midi = (Number(m[2]) + 1) * 12 + semitone;
  return midi >= 0 && midi <= 127 ? midi : null;
}

/** Extracts `{ midiNote -> base64 MP3 }` from a MIDI.js soundfont file. */
export function parseMidiJsSoundfont(source: string): Map<number, string> {
  const out = new Map<number, string>();
  SAMPLE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SAMPLE_PATTERN.exec(source)) !== null) {
    const midi = noteNameToMidi(match[1]);
    if (midi !== null) out.set(midi, match[2]);
  }
  return out;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/** Wraps decodeAudioData in a promise; older WebViews only support the callback form. */
function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const maybe = ctx.decodeAudioData(data, resolve, (err) => reject(err ?? new Error('decode failed')));
    if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject);
  });
}

/** Custom samples: natural pitch, unity gain, standard room sends. */
const CUSTOM_VOICING: Voicing = { pitch: {}, gain: {}, room: ROOM_DEFAULT, level: 1.0, velCurve: 1.6, velFloor: 0, softCutoff: 3500 };

export type CustomKitLoadState = 'loading' | 'ready';

interface CustomKitEntry {
  updatedAt: number;
  baseKit: BuiltInDrumKitId;
  name: string;
  buffers: Map<number, AudioBuffer>;
  failed: number[];
  state: CustomKitLoadState;
  promise: Promise<void>;
}

const CHOKE_RAMP = 0.025;
const GATE_RAMP = 0.08;
const HUMANIZE_RATE = 0.012;
const HUMANIZE_GAIN = 0.03;

/** AudioBuffers aren't tied to a context, so samples decode in an OfflineAudioContext at app start. */
function createDecodeContext(): BaseAudioContext {
  return new OfflineAudioContext(1, 1, 44100);
}

interface BankEntry {
  buffers: Map<number, AudioBuffer>;
  status: DrumKitStatus;
  promise: Promise<void> | null;
}

export class DrumSampler {
  private readonly banks = new Map<DrumBank, BankEntry>();
  private readonly custom = new Map<string, CustomKitEntry>();
  private readonly listeners = new Set<() => void>();
  private readonly makeDecodeContext: () => BaseAudioContext;
  private readonly sources: Record<DrumBank, () => Promise<string>>;

  constructor(makeDecodeContext: () => BaseAudioContext = createDecodeContext, sources: Record<DrumBank, () => Promise<string>> = BANK_SOURCES) {
    this.makeDecodeContext = makeDecodeContext;
    this.sources = sources;
  }

  private bank(id: DrumBank): BankEntry {
    let entry = this.banks.get(id);
    if (!entry) {
      entry = { buffers: new Map(), status: { state: 'idle' }, promise: null };
      this.banks.set(id, entry);
    }
    return entry;
  }

  /** Status of FluidR3, the set every recorded kit falls back to. */
  get kitStatus(): DrumKitStatus {
    return this.bank('fluidr3').status;
  }

  /** What the given kit will actually play, for the kit badge. */
  statusFor(kitId: DrumKitId, fallbackBase: BuiltInDrumKitId = 'rock'): DrumKitStatus {
    const base = this.baseKitOf(kitId, fallbackBase);
    const info = kitInfo(base);
    const own = this.bank(info.bank).status;
    if (own.state === 'ready') return { ...own, source: BANK_LABELS[info.bank] };
    if (own.state === 'unavailable' && base === 'electro') return { state: 'machine' };
    if (own.state === 'unavailable' && info.bank !== 'fluidr3') {
      const fluid = this.kitStatus;
      return fluid.state === 'ready' ? { ...fluid, source: `FluidR3 (${BANK_LABELS[info.bank]} missing)` } : fluid;
    }
    return own;
  }

  /** Changes whenever any sample set's loading state changes (cheap equality key for React state). */
  get statusKey(): string {
    return [...this.banks.entries()].map(([id, b]) => `${id}:${b.status.state}`).join('|');
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  /** Decodes FluidR3 (the fallback for every recorded kit) before any user gesture; later calls reuse it. */
  load(): Promise<void> {
    return this.loadBank('fluidr3');
  }

  /** Makes sure the samples a kit needs are decoded (FluidR3 too, as the fallback). */
  async ensureKit(kitId: DrumKitId, fallbackBase: BuiltInDrumKitId = 'rock'): Promise<void> {
    const info = kitInfo(this.baseKitOf(kitId, fallbackBase));
    await Promise.all([this.loadBank('fluidr3'), this.loadBank(info.bank)]);
  }

  loadBank(id: DrumBank): Promise<void> {
    const entry = this.bank(id);
    entry.promise ??= this.doLoad(id, entry);
    return entry.promise;
  }

  private async doLoad(id: DrumBank, entry: BankEntry): Promise<void> {
    const set = (status: DrumKitStatus) => {
      entry.status = status;
      this.emit();
    };
    set({ state: 'loading' });
    let text: string;
    try {
      text = await this.sources[id]();
    } catch (err) {
      set({ state: 'unavailable', reason: `kit file missing (${err instanceof Error ? err.message : String(err)})` });
      return;
    }
    const samples = parseMidiJsSoundfont(text);
    if (samples.size === 0) {
      set({ state: 'unavailable', reason: `${BANK_LABELS[id]} samples not downloaded — run \`npm run fetch-drums\`` });
      return;
    }
    let failed = 0;
    let decodeCtx: BaseAudioContext;
    try {
      decodeCtx = this.makeDecodeContext();
    } catch (err) {
      set({ state: 'unavailable', reason: `Web Audio unavailable (${err instanceof Error ? err.message : String(err)})` });
      return;
    }
    await Promise.all(
      [...samples.entries()].map(async ([midi, b64]) => {
        try {
          entry.buffers.set(midi, await decode(decodeCtx, base64ToArrayBuffer(b64)));
        } catch {
          failed += 1;
        }
      }),
    );
    if (entry.buffers.size === 0) set({ state: 'unavailable', reason: 'samples could not be decoded' });
    else set({ state: 'ready', samples: entry.buffers.size, failed });
  }

  has(midiNote: number): boolean {
    return this.bank('fluidr3').buffers.has(midiNote);
  }

  // ----------------------------------------------------------------------------------- custom kits

  /**
   * Built-in kit behind any kit id: itself, or the base kit of a custom kit. `fallbackBase` is used for a
   * custom kit that isn't loaded on this device (the song stores the base it was made with).
   */
  baseKitOf(kitId: DrumKitId, fallbackBase: BuiltInDrumKitId = 'rock'): BuiltInDrumKitId {
    if (isBuiltInKit(kitId)) return kitId;
    return this.custom.get(kitId)?.baseKit ?? fallbackBase;
  }

  /** Picks the sample for a hit: custom slot (natural pitch) -> base built-in kit (with its voicing). */
  private resolve(kitId: DrumKitId, midiNote: number, fallbackBase: BuiltInDrumKitId): { buffer: AudioBuffer; voicing: Voicing } | null {
    if (!isBuiltInKit(kitId)) {
      const own = this.custom.get(kitId)?.buffers.get(midiNote);
      if (own) return { buffer: own, voicing: CUSTOM_VOICING };
    }
    const base = this.baseKitOf(kitId, fallbackBase);
    const own = this.banks.get(kitInfo(base).bank)?.buffers.get(midiNote);
    if (own) return { buffer: own, voicing: KIT_VOICINGS[base] };
    // A missing recorded set: FluidR3 with the kit's voicing, except Electro, which uses the drum-machine synth.
    if (base === 'electro') return null;
    const fluid = this.banks.get('fluidr3')?.buffers.get(midiNote);
    return fluid ? { buffer: fluid, voicing: KIT_VOICINGS[base] } : null;
  }

  customKitState(kitId: string): { state: CustomKitLoadState; pieces: number; failed: number[]; updatedAt: number } | null {
    const e = this.custom.get(kitId);
    return e ? { state: e.state, pieces: e.buffers.size, failed: e.failed, updatedAt: e.updatedAt } : null;
  }

  /**
   * Decodes (and auto-trims) a custom kit if it isn't cached at this revision yet. Pieces that fail to
   * decode are reported in `failed` and keep using the base kit.
   */
  ensureCustomKit(kit: CustomDrumKit): Promise<void> {
    const cached = this.custom.get(kit.id);
    if (cached && cached.updatedAt === kit.updatedAt) {
      cached.baseKit = kit.baseKit;
      cached.name = kit.name;
      return cached.promise;
    }
    const entry: CustomKitEntry = {
      updatedAt: kit.updatedAt,
      baseKit: kit.baseKit,
      name: kit.name,
      // Keep the previous buffers audible while the new revision decodes.
      buffers: cached ? new Map(cached.buffers) : new Map(),
      failed: [],
      state: 'loading',
      promise: Promise.resolve(),
    };
    this.custom.set(kit.id, entry);
    entry.promise = (async () => {
      const decoded = new Map<number, AudioBuffer>();
      const failed: number[] = [];
      let decodeCtx: BaseAudioContext;
      try {
        decodeCtx = this.makeDecodeContext();
      } catch {
        entry.state = 'ready';
        return;
      }
      await Promise.all(
        Object.entries(kit.samples).map(async ([note, sample]) => {
          if (!sample) return;
          try {
            decoded.set(Number(note), await decodeUserSample(decodeCtx, sample.arrayBuffer));
          } catch {
            failed.push(Number(note));
          }
        }),
      );
      // A newer revision may have replaced this entry while decoding; only publish if we're still current.
      if (this.custom.get(kit.id) === entry) {
        entry.buffers = decoded;
        entry.failed = failed.sort((a, b) => a - b);
        entry.state = 'ready';
        this.emit();
      }
    })();
    this.emit();
    return entry.promise;
  }

  /** Frees decoded audio for kits that are no longer used or no longer exist. */
  retainCustomKits(ids: Iterable<string>): void {
    const keep = new Set(ids);
    let changed = false;
    for (const id of [...this.custom.keys()]) {
      if (!keep.has(id)) {
        this.custom.delete(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Resolves when every custom kit currently decoding has finished. */
  async whenCustomKitsReady(): Promise<void> {
    await Promise.all([...this.custom.values()].map((e) => e.promise));
  }

  /**
   * Plays one recorded hit into the drum bus. Returns null when no decoded sample exists for the note, so
   * the caller can fall back to the synth.
   */
  play(
    ctx: BaseAudioContext,
    out: DrumOutput,
    midiNote: number,
    velocity: number,
    time: number,
    kit: DrumKitId,
    fallbackBase: BuiltInDrumKitId = 'rock',
  ): VoiceHandle | null {
    const resolved = this.resolve(kit, midiNote, fallbackBase);
    if (!resolved) return null;
    const { buffer, voicing } = resolved;
    const v = Math.min(127, Math.max(1, velocity)) / 127;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const semis = voicing.pitch[midiNote] ?? 0;
    const rate = Math.pow(2, semis / 12) * (1 + (Math.random() * 2 - 1) * HUMANIZE_RATE);
    src.playbackRate.value = rate;

    // Softer hits are also darker, the way a real drum responds.
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = Math.min(ctx.sampleRate * 0.45, voicing.softCutoff + 18000 * Math.pow(v, 1.3));
    tone.Q.value = 0;
    const nodes: AudioNode[] = [src, tone];
    let chainEnd: AudioNode = src.connect(tone);
    for (const band of voicing.eq?.[midiNote] ?? []) {
      const f = ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = Math.min(ctx.sampleRate * 0.45, band.freq);
      f.Q.value = band.q ?? 0.7071;
      f.gain.value = band.gain ?? 0;
      chainEnd = chainEnd.connect(f);
      nodes.push(f);
    }

    const shaped = voicing.velFloor + (1 - voicing.velFloor) * Math.pow(v, voicing.velCurve);
    const level = shaped * (voicing.gain[midiNote] ?? 1) * voicing.level * (1 + (Math.random() * 2 - 1) * HUMANIZE_GAIN);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(level, time);
    chainEnd.connect(amp).connect(out.dry);
    nodes.push(amp);
    const roomLevel = voicing.room[midiNote] ?? 0;
    if (roomLevel > 0) {
      const send = ctx.createGain();
      send.gain.value = roomLevel;
      amp.connect(send).connect(out.room);
      nodes.push(send);
    }

    src.start(time);
    let endTime = time + buffer.duration / rate;
    const gate = voicing.maxLength?.[midiNote];
    if (gate !== undefined && endTime > time + gate + GATE_RAMP) {
      // Gated ring (tight metal kick, shorter toms).
      amp.gain.setValueAtTime(level, time + gate);
      amp.gain.linearRampToValueAtTime(0, time + gate + GATE_RAMP);
      endTime = time + gate + GATE_RAMP + 0.005;
      src.stop(endTime);
    }
    src.onended = () => {
      for (const n of nodes) n.disconnect();
    };

    return {
      get endTime() {
        return endTime;
      },
      release(at: number) {
        // Choke (e.g. closed hi-hat cutting an open hi-hat): 25 ms fade, then stop.
        if (at >= endTime) return;
        if (at < time) {
          // Released before it started (a seek flushed it): never sound.
          amp.gain.cancelScheduledValues(at);
          amp.gain.setValueAtTime(0, at);
          try {
            src.stop(time);
          } catch {
            // Already stopped.
          }
          endTime = time;
          return;
        }
        const t = Math.max(at, time);
        // Inside a gate fade the voice is already fading out: let it finish.
        if (gate !== undefined && t >= time + gate) return;
        amp.gain.cancelScheduledValues(t);
        amp.gain.setValueAtTime(level, t);
        amp.gain.linearRampToValueAtTime(0, t + CHOKE_RAMP);
        try {
          src.stop(t + CHOKE_RAMP + 0.005);
        } catch {
          // Already stopped.
        }
        endTime = t + CHOKE_RAMP + 0.005;
      },
    };
  }
}

/**
 * Decodes a user-supplied sample (upload or mic recording) and removes leading silence below -48 dBFS.
 * Very long files are cut to 12 s, which is plenty for any single drum hit.
 */
export async function decodeUserSample(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // decodeAudioData detaches its input, so decode a copy and leave the stored bytes intact.
  const decoded = await decode(ctx, data.slice(0));
  const { buffer } = trimLeadingSilence(ctx, decoded);
  const maxLength = Math.floor(buffer.sampleRate * 12);
  if (buffer.length <= maxLength) return buffer;
  const cut = ctx.createBuffer(buffer.numberOfChannels, maxLength, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) cut.getChannelData(c).set(buffer.getChannelData(c).subarray(0, maxLength));
  return cut;
}

/** App-wide sampler: one decode of the bundled kit, shared by every drum track. */
export const drumSampler = new DrumSampler();
