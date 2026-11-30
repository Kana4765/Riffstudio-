# Recorded drum kits

`scripts/fetch-drum-kits.mjs` downloads three General MIDI percussion sets here. It runs automatically on
`npm install`, `npm run dev` and `npm run build`, and you can also run it yourself with `npm run fetch-drums`.
Vite bundles each file with `?raw` as its own lazily loaded chunk, so desktop and Android builds play the
recorded kits with no network access.

| File                           | Set        | Used by                                   |
| ------------------------------ | ---------- | ----------------------------------------- |
| `fluidr3-percussion-mp3.js`    | FluidR3_GM | Rock and Jazz kits; fallback for the rest |
| `musyngkite-percussion-mp3.js` | MusyngKite | Metal kit                                 |
| `fatboy-percussion-mp3.js`     | FatBoy     | Pop kit                                   |

The Electro kit is a drum machine synthesised live and needs no samples.

The files are in the MIDI.js soundfont format: `MIDI.Soundfont.percussion = { "C2": "data:audio/mp3;base64,…", … }`,
pre-rendered by gleitz/midi-js-soundfonts (percussion added in paulrosen/midi-js-soundfonts). Only GM notes
35–59 are kept.

If a set can't be downloaded the script writes an empty placeholder: kits that use it then play FluidR3 with their
own voicing, and if FluidR3 is missing too, RiffForge uses its procedural drum synth. You can also drop any
MIDI.js-format `percussion-mp3.js` file in here under one of these names yourself.
