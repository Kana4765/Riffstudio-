import { midiToFrequency } from '../utils/timing';
import { scheduleCleanup, type VoiceHandle } from './Synthesizers';

/**
 * The Synth Keyboard's default "vocal guide": a warm, breathy sine/triangle voice with a soft "ah" formant and a
 * gentle delayed vibrato, so a sketched vocal line sits clearly on top of distorted guitars without being harsh.
 * Holds until released (or for `maxDuration` seconds).
 */
export function playGuideVoice(ctx: BaseAudioContext, dest: AudioNode, midi: number, velocity: number, time: number, maxDuration = 12): VoiceHandle {
  const f0 = midiToFrequency(midi);
  const vel = Math.min(1, Math.max(0.05, velocity));
  const sine = ctx.createOscillator();
  sine.type = 'sine';
  sine.frequency.value = f0;
  const tri = ctx.createOscillator();
  tri.type = 'triangle';
  tri.frequency.value = f0;
  tri.detune.value = 4;
  const triGain = ctx.createGain();
  triGain.gain.value = 0.35;

  // Delayed vibrato (about ±20 cents at 5.2 Hz), like a held sung note.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.2;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(0, time);
  depth.gain.setValueAtTime(0, time + 0.35);
  depth.gain.linearRampToValueAtTime(20, time + 0.8);
  lfo.connect(depth);
  depth.connect(sine.detune);
  depth.connect(tri.detune);

  // "Ah" formant on top of a soft low-pass.
  const formant = ctx.createBiquadFilter();
  formant.type = 'peaking';
  formant.frequency.value = 850;
  formant.Q.value = 1.2;
  formant.gain.value = 5;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = Math.min(5000, f0 * 6);
  lowpass.Q.value = 0.3;

  const amp = ctx.createGain();
  const level = 0.22 * (0.35 + 0.65 * vel);
  amp.gain.setValueAtTime(0, time);
  amp.gain.linearRampToValueAtTime(level, time + 0.04);
  amp.gain.setTargetAtTime(level * 0.85, time + 0.04, 0.3);

  sine.connect(formant);
  tri.connect(triGain).connect(formant);
  formant.connect(lowpass).connect(amp).connect(dest);
  let stopAt = time + maxDuration;
  amp.gain.setTargetAtTime(0, stopAt - 0.3, 0.08);
  for (const o of [sine, tri, lfo]) {
    o.start(time);
    o.stop(stopAt);
  }
  scheduleCleanup(ctx, [sine, tri, triGain, lfo, depth, formant, lowpass, amp], stopAt);

  let releasedAt = Number.POSITIVE_INFINITY;
  return {
    get endTime() {
      return stopAt;
    },
    release(at: number) {
      if (at >= releasedAt || at >= stopAt) return;
      releasedAt = at;
      amp.gain.cancelScheduledValues(at);
      if (at <= time) amp.gain.setValueAtTime(0, at);
      else amp.gain.setTargetAtTime(0, at, 0.07);
      stopAt = Math.max(at, time) + 0.5;
      for (const o of [sine, tri, lfo]) o.stop(stopAt);
    },
  };
}
