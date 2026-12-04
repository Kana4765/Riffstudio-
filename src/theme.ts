import { useSyncExternalStore } from 'react';

/**
 * Colour themes. Each one is a `data-theme` value on <html> that src/index.css maps to the full token set; the
 * choice is saved in localStorage (`riffforge_theme`) and applied before the first paint by public/theme-boot.js.
 */
export type ThemeId = 'graphite' | 'paper' | 'steel';

export const THEMES: readonly { id: ThemeId; label: string; description: string; canvas: string }[] = [
  { id: 'graphite', label: 'Graphite', description: 'Studio Graphite: calibrated dark slate, crimson-rust accent', canvas: '#1b1c1f' },
  { id: 'paper', label: 'Paper', description: 'Score Paper: warm off-white sheets, charcoal ink', canvas: '#f2efe9' },
  { id: 'steel', label: 'Steel', description: 'Industrial Steel: anodized metal, tarnished brass', canvas: '#212224' },
];

export const THEME_KEY = 'riffforge_theme';
export const DEFAULT_THEME: ThemeId = 'graphite';
const EVENT = 'riffforge-theme';

function isThemeId(v: unknown): v is ThemeId {
  return THEMES.some((t) => t.id === v);
}

export function getTheme(): ThemeId {
  const attr = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null;
  if (isThemeId(attr)) return attr;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (isThemeId(saved)) return saved;
  } catch {
    // storage unavailable
  }
  return DEFAULT_THEME;
}

/** Switches the theme everywhere (CSS tokens, the score colours, the Android / browser bar colour) and saves it. */
export function setTheme(id: ThemeId): void {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  document.documentElement.setAttribute('data-theme', theme.id);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.canvas);
  try {
    localStorage.setItem(THEME_KEY, theme.id);
  } catch {
    // storage unavailable: the theme still applies for this session
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void): () => void {
  // Another window (or tab) changed the theme: follow it.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_KEY || !isThemeId(e.newValue)) return;
    document.documentElement.setAttribute('data-theme', e.newValue);
    cb();
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
}

/** The active theme; re-renders when it changes. */
export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, getTheme, () => DEFAULT_THEME);
}

/** Reads a CSS custom property of the active theme (e.g. the score colours). */
export function themeVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
