import { BEND_SEMITONES, PPQ, bendTypeOf, isBuiltInKit, isChokeable, isDrumTrack, type BuiltInDrumKitId, type FxChainSettings, type PitchedTrack, type Song, type Track } from '../types/song';
import { CHOKE_PRESSURE_DELAY, TOONTRACK_CRASH_MUTE } from './drumMap';
import { gmProgramOf, trackSound } from '../audio/gmInstruments';
import { barStartTicks, beatTicks, getBarTempo, harmonicPitch, layoutBar, notePitch, tieExtensions } from './timing';

/** GS drum-kit programs: 0 Standard, 16 Power, 25 TR-808, 32 Jazz. */
const GM_DRUM_KIT_PROGRAM: Record<BuiltInDrumKitId, number> = { rock: 16, metal: 16, jazz: 32, pop: 0, electro: 25 };

interface MidiEvent {
  tick: number;
  /** Lower sorts first at equal ticks (meta < control < note-off < bend < note-on). */
  order: number;
  data: number[];
}

function vlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function textBytes(text: string): number[] {
  const encoded = new TextEncoder().encode(text);
  return Array.from(encoded.slice(0, 127));
}

function metaEvent(type: number, payload: number[]): number[] {
  return [0xff, type, ...vlq(payload.length), ...payload];
}

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function u16(n: number): number[] {
  return [(n >>> 8) & 0xff, n & 0xff];
}

function buildTrackChunk(events: MidiEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const ev of sorted) {
    body.push(...vlq(ev.tick - last), ...ev.data);
    last = ev.tick;
  }
  body.push(...vlq(0), ...metaEvent(0x2f, []));
  return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body];
}

/**
 * General MIDI program for a pitched track (also used for the Guitar Pro export): the track's sampled instrument,
 * so the .mid sounds the same in Windows' GM synth or a DAW. A clean electric played through the app's drive pedals
 * is written as the overdriven / distortion guitar it sounds like. Classic-synth tracks pick by type and pedals.
 */
export function gmProgram(track: PitchedTrack): number {
  const fx: FxChainSettings = track.fxChain;
  const sound = trackSound(track);
  if (sound.engine === 'sampled') {
    if (sound.instrument === 'electric_guitar_clean' && fx.distortion.enabled) return 30;
    if (sound.instrument === 'electric_guitar_clean' && fx.overdrive.enabled) return 29;
    if (sound.instrument === 'electric_bass_finger' && (fx.distortion.enabled || fx.overdrive.enabled)) return 34;
    return gmProgramOf(sound.instrument);
  }
  switch (track.instrumentType) {
    case 'acoustic-guitar':
      return 25; // Acoustic Guitar (steel)
    case 'bass':
      return fx.distortion.enabled || fx.overdrive.enabled ? 34 : 33; // Picked / Finger bass
    case 'synth':
      return 81; // Lead 2 (sawtooth)
    case 'electric-guitar':
      if (fx.distortion.enabled) return 30; // Distortion Guitar
      if (fx.overdrive.enabled) return 29; // Overdriven Guitar
      return 27; // Electric Guitar (clean)
  }
}

function pan14(pan: number): number {
  return Math.max(0, Math.min(127, Math.round(64 + pan * 63)));
}

function trackHeaderEvents(track: Track, channel: number): MidiEvent[] {
  const events: MidiEvent[] = [
    { tick: 0, order: 0, data: metaEvent(0x03, textBytes(track.name)) },
    { tick: 0, order: 1, data: [0xb0 | channel, 7, Math.round(Math.max(0, Math.min(1, track.volume)) * 127)] },
    { tick: 0, order: 1, data: [0xb0 | channel, 10, pan14(track.pan)] },
  ];
  if (!isDrumTrack(track)) {
    // Pitch-bend sensitivity = 3 semitones (RPN 0,0) so ½, full and 1½-step bends all fit the bend range.
    events.push(
      { tick: 0, order: 1, data: [0xb0 | channel, 101, 0] },
      { tick: 0, order: 1, data: [0xb0 | channel, 100, 0] },
      { tick: 0, order: 1, data: [0xb0 | channel, 6, BEND_RANGE] },
      { tick: 0, order: 1, data: [0xb0 | channel, 38, 0] },
      { tick: 0, order: 2, data: [0xc0 | channel, gmProgram(track)] },
    );
  }
  return events;
}

