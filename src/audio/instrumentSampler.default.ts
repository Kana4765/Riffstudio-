import { isGmInstrumentId, type GmInstrumentId } from './gmInstruments';
import { InstrumentSampler, type InstrumentLoader } from './InstrumentSampler';

/**
 * The app's sampler over the instrument files in src/assets/instruments/ (scripts/fetch-instruments.mjs). Each file
 * becomes its own lazily loaded chunk; a missing file simply has no loader, and its tracks use the classic synth.
 */
const files = import.meta.glob<string>('../assets/instruments/*-mp3.js', { query: '?raw', import: 'default' });

const loaders: Partial<Record<GmInstrumentId, InstrumentLoader>> = {};
for (const [path, load] of Object.entries(files)) {
  const id = /\/([a-z0-9_]+)-mp3\.js$/.exec(path)?.[1];
  if (isGmInstrumentId(id)) loaders[id] = load;
}

export const instrumentSampler = new InstrumentSampler(loaders);
