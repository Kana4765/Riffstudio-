import { scheduleCleanup, type DrumOutput, type VoiceHandle } from './Synthesizers';

/** The six square-wave oscillators of the classic analogue hi-hat/cymbal circuit (Hz). */
const METAL_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800] as const;

/**
 * Analogue-style drum machine (808/909 flavour) synthesised live. The Electro kit normally plays recorded 808/909
 * samples; this is its fallback when those samples can't be loaded, and for any piece without a sample.
 *  - Kick: sine with a fast pitch drop and a long boom, a short click and a little saturation
 *  - Snare: two tuned triangle bodies + bright noise, layered with a three-burst hand clap
 *  - Hats and cymbals: six detuned square waves through band/highpass filters (+ noise for crash/china)
 *  - Toms: pitch-swept sines
 */
export class ElectroKit {
  private readonly ctx: BaseAudioContext;
  private readonly noise: AudioBuffer;
  private readonly drive: Float32Array<ArrayBuffer>;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const len = Math.floor(ctx.sampleRate);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.drive = new Float32Array(1024);
    for (let i = 0; i < this.drive.length; i++) {
      const x = (i / (this.drive.length - 1)) * 2 - 1;
      this.drive[i] = Math.tanh(2.2 * x) / Math.tanh(2.2);
    }
  }

  playDrum(out: DrumOutput, midiNote: number, velocity: number, time: number): VoiceHandle {
    const v = Math.pow(Math.min(127, Math.max(1, velocity)) / 127, 1.2);
    switch (midiNote) {
      case 36:
        return this.kick(out, v, time);
      case 38:
        return this.snare(out, v, time);
      case 42:
        return this.metal(out, v, time, { mult: 1, band: 10000, hp: 7000, decay: 0.045 + 0.03 * v, level: 0.5, noise: 0, room: 0.04 });
      case 46:
        return this.metal(out, v, time, { mult: 1, band: 10000, hp: 7000, decay: 0.42, level: 0.45, noise: 0, room: 0.08 });
      case 48:
        return this.tom(out, v, time, 230, 0.32);
      case 45:
        return this.tom(out, v, time, 165, 0.42);
      case 41:
        return this.tom(out, v, time, 112, 0.58);
      case 49:
        return this.metal(out, v, time, { mult: 1, band: 7500, hp: 4500, decay: 1.5, level: 0.42, noise: 0.35, room: 0.16 });
      case 51:
        return this.metal(out, v, time, { mult: 1.45, band: 6200, hp: 3800, decay: 1.1, level: 0.32, noise: 0.05, room: 0.1, q: 2.5 });
      case 53:
        return this.metal(out, v, time, { mult: 1.9, band: 7000, hp: 4200, decay: 0.9, level: 0.3, noise: 0, room: 0.08, q: 4 });
      case 52:
        return this.metal(out, v, time, { mult: 0.82, band: 4200, hp: 2500, decay: 1.0, level: 0.42, noise: 0.4, room: 0.14, distort: true });
      default:
        return this.tom(out, v, time, 190, 0.35);
    }
  }

  private env(time: number, peak: number, decay: number, attack = 0.0015): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    return g;
  }

  private filter(type: BiquadFilterType, frequency: number, q = 0.7071): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = Math.min(this.ctx.sampleRate * 0.45, frequency);
    f.Q.value = q;
    return f;
  }

  private noiseSource(time: number, duration: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.start(time, Math.random() * Math.max(0, this.noise.duration - duration - 0.02));
    src.stop(time + duration);
    return src;
  }

  private send(out: DrumOutput, node: AudioNode, level: number, nodes: AudioNode[]): void {
    if (level <= 0) return;
    const g = this.ctx.createGain();
    g.gain.value = level;
    node.connect(g).connect(out.room);
    nodes.push(g);
  }

  private handle(nodes: AudioNode[], gains: GainNode[], start: number, end: number): VoiceHandle {
    scheduleCleanup(this.ctx, nodes, end);
    let releasedAt = Number.POSITIVE_INFINITY;
    return {
      endTime: end,
      release(time: number) {
        if (time >= releasedAt || time >= end) return;
        releasedAt = time;
        if (time < start) {
          // Released before it started (a seek flushed it): never sound.
          for (const g of gains) {
            g.gain.cancelScheduledValues(time);
            g.gain.setValueAtTime(0, time);
          }
          return;
        }
        const at = Math.max(time, start + 0.002);
        for (const g of gains) {
          g.gain.cancelScheduledValues(at);
          g.gain.setTargetAtTime(0, at, 0.01);
        }
      },
    };
  }

  private kick(out: DrumOutput, v: number, t: number): VoiceHandle {
    const ctx = this.ctx;
    const decay = 0.45 + 0.25 * v;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(44, t + decay);
    const body = this.env(t, 1.0 * v, decay, 0.002);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.drive;
    const click = this.noiseSource(t, 0.012);
    const clickHp = this.filter('highpass', 2500);
    const clickEnv = this.env(t, 0.35 * v, 0.008, 0.0005);
    const sum = ctx.createGain();
    sum.gain.value = 0.85;
    osc.connect(body).connect(shaper).connect(sum);
    click.connect(clickHp).connect(clickEnv).connect(sum);
    sum.connect(out.dry);
    osc.start(t);
    const end = t + decay + 0.05;
    osc.stop(end);
    return this.handle([osc, body, shaper, click, clickHp, clickEnv, sum], [body, clickEnv], t, end);
  }

  private snare(out: DrumOutput, v: number, t: number): VoiceHandle {
    const ctx = this.ctx;
    const nodes: AudioNode[] = [];
    const gains: GainNode[] = [];
    const sum = ctx.createGain();
    sum.gain.value = 0.8;
    nodes.push(sum);

    // Tuned body.
    for (const [f, lvl] of [
      [190, 0.5],
      [330, 0.3],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * 1.15, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.03);
      const g = this.env(t, lvl * v, 0.11);
      osc.connect(g).connect(sum);
      osc.start(t);
      osc.stop(t + 0.2);
      nodes.push(osc, g);
      gains.push(g);
    }
    // Snappy noise.
    const snap = this.noiseSource(t, 0.3);
    const snapHp = this.filter('highpass', 1800);
    const snapEnv = this.env(t, 0.55 * v, 0.2);
    snap.connect(snapHp).connect(snapEnv).connect(sum);
    nodes.push(snap, snapHp, snapEnv);
    gains.push(snapEnv);
    // Hand clap: three quick bursts and a short reverberant tail.
    const clap = this.noiseSource(t, 0.3);
    const clapBp = this.filter('bandpass', 1150, 1.6);
    const clapEnv = ctx.createGain();
    const peak = 0.75 * v;
    clapEnv.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) {
      const at = t + i * 0.011;
      clapEnv.gain.setValueAtTime(peak, at);
      clapEnv.gain.exponentialRampToValueAtTime(peak * 0.15, at + 0.009);
    }
    clapEnv.gain.setValueAtTime(peak * 0.8, t + 0.033);
    clapEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.033 + 0.17);
    clap.connect(clapBp).connect(clapEnv).connect(sum);
    nodes.push(clap, clapBp, clapEnv);
    gains.push(clapEnv);

    sum.connect(out.dry);
    this.send(out, sum, 0.3, nodes);
    return this.handle(nodes, gains, t, t + 0.32);
  }

  private tom(out: DrumOutput, v: number, t: number, f: number, decay: number): VoiceHandle {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 1.6, t);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    osc.frequency.exponentialRampToValueAtTime(f * 0.85, t + decay);
    const g = this.env(t, 0.85 * v, decay, 0.002);
    const click = this.noiseSource(t, 0.01);
    const clickBp = this.filter('bandpass', 3000, 0.8);
    const clickEnv = this.env(t, 0.15 * v, 0.008, 0.0005);
    const sum = ctx.createGain();
    osc.connect(g).connect(sum);
    click.connect(clickBp).connect(clickEnv).connect(sum);
    sum.connect(out.dry);
    const nodes: AudioNode[] = [osc, g, click, clickBp, clickEnv, sum];
    this.send(out, sum, 0.15, nodes);
    osc.start(t);
    const end = t + decay + 0.05;
    osc.stop(end);
    return this.handle(nodes, [g, clickEnv], t, end);
  }

  private metal(
    out: DrumOutput,
    v: number,
    t: number,
    o: { mult: number; band: number; hp: number; decay: number; level: number; noise: number; room: number; q?: number; distort?: boolean },
  ): VoiceHandle {
    const ctx = this.ctx;
    const nodes: AudioNode[] = [];
    const end = t + o.decay + 0.06;
    const mix = ctx.createGain();
    mix.gain.value = 1 / METAL_FREQS.length;
    nodes.push(mix);
    for (const f of METAL_FREQS) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f * o.mult;
      osc.connect(mix);
      osc.start(t);
      osc.stop(end);
      nodes.push(osc);
    }
    const band = this.filter('bandpass', o.band, o.q ?? 1);
    const hp = this.filter('highpass', o.hp);
    const env = this.env(t, o.level * v, o.decay, 0.001);
    let head: AudioNode = mix.connect(band);
    nodes.push(band, hp, env);
    if (o.distort) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.drive;
      head = head.connect(shaper);
      nodes.push(shaper);
    }
    head.connect(hp).connect(env);
    if (o.noise > 0) {
      const n = this.noiseSource(t, o.decay + 0.05);
      const nHp = this.filter('highpass', o.hp);
      const nGain = ctx.createGain();
      nGain.gain.value = o.noise;
      n.connect(nHp).connect(nGain).connect(env);
      nodes.push(n, nHp, nGain);
    }
    env.connect(out.dry);
    this.send(out, env, o.room, nodes);
    return this.handle(nodes, [env], t, end);
  }
}
