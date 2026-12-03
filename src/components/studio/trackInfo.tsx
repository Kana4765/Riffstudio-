import { Drum, Guitar, Piano } from 'lucide-react';
import { builtInKitLabel } from '../../audio/DrumSampler';
import { isBuiltInKit, isDrumTrack, type InstrumentType, type Track } from '../../types/song';

export const INSTRUMENT_LABELS: Record<InstrumentType, string> = {
  'electric-guitar': 'Electric guitar',
  'acoustic-guitar': 'Acoustic guitar',
  bass: 'Bass',
  synth: 'Synth / keys',
  drums: 'Drums',
};

export function InstrumentIcon({ type, size = 16 }: { type: InstrumentType; size?: number }) {
  if (type === 'drums') return <Drum size={size} />;
  if (type === 'synth') return <Piano size={size} />;
  return <Guitar size={size} />;
}

/** One-line description under a track name: tuning or kit. */
export function trackSubtitle(track: Track): string {
  if (isDrumTrack(track)) {
    const kit = track.kit ?? 'rock';
    return isBuiltInKit(kit) ? `${builtInKitLabel(kit)} kit` : `${track.kitName ?? 'Custom'} kit`;
  }
  return `${INSTRUMENT_LABELS[track.instrumentType]} · ${track.tuningPreset}`;
}

/** Short tag for tight spaces (track headers, mixer strips): the tuning, or the kit. */
export function trackTag(track: Track): string {
  if (isDrumTrack(track)) {
    const kit = track.kit ?? 'rock';
    return isBuiltInKit(kit) ? `${builtInKitLabel(kit)} kit` : `${track.kitName ?? 'Custom'} kit`;
  }
  return track.tuningPreset;
}