/** Pitch-bend range written to every pitched channel (semitones). */
const BEND_RANGE = 3;
/** Tremolo picking: sixteenths. */
const TREMOLO_TICKS = PPQ / 4;

/** 14-bit pitch-bend value for an upward bend of `semis` semitones. */
function bendValue(semis: number): number {
  return 8192 + (8191 * Math.min(BEND_RANGE, semis)) / BEND_RANGE;
}

function pitchBendEvent(tick: number, channel: number, value14: number): MidiEvent {
  const v = Math.max(0, Math.min(16383, Math.round(value14)));
  return { tick, order: 3, data: [0xe0 | channel, v & 0x7f, (v >> 7) & 0x7f] };
}

function pitchedTrackEvents(song: Song, track: PitchedTrack, channel: number): MidiEvent[] {
  const events = trackHeaderEvents(track, channel);
  const { starts } = barStartTicks(song.bars);
  const ties = tieExtensions(track, song.bars);
  song.bars.forEach((bar, barIdx) => {
    const layout = layoutBar(track, bar);
    for (const lb of layout.beats) {
      if (!lb.fits || lb.beat.isRest) continue;
      const start = starts[barIdx] + lb.startTick;
      const length = beatTicks(lb.beat);
      // One pitch-bend curve per beat (MIDI bends the whole channel): the largest bend in the beat wins.
      const bends = lb.beat.notes.map((n) => bendTypeOf(n.bend)).filter((b) => b !== false);
      const bend = bends.includes('pre') ? 'pre' : bends.sort((a, b) => BEND_SEMITONES[b] - BEND_SEMITONES[a])[0];
      const vibrato = lb.beat.notes.some((n) => n.vibrato && !n.dead);
      for (const note of lb.beat.notes) {
        if (note.stringIndex < 1 || note.stringIndex > track.tuning.length || note.tied) continue;
        const held = length + (ties.get(`${lb.beat.id}:${note.stringIndex}`) ?? 0);
        let pitch = Math.round(note.harmonic ? harmonicPitch(track, note) : notePitch(track, note));
        if (note.pinchHarmonic && !note.harmonic) pitch += 19;
        if (pitch < 0 || pitch > 127) continue;
        const legato = note.hammerOn || note.tap === true;
        const velocity = note.dead ? 70 : note.palmMute ? 84 : legato ? 76 : 104;
        // Dead notes and palm mutes are short and percussive; let-ring sustains a whole note longer; everything
        // else rings for ~95% of the value.
        const gate = note.dead
          ? Math.min(held, PPQ / 16)
          : note.palmMute
            ? Math.min(held, PPQ / 4)
            : note.letRing
              ? held + PPQ * 4
              : Math.max(1, Math.round(held * 0.95));
        if (note.tremolo && !note.dead) {
          for (let at = 0, k = 0; at < held; at += TREMOLO_TICKS, k++) {
            const len = Math.min(TREMOLO_TICKS, held - at);
            events.push({ tick: start + at, order: 4, data: [0x90 | channel, pitch, k % 2 === 0 ? 100 : 88] });
            events.push({ tick: start + at + Math.max(1, Math.round(len * 0.9)), order: 2, data: [0x80 | channel, pitch, 0] });
          }
          continue;
        }
        events.push({ tick: start, order: 4, data: [0x90 | channel, pitch, velocity] });
        events.push({ tick: start + gate, order: 2, data: [0x80 | channel, pitch, 0] });
      }
      if (bend === 'pre') {
        events.push(pitchBendEvent(start, channel, bendValue(BEND_SEMITONES.pre)));
        events.push(pitchBendEvent(start + length, channel, 8192));
      } else if (bend) {
        const rise = Math.max(1, Math.round(length * 0.35));
        const steps = 8;
        const top = bendValue(BEND_SEMITONES[bend]) - 8192;
        for (let s = 0; s <= steps; s++) {
          events.push(pitchBendEvent(start + Math.round((rise * s) / steps), channel, 8192 + (top * s) / steps));
        }
        events.push(pitchBendEvent(start + length, channel, 8192));
      }
      if (vibrato) {
        // Modulation wheel for vibrato, as GM and most DAW instruments read it.
        events.push({ tick: start, order: 1, data: [0xb0 | channel, 1, 64] });
        events.push({ tick: start + length, order: 1, data: [0xb0 | channel, 1, 0] });
      }
    }
  });
  return events;
}

