# Working on RiffForge Studio

RiffForge Studio is an offline-first guitar tab, drum sequencer and song-blueprint app (React 18, strict TypeScript,
Vite, Tailwind v4, alphaTab 1.9, Web Audio, Tauri v2 for Windows and Android). It is a fast, Guitar Pro-style
songwriting notebook for metal musicians that exports clean `.gp` and `.mid` files for a DAW. It does not aim for
release-ready audio.

## Read first

- **DESIGN.md** — the visual rules. They are enforced by CI; follow them for every UI change.
- **README.md** — features, commands and layout.

## Non-negotiables

1. **UI comes from `src/components/ui.tsx`.** Every dialog, sheet, popover, menu, toolbar group, button, toggle and
   input reuses those primitives. Do not hand-roll styled controls. Missing a variant? Add it to the primitive's
   closed union in `ui.tsx`.
2. **Only locked tokens, in three themes.** The Tailwind theme in `src/index.css` has no default palette, no radius
   above 6px and no shadow scale. Use `ink-*`, `well`, `line*`, `mist-*`, `zinc-50/100/200`, `brand-*`, `on-brand`,
   `go-*`, `danger-*`, `on-danger`, `warn-*` and the `hi`, `well`, `micro`, `digits` utilities. Never add one-off hex
   colours to classes. Every token has a value in each theme (`graphite` default, `paper`, `steel`, set by
   `data-theme` on `<html>`, see `src/theme.ts`), so check new UI in all three; a new token needs a value in all
   three blocks. Track, kit and pedal colours come from the matte `TRACK_COLORS` palette: no neon (> 65 %
   saturation) and no pure black, which design-lint rejects.
3. **Immutability and undo.** Every song edit is a pure function in `src/utils/songOps.ts` or
   `src/utils/tabEditing.ts`, committed through `history.commit(updater, coalesceKey)`. Never mutate `song`.
4. **Touch.** Respect `useIsMobile()`. Touch targets are at least 40px. Editors act on tap for touch and press for
   the mouse. Mark non-draggable controls with `data-no-drag`.
5. **Strict TypeScript.** `npm run build` runs `tsc -b && vite build` with `noUnusedLocals`, `noUnusedParameters` and
   `noImplicitReturns`. Zero unused variables.
6. **Tests stay green and grow.** Preserve every `data-testid` used by `scripts/ci-ui-test.mjs` and
   `scripts/screens-tour.mjs` (`track-<name>`, `track-name-<name>`, `bar-copy`, `template-<id>`, `export-gp`,
   `open-file`, `mixer`, `play`, `tempo-button`, …). Add unit checks to `scripts/ci-songops-test.ts` for new song
   operations, UI assertions to `scripts/ci-ui-test.mjs` for new controls, Guitar Pro round-trip checks to
   `scripts/ci-gp-test.ts` for new notation, and desktop **and** phone screenshots to `scripts/screens-tour.mjs` for
   new panels.

## Checks

```bash
npm run build                      # strict type-check + bundle
node scripts/design-lint.mjs       # design guardrails (also run by ci-ui-test.mjs)
npx tsx scripts/ci-songops-test.ts # song operation unit tests
node scripts/ci-ui-test.mjs        # end-to-end UI test of dist/ (desktop + phone)
```

CI (`.github/workflows/build.yml`) runs all of these on every push, then builds the Windows and Android packages and
publishes screenshots of every screen to the `ci-screens` branch (one folder per branch).

## Conventions

- Strings: index 1 is the **highest** string; `tuning[]` is ordered high to low. alphaTab and Guitar Pro number
  strings the other way round; convert only in `guitarPro.ts` and `alphaTexGenerator.ts`.
- Time: 480 PPQ everywhere (alphaTab uses 960). Tab beats store a `duration`, not ticks; drum hits store `tickOffset`.
- Work on the `build-check` branch; `main` gets a release build.
