# RiffForge Studio — design rules

These rules are enforced, not aspirational: `src/index.css` locks the Tailwind theme, `src/components/ui.tsx` owns
every control's styling through closed variant unions, and `scripts/design-lint.mjs` (run by CI inside
`scripts/ci-ui-test.mjs`) fails the build when banned styling appears anywhere in `src/`.

## 1. Visual thesis

RiffForge Studio is a **dense, matte, hardware-inspired songwriting workstation** modelled on Guitar Pro 8, Cubase,
FabFilter and Ableton Live. It is a fast notebook for sketching riffs, grooves and song blueprints before tracking in
a DAW. It is **never** a card-heavy SaaS dashboard.

Every screen should read like a piece of studio equipment: housings, segment bars, recessed readouts, channel strips.
Colour is calibrated, not glowing: no pitch black, no neon, no rainbow.

## 2. Themes

Three themes share one token set. The Graphite values live in `@theme` in `src/index.css`; Paper and Steel override
every colour token under `html[data-theme='paper' | 'steel']`. The choice is saved in `localStorage`
(`riffforge_theme`, default `graphite`), applied before the first paint by `public/theme-boot.js`, and switched with
`ThemeSwitcher` (a `Segmented`: Home header, Studio **Settings** menu on desktop, **More** menu on phones).

| Token | Graphite (default) | Paper | Steel |
|---|---|---|---|
| Canvas `ink-950` | `#1b1c1f` | `#f2efe9` | `#212224` |
| Panels `ink-900` | `#232529` | `#e7e3db` | `#2a2b2e` |
| Raised controls `ink-850` | `#2d3036` | `#dfd9ce` | `#333539` |
| Recessed wells `well` | `#141517` | `#faf8f5` | `#17181a` |
| Hairline `line` | white 9 % | `#cfc9bd` | white 9 % |
| Primary text `zinc-100` | `#dcdfe4` | `#1b1c20` | `#e2e3e5` |
| Secondary text `mist-400` | `#8c919b` | `#5c606a` | `#8e9094` |
| Accent `brand-500` | crimson-rust `#b8442f` | deep crimson `#b5382a` | tarnished brass `#b69354` |
| Text on accent `on-brand` | `#f5f6f8` | `#faf8f5` | `#17181a` |

- Components name **tokens only**, never theme values, so every screen works in all three. Token names describe a
  role, not a colour: `zinc-*` is "ink" (light on dark themes, charcoal on Paper), `white` is the contrast overlay
  for hover washes (`bg-white/[0.06]` darkens on Paper), `black` is only for dim backdrops (`bg-black/60`).
- Fills in `brand` carry `text-on-brand`; fills in `danger` carry `text-on-danger`.
- The score (alphaTab) follows the theme through `--score-*` properties that `TabViewer` reads and re-applies when the
  theme changes; on Paper it is charcoal ink on the `#faf8f5` well.
- A new theme must define every `--color-*` token and pass the lint checks in section 10.

## 3. Surfaces and depth

| Layer | Token | Use |
|---|---|---|
| Canvas | `ink-950` | App background, lanes, grid cells |
| Panel | `ink-900` | Bars, headers, toolbars, panels, dialogs |
| Raised control | `ink-850` (+ `hi`) | Buttons, segment housings, key caps, cards |
| Recessed well | `well` utility (`well` + inner shadow) | Inputs, the LCD, fader slots, the score, previews |

- Separate surfaces with **1px hairlines**: `border-line`, `border-line-strong`, `border-line-soft`.
- Raised controls get the **1px top highlight**: the `hi` utility (its strength is per theme).
- Wells always stand apart from the panel they sit in: darker on Graphite and Steel, the bright score sheet on Paper.
- Floating panels (dialogs, popovers, toasts) may use `shadow-float` and nothing else. No soft drop shadows, no blur.

## 4. Accent budget

- `brand` (the theme's single hardware accent) is **only** for active selections, toggles that are on, the edit cursor
  and the playhead's selection markers. Aim for **2–3 accent focal points per screen**. Primary buttons (Create,
  Add) are the exception.
- `go` (muted green) means playing / solo. `danger` (red) is destructive or record. `warn` (ochre) is for notices.
- Track colours are user data and the only other colours in the UI (colour bars, regions, faders, knob arcs). They
  come from the **matte console palette** `TRACK_COLORS` in `src/constants/presets.ts` (rust, ochre, slate blue,
  sage, plum, bronze, teal, dusty rose, olive, slate), readable on dark slate and on paper. Projects saved with the
  old saturated colours open with their matte equivalents.
- Never introduce indigo, purple, violet, terracotta or any default Tailwind palette colour. They do not exist in the
  locked theme.