function drumTrackEvents(song: Song, track: Track & { instrumentType: 'drums' }): MidiEvent[] {
  const channel = 9;
  const events = trackHeaderEvents(track, channel);
  // GS / GM2 drum-kit program on channel 10. Custom kits use the program of the built-in kit they fall back to.
  const base = isBuiltInKit(track.kit ?? 'rock') ? (track.kit as BuiltInDrumKitId) : (track.kitBase ?? 'rock');
  events.push({ tick: 0, order: 2, data: [0xc9, GM_DRUM_KIT_PROGRAM[base]] });
  const { starts } = barStartTicks(song.bars);
  for (const hit of track.hits) {
    const barStart = starts[hit.barIndex];
    if (barStart === undefined) continue;
    const tick = barStart + hit.tickOffset;
    const vel = Math.max(1, Math.min(127, Math.round(hit.velocity)));
    const choke = hit.choke === true && isChokeable(hit.midiNote);
    // EZdrummer / Superior Drummer chokes (see drumMap.ts): a choked crash is the Cymbal 1 mute hit; ride and China
    // are struck, then grabbed with note pressure a sixteenth later.
    const note = choke && hit.midiNote === 49 ? TOONTRACK_CRASH_MUTE : hit.midiNote;
    events.push({ tick, order: 4, data: [0x99, note, vel] });
    events.push({ tick: tick + PPQ / 8, order: 2, data: [0x89, note, 0] });
    if (choke && note === hit.midiNote) {
      events.push({ tick: tick + CHOKE_PRESSURE_DELAY, order: 3, data: [0xa9, note, 127] });
      events.push({ tick: tick + CHOKE_PRESSURE_DELAY + PPQ / 16, order: 3, data: [0xa9, note, 0] });
    }
  }
  return events;
}

function conductorEvents(song: Song): MidiEvent[] {
  const events: MidiEvent[] = [{ tick: 0, order: 0, data: metaEvent(0x03, textBytes(song.title || 'Untitled')) }];
  const { starts } = barStartTicks(song.bars);
  let prevSig = '';
  let prevTempo = -1;
  song.bars.forEach((bar, i) => {
    const sig = `${bar.numerator}/${bar.denominator}`;
    if (sig !== prevSig) {
      const dd = Math.log2(bar.denominator);
      const clocks = bar.denominator === 8 ? 12 : 24;
      events.push({ tick: starts[i], order: 0, data: metaEvent(0x58, [bar.numerator, dd, clocks, 8]) });
      prevSig = sig;
    }
    const tempo = getBarTempo(song, i);
    if (tempo !== prevTempo) {
      const mpqn = Math.round(60_000_000 / tempo);
      events.push({ tick: starts[i], order: 0, data: metaEvent(0x51, [(mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff]) });
      prevTempo = tempo;
    }
    // Section markers show up as markers in the DAW; bar notes as text events.
    if (bar.section) events.push({ tick: starts[i], order: 0, data: metaEvent(0x06, textBytes(bar.section)) });
    if (bar.note) events.push({ tick: starts[i], order: 0, data: metaEvent(0x01, textBytes(bar.note)) });
  });
  return events;
}

/** Builds a Standard MIDI File (format 1, 480 PPQ): conductor track + one MTrk per song track. */
export function exportSongToMidi(song: Song): Uint8Array {
  const chunks: number[][] = [buildTrackChunk(conductorEvents(song))];
  let nextChannel = 0;
  for (const track of song.tracks) {
    if (isDrumTrack(track)) {
      chunks.push(buildTrackChunk(drumTrackEvents(song, track)));
    } else {
      if (nextChannel === 9) nextChannel = 10;
      const channel = nextChannel % 16 === 9 ? 10 : nextChannel % 16;
      nextChannel += 1;
      chunks.push(buildTrackChunk(pitchedTrackEvents(song, track, channel)));
    }
  }
  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), ...u16(1), ...u16(chunks.length), ...u16(PPQ)];
  const total = header.length + chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  out.set(header, 0);
  let offset = header.length;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
