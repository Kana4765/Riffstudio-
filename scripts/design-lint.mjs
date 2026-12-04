/**
 * Design guardrails (see DESIGN.md): fails when source code reintroduces generic "SaaS template" styling.
 *
 *   node scripts/design-lint.mjs          # standalone
 *   import { lintDesign } from './design-lint.mjs'   # used by scripts/ci-ui-test.mjs
 *
 * The locked @theme in src/index.css already makes most of these classes generate no CSS; this check makes the
 * mistake visible in review instead of silently rendering square or unstyled.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PALETTES = 'slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const COLOR_UTIL = 'bg|text|border|border-[trblxy]|ring|ring-offset|fill|stroke|outline|divide|from|via|to|accent|caret|decoration|placeholder|shadow';

/** [rule, regex, why]. Every regex is tested line by line against src/**\/*.{ts,tsx,css}. */
const RULES = [
  ['soft-radius', /\brounded(?:-[trblse]{1,2})?-(?:xl|2xl|3xl|4xl)\b/, 'corners are 2–6px: use rounded-sm / rounded-md'],
  ['soft-shadow', /\b(?:shadow|drop-shadow)-(?:xs|sm|md|lg|xl|2xl)\b/, 'no soft shadows: hairlines, `hi`, `well`, or shadow-float for floating panels'],
  ['default-palette', new RegExp(`\\b(?:${COLOR_UTIL})-(?:${PALETTES})-\\d{2,3}\\b`), 'use the locked tokens (ink, mist, zinc-50/100/200, brand, go, danger, warn)'],
  ['arbitrary-color', new RegExp(`\\b(?:${COLOR_UTIL})-\\[#[0-9a-fA-F]{3,8}\\]`), 'no one-off hex colours in classes: add a token to @theme'],
  ['gradient', /\bbg-(?:gradient|linear|radial|conic)-|\b(?:linear|radial|conic)-gradient\(/, 'flat surfaces only'],
  ['blur', /(?<![.\w-])(?:backdrop-)?blur(?:-[a-z0-9[\]]+)?(?![\w(-])/, 'no blur effects'],
  ['heavy-weight', /\bfont-(?:extrabold|black)\b/, 'labels are 500–600; bold only for tiny key caps'],
  ['display-font', /Space Grotesk|Playfair|Georgia|\bfont-serif\b/, 'Inter for UI, JetBrains Mono for readouts'],
  ['hover-hide', /\bhover:(?:opacity-0|hidden|invisible)\b/, 'never hide controls on hover (touch has no hover)'],
  ['emoji', /[\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}\u{2600}-\u{2668}\u{2670}-\u{26FF}]/u, 'icons come from lucide-react, not emoji'],
];

/** Pure black / white surfaces: `bg-black` without an opacity (only dim backdrops use black), and #000 anywhere. */
const PURE_BLACK = /\bbg-black(?![\w/-])|#000(?:000)?\b/i;

/** `rounded-full` is only for knobs, LEDs and tiny status dots: the same line must size the element ≤ 12px. */
const ROUND_OK = /\b(?:h|w|size)-(?:0\.5|1|1\.5|2|2\.5|3)\b/;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(tsx?|css)$/.test(name)) out.push(p);
  }
  return out;
}

export function lintDesign(root = ROOT) {
  const problems = [];
  for (const file of files(join(root, 'src'))) {
    const rel = relative(root, file);
    const lines = readFileSync(file, 'utf8').split('\n');
    let legacy = false;
    lines.forEach((line, i) => {
      // Comments may name banned classes (e.g. this kind of documentation in index.css).
      const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
      if (/^\s*\*/.test(line)) return;
      for (const [rule, re, why] of RULES) {
        if (re.test(code)) problems.push(`${rel}:${i + 1} [${rule}] ${why}\n    ${line.trim().slice(0, 140)}`);
      }
      if (/\bbg-black\/\S+/.test(code) && !/\binset-0\b/.test(code)) {
        problems.push(`${rel}:${i + 1} [black-readout] bg-black/NN is only for full-screen backdrops (inset-0); readouts use the \`well\` utility\n    ${line.trim().slice(0, 140)}`);
      }
      if (PURE_BLACK.test(code)) problems.push(`${rel}:${i + 1} [pure-black] no pure black surfaces: use ink-950 / well (bg-black/NN is only for backdrops)\n    ${line.trim().slice(0, 140)}`);
      if (/design-lint: legacy-colors-begin/.test(line)) legacy = true;
      if (/design-lint: legacy-colors-end/.test(line)) legacy = false;
      if (!legacy && !file.endsWith('.css')) {
        for (const [hex] of code.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
          const why = colorProblem(hex);
          if (why) problems.push(`${rel}:${i + 1} [neon-color] ${hex} ${why}: use the matte palette (TRACK_COLORS) or a token\n    ${line.trim().slice(0, 140)}`);
        }
      }
      if (/\brounded-full\b/.test(code) && !ROUND_OK.test(code)) {
        problems.push(`${rel}:${i + 1} [round-pill] rounded-full is for dots ≤ 12px only, not pills or buttons\n    ${line.trim().slice(0, 140)}`);
      }
    });
  }
  problems.push(...lintThemes(root));
  return problems;
}

