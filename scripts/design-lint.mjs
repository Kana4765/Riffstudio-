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
    lines.forEach((line, i) => {
      // Comments may name banned classes (e.g. this kind of documentation in index.css).
      const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
      if (/^\s*\*/.test(line)) return;
      for (const [rule, re, why] of RULES) {
        if (re.test(code)) problems.push(`${rel}:${i + 1} [${rule}] ${why}\n    ${line.trim().slice(0, 140)}`);
      }
      if (/\brounded-full\b/.test(code) && !ROUND_OK.test(code)) {
        problems.push(`${rel}:${i + 1} [round-pill] rounded-full is for dots ≤ 12px only, not pills or buttons\n    ${line.trim().slice(0, 140)}`);
      }
    });
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = lintDesign();
  for (const p of problems) console.log(p);
  console.log(problems.length === 0 ? 'DESIGN GUARDRAILS OK' : `${problems.length} DESIGN GUARDRAIL VIOLATION(S)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
