import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// CI audio self-test hook (see scripts/ci-smoke-test.mjs); not loaded in normal use.
if (window.location.search.includes('selftest')) {
  const w = window as unknown as { __riffforgeSelfTest: () => Promise<unknown>; __riffforgeMixTest: (kit?: string, masterGain?: number) => Promise<unknown> };
  w.__riffforgeSelfTest = async () => (await import('./audio/selfTest')).runSelfTest();
  w.__riffforgeMixTest = async (kit, masterGain) => (await import('./audio/selfTest')).measureMix(kit as never, masterGain);
}

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