// ------------------------------------------------------------------------------------------------ colour themes

/** Every theme in src/index.css must define these and pass these checks (see DESIGN.md "Themes"). */
export const THEMES = ['graphite', 'paper', 'steel'];
/** Max HSL saturation of accents, track colours and colour literals: keeps neon out. */
const MAX_SATURATION = 0.65;
/** Accent tokens held to MAX_SATURATION. */
const ACCENTS = /^(brand-\d+|go-\d+|danger-(400|500)|warn-\d+|led-on)$/;
/** Surfaces that may never be pure black or white. */
const SURFACES = /^(ink-\d+|well)$/;
/** [foreground, background, minimum WCAG contrast]. */
const CONTRAST = [
  ['zinc-100', 'ink-950', 7],
  ['zinc-100', 'ink-900', 7],
  ['zinc-100', 'well', 7],
  ['mist-400', 'ink-950', 4.5],
  ['mist-400', 'ink-900', 4],
  ['on-brand', 'brand-500', 4.5],
  ['on-danger', 'danger-500', 4.5],
];

function rgbOf(value) {
  const m = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function saturation([r, g, b]) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
}
function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Why a colour literal is off-palette (neon, pure black, pure white), or null. */
export function colorProblem(hex) {
  const rgb = rgbOf(hex);
  if (!rgb) return null;
  if (rgb.every((v) => v === 0)) return 'is pure black';
  if (rgb.every((v) => v === 255)) return 'is pure white';
  const s = saturation(rgb);
  if (s > MAX_SATURATION) return `is too saturated (${Math.round(s * 100)}% > ${MAX_SATURATION * 100}%)`;
  return null;
}

function tokens(block) {
  const out = {};
  for (const [, name, value] of block.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}

/** Parses the three themes out of src/index.css and checks completeness, surfaces, accents and contrast. */
export function readThemes(root = ROOT) {
  const css = readFileSync(join(root, 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const base = /@theme\s*\{([\s\S]*?)\n\}/.exec(css);
  const themes = { graphite: tokens(base ? base[1] : '') };
  for (const id of THEMES.slice(1)) {
    const m = new RegExp(`:root\\[data-theme='${id}'\\]\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css);
    themes[id] = m ? tokens(m[1]) : {};
  }
  return themes;
}

export function lintThemes(root = ROOT) {
  const problems = [];
  const themes = readThemes(root);
  const required = Object.keys(themes.graphite);
  if (required.length < 30) problems.push(`src/index.css [themes] the @theme block defines only ${required.length} colour tokens`);
  for (const id of THEMES) {
    const t = themes[id];
    const at = `src/index.css [theme ${id}]`;
    for (const name of required) if (!(name in t)) problems.push(`${at} missing --color-${name}`);
    for (const [name, value] of Object.entries(t)) {
      const rgb = rgbOf(value);
      if (SURFACES.test(name)) {
        if (!rgb) problems.push(`${at} --color-${name} must be an opaque #rrggbb surface`);
        else if (luminance(rgb) < 0.005) problems.push(`${at} --color-${name} ${value} is (near) pure black`);
        else if (luminance(rgb) > 0.97) problems.push(`${at} --color-${name} ${value} is (near) pure white glare`);
      }
      if (ACCENTS.test(name) && rgb && saturation(rgb) > MAX_SATURATION) {
        problems.push(`${at} --color-${name} ${value} is neon (saturation ${Math.round(saturation(rgb) * 100)}% > ${MAX_SATURATION * 100}%)`);
      }
    }
    for (const [fg, bg, min] of CONTRAST) {
      const a = rgbOf(t[fg] ?? '');
      const b = rgbOf(t[bg] ?? '');
      if (!a || !b) continue;
      const c = contrast(a, b);
      if (c < min) problems.push(`${at} ${fg} on ${bg} has contrast ${c.toFixed(2)}, needs ${min}`);
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = lintDesign();
  for (const p of problems) console.log(p);
  if (problems.length === 0) {
    const themes = readThemes();
    for (const id of THEMES) {
      const t = themes[id];
      const c = (f, b) => contrast(rgbOf(t[f]), rgbOf(t[b])).toFixed(1);
      console.log(`theme ${id.padEnd(8)} canvas ${t['ink-950']} accent ${t['brand-500']} · text ${c('zinc-100', 'ink-950')}:1, secondary ${c('mist-400', 'ink-950')}:1, on-accent ${c('on-brand', 'brand-500')}:1`);
    }
  }
  console.log(problems.length === 0 ? 'DESIGN GUARDRAILS OK' : `${problems.length} DESIGN GUARDRAIL VIOLATION(S)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
