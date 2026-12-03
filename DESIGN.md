# RiffForge Studio — design rules

These rules are enforced, not aspirational: `src/index.css` locks the Tailwind theme, `src/components/ui.tsx` owns
every control's styling through closed variant unions, and `scripts/design-lint.mjs` (run by CI inside
`scripts/ci-ui-test.mjs`) fails the build when banned styling appears anywhere in `src/`.

## 1. Visual thesis

RiffForge Studio is a **dense, matte, hardware-inspired songwriting workstation** modelled on Guitar Pro 8, Cubase,
FabFilter and Ableton Live. It is a fast notebook for sketching riffs, grooves and song blueprints before tracking in
a DAW. It is **never** a card-heavy SaaS dashboard.

Every screen should read like a piece of studio equipment: housings, segment bars, recessed readouts, channel strips.

## 2. Surfaces and depth

| Layer | Token | Use |
|---|---|---|
| Canvas | `ink-950` | App background, lanes, grid cells |
| Panel | `ink-900` | Bars, headers, toolbars, panels, dialogs |
| Raised control | `ink-850` (+ `hi`) | Buttons, segment housings, key caps, cards |
| Recessed well | `well` utility (`#08090b` + inner shadow) | Inputs, the LCD, fader slots, previews |

- Separate surfaces with **1px hairlines**: `border-line` (white 8 %), `border-line-strong` (14 %), `border-line-soft` (5 %).
- Raised controls get the **1px top highlight**: the `hi` utility.
- Wells are always *darker* than the panel they sit in; that is what makes them read as recessed.
- Floating panels (dialogs, popovers, toasts) may use `shadow-float` and nothing else. No soft drop shadows, no blur.

## 3. Accent budget

- `brand` (#ff8a1f amber) is **only** for active selections, toggles that are on, the edit cursor and the playhead's
  selection markers. Aim for **2–3 amber focal points per screen**. Primary buttons (Create, Add) are the exception.
- `go` (green) means playing / solo. `danger` (red) is destructive or record. `warn` is for notices.
- Track colours are user data and the only other colours in the UI (colour bars, regions, faders, knob arcs).
- Never introduce indigo, purple, violet, terracotta or any default Tailwind palette colour. They do not exist in the
  locked theme.

## 4. Shape

- Corners are machined: `rounded-xs` (2px), `rounded-sm` (3px), `rounded-md` (4px), `rounded-lg` (6px, max).
- `rounded-full` only for knobs, LEDs and status dots of 12px or less.
- No pills. Chips, presets and toggles are rectangular keys, ideally inside a `ToolGroup` or `Segmented` housing.

## 5. Typography and copy

- Inter (bundled) for UI at weight **500–600**, 11–13px. Headings are 13–15px semibold, not 700 bold.
- Section names, captions and tags use the `micro` utility (10px, 600, upper case, tracked).
- **JetBrains Mono with tabular numbers (`digits` utility) for every musical readout:** BAR.BEAT, BPM, time
  signatures, frets, ticks, velocities, dB, bar numbers.
- Copy is terse and operational: `Drop A`, `Auto-advance`, `Pinch harm`, `Bars 3–6`. No marketing filler, no
  exclamation marks, no emoji.
- Never: Space Grotesk, serif display faces, `font-extrabold` / `font-black`.

## 6. Layout

- Cardless: toolbars, tuning pickers and forms are **not** wrapped in stacked cards or floating pills. Group related
  controls in a `ToolGroup` / `Segmented` housing separated by 1px dividers.
- Dense: 32px controls on desktop toolbars, 40–44px on touch.
- Panels with a header bar (`hi`, `micro` title) instead of free-floating cards.

## 7. Touch and interaction

- Respect `useIsMobile()`. Touch targets are **at least 40px**; CI measures the phone keypad.
- Editors act on *tap* for touch and on *press* for the mouse; mark controls that must not start a drag with
  `data-no-drag`.
- Never hide essential controls behind hover (`hover:opacity-0`, `hover:hidden` are banned). Touch has no hover.
- Dialogs, popovers and menus become bottom sheets on phones automatically (use `Dialog`, `Popover`, `MenuButton`).

## 8. Components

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

## 9. What CI rejects (scripts/design-lint.mjs)

`rounded-xl` and larger, `rounded-full` on anything bigger than 12px, `shadow-sm` … `shadow-2xl`, any default
Tailwind palette colour (`bg-indigo-500`, `text-gray-400`, …), one-off hex colours in classes (`bg-[#123456]`),
gradients, blur, `font-extrabold` / `font-black`, display fonts, `hover:opacity-0` / `hover:hidden`, and emoji.
The built CSS is also checked for default palette variables and soft radius / shadow utilities.

New UI panels must be added to `scripts/screens-tour.mjs` for **both** a desktop and a phone viewport, so every
screen is reviewed from the CI screenshots.