## 5. Shape

- Corners are machined: `rounded-xs` (2px), `rounded-sm` (3px), `rounded-md` (4px), `rounded-lg` (6px, max).
- `rounded-full` only for knobs, LEDs and status dots of 12px or less.
- No pills. Chips, presets and toggles are rectangular keys, ideally inside a `ToolGroup` or `Segmented` housing.

## 6. Typography and copy

- Inter (bundled) for UI at weight **500–600**, 11–13px. Headings are 13–15px semibold, not 700 bold.
- Section names, captions and tags use the `micro` utility (10px, 600, upper case, tracked).
- **JetBrains Mono with tabular numbers (`digits` utility) for every musical readout:** BAR.BEAT, BPM, time
  signatures, frets, ticks, velocities, dB, bar numbers.
- Copy is terse and operational: `Drop A`, `Auto-advance`, `Pinch harm`, `Bars 3–6`. No marketing filler, no
  exclamation marks, no emoji.
- Never: Space Grotesk, serif display faces, `font-extrabold` / `font-black`.

## 7. Layout

- Cardless: toolbars, tuning pickers and forms are **not** wrapped in stacked cards or floating pills. Group related
  controls in a `ToolGroup` / `Segmented` housing separated by 1px dividers.
- Dense: 32px controls on desktop toolbars, 40–44px on touch.
- Panels with a header bar (`hi`, `micro` title) instead of free-floating cards.

## 8. Touch and interaction

- Respect `useIsMobile()`. Touch targets are **at least 40px**; CI measures the phone keypad.
- Editors act on *tap* for touch and on *press* for the mouse; mark controls that must not start a drag with
  `data-no-drag`.
- Never hide essential controls behind hover (`hover:opacity-0`, `hover:hidden` are banned). Touch has no hover.
- Dialogs, popovers and menus become bottom sheets on phones automatically (use `Dialog`, `Popover`, `MenuButton`).

## 9. Components

Build every new screen from `src/components/ui.tsx`:

| Need | Use |
|---|---|
| Action | `Button` (`primary` / `secondary` / `ghost` / `danger` / `go`), `IconButton` |
| Mutually exclusive choice | `Segmented` |
| Group of toggles / actions | `ToolGroup` + `ToolButton` |
| Single toggle outside a group | `Chip` |
| Modal | `Dialog` (sheet on phones) |
| Anchored panel | `Popover` (sheet on phones) |
| Menu | `MenuButton` / `MenuList` |
| Continuous value | `Knob`, `Fader`, native range input (styled globally) |
| Text input / select | `inputClass`, `selectClass` |
| Caption | `FieldLabel`, the `micro` utility |

A primitive's `className` prop is for layout only (margin, width, flex/grid placement), never for colour, radius or
shadow. If a primitive is missing a variant, add it to `ui.tsx` as a new member of its closed union.

## 10. What CI rejects (scripts/design-lint.mjs)

`rounded-xl` and larger, `rounded-full` on anything bigger than 12px, `shadow-sm` … `shadow-2xl`, any default
Tailwind palette colour (`bg-indigo-500`, `text-gray-400`, …), one-off hex colours in classes (`bg-[#123456]`),
gradients, blur, `font-extrabold` / `font-black`, display fonts, `hover:opacity-0` / `hover:hidden`, and emoji.

Colour regressions are blocked too:

- **pure black**: `bg-black` without an opacity, `bg-black/NN` anywhere but a full-screen backdrop (`inset-0`; readouts use `well`), and `#000` / `#000000` anywhere in `src/`;
- **neon**: any `#rrggbb` literal in `.ts` / `.tsx` (track, kit and pedal colours, fallbacks) that is pure black,
  pure white or above **65 % HSL saturation**;
- **themes** (`src/index.css`): Graphite, Paper and Steel must each define every `--color-*` token; surfaces
  (`ink-*`, `well`) may not be near-black or near-white glare; accents (`brand-*`, `go-*`, `danger-400/500`, `warn-*`,
  `led-on`) stay at or under 65 % saturation; and contrast holds: primary text on canvas, panels and wells ≥ 7:1,
  secondary text ≥ 4.5:1 on the canvas (4:1 on panels), text on the accent and on danger ≥ 4.5:1.

The built CSS is also checked for default palette variables, soft radius / shadow utilities, the Paper and Steel
theme blocks, and leftovers of the old neon-on-black palette. `node scripts/design-lint.mjs` prints each theme's
contrast ratios.

New UI panels must be added to `scripts/screens-tour.mjs` for **both** a desktop and a phone viewport, so every
screen is reviewed from the CI screenshots.
