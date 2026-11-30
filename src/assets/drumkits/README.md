# Drum kits

| File                                | Kit     | Source                                                     |
| ----------------------------------- | ------- | ---------------------------------------------------------- |
| `fluidr3-percussion-mp3.js`         | Rock    | FluidR3_GM standard kit, downloaded on `npm install`        |
| `generaluser/metal-mp3.js`          | Metal   | GeneralUser GS Power kit (committed)                       |
| `generaluser/jazz-mp3.js`           | Jazz    | GeneralUser GS Jazz kit (committed)                        |
| `generaluser/pop-mp3.js`            | Pop     | GeneralUser GS Standard kit (committed)                    |
| `generaluser/electro-mp3.js`        | Electro | GeneralUser GS 808/909 kit: 808 kick, 909 snare (committed) |

All files are in the MIDI.js soundfont format: `MIDI.Soundfont.percussion = { "C2": "data:audio/mp3;base64,…", … }`.
Vite bundles each with `?raw` as its own lazily loaded chunk, so desktop and Android builds play the kits with no
network access, and only the kits a song uses are decoded.

**FluidR3** is fetched by `scripts/fetch-drum-kits.mjs`, which runs on `npm install`, `npm run dev` and
`npm run build` (or `npm run fetch-drums`). It comes from the FluidR3_GM General MIDI percussion set (Frank Wen;
pre-rendered by gleitz/midi-js-soundfonts, with the percussion channel added in paulrosen/midi-js-soundfonts). Only
GM notes 35–59 are kept. If the download fails the script writes an empty placeholder: the Rock kit then plays the
procedural drum synth, and the other kits are unaffected.

**GeneralUser GS** kits were rendered from GeneralUser GS v1.471 by S. Christian Collins with
`scripts/render-generaluser-kits.py` (FluidSynth, no effects, velocity 112, mono 96 kbps MP3). Its license, which
allows use and repackaging in software projects, is in `generaluser/LICENSE-GeneralUser-GS.txt`.
