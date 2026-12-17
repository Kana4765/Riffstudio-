# RiffForge Studio

Multi-track Guitar Pro-style tablature, overdrive/distortion and MIDI drum songwriting workstation for **Windows** (Tauri v2 `.exe`/`.msi`) and **Android** (Tauri v2 `.apk`), also runnable in any modern browser.

- **Notation:** alphaTab (tab + rhythm stems), compiled from the song model to alphaTex. alphaTab's own player is disabled; it only renders and reports clicks.
- **Audio:** a native Web Audio engine using a 480-PPQ master clock. The scheduler wakes every 25 ms and schedules 100 ms ahead. Strings use Karplus-Strong synthesis, keys use a detuned saw + triangle, drums are procedural, and each pitched track has its own Overdrive → Distortion chain. Everything feeds a master limiter.
- **Layout (DAW-style, after GarageBand / Cubase / BandLab):** a control bar with transport (go to start, play, stop, loop, metronome) and a position · tempo · time-signature display; a **Tracks** view (track headers with mute/solo and a menu, a bar ruler and colour regions previewing each bar, a playhead); and an editor area with **Editor** (tab or drum grid), **Sound** (pedalboard, or kit picker for drums) and **Mixer** (channel strips with pan knob and fader) tabs. On desktop the editor sits below the tracks (drag the divider, or hide the tracks for a bigger editor). On phones the four views are bottom tabs, with the transport above them; in landscape the transport moves into the top bar.
- **Fast tab entry:** type frets (two digits within 600 ms for 10–24), `P` stamps a power chord (root + fifth) and `O` adds the octave, using the track's tuning (drop tunings give the one-finger shape), and `/` repeats the previous beat. With **Auto** on (toolbar, or the ⏩ button on phones) the cursor moves to the next beat after each fret or chord; a 1 or 2 waits out the two-digit window first.
- **Techniques:** palm mute (M), dead note (X), hammer-on / pull-off (H), slide (S), tapping (Shift+T), tremolo picking (Q, sixteenths), bend (B; press again for ½, Full, 1½, Pre-bend), vibrato (V), natural harmonic (N), pinch harmonic (Shift+N), let ring (Shift+L) and tie (L). All of them render in the tab, play back, export to Guitar Pro and MIDI (bends as pitch bend over a ±3-semitone range, vibrato as modulation) and import from Guitar Pro. Projects saved before bend sizes load their bends as Full.
- **Tunings:** 6-string Standard E and Drop D/C/B/A/G#/F#, 7-string Standard B and Drop A/G#/F#, 8-string Standard F#, Drop E and Drop D#, 4-string bass Standard and Drop D, 5-string bass Standard, Drop A and Drop G, plus **Custom…** in the tuning picker: a per-string ± semitone editor. Frets are kept when the tuning changes.
- **Bars:** drag along the bar numbers (or Shift+click) to select several bars. The **Bar** menu copies them (all tracks, or only the selected track), pastes over the selection or inserts the copied bars before it, duplicates, clears the selected track, deletes, sets the time signature and loops the selection. The clipboard is kept on the device, so bars can be pasted into another project. Pasting a whole-song copy brings its time signatures; notes on strings the target track doesn't have are dropped.
- **Sections and notes:** **Section marker & note…** in the Bar menu puts a marker (Intro, Verse, Pre-Chorus, Chorus, Bridge, Breakdown, Solo, Outro or any short name) on a bar and adds a short performance note. A section runs to the next marker. Markers show above the bar numbers: click one to select the whole section; the **Sections** menu (flag button) jumps to any section and duplicates the current one. Markers and notes are kept in Guitar Pro files (section letter + name, and beat text), shown in the tab, and written to MIDI as markers and text events.
- **Transpose and harmonize:** **Transpose…** (Bar menu) moves the selected bars of the track, or of every guitar/bass track, by up to ±24 semitones; notes that run off the fretboard move to the nearest string that can play them, and any that can't be played are counted in the message. **Harmonize…** writes a diatonic 3rd or 5th above or below in a chosen key and scale (natural or harmonic minor, Phrygian, Phrygian dominant, Dorian, major) into another track, a new harmony track, or the same track as double-stops, keeping the rhythm and techniques and staying near the original hand position.
- **Files:** Save/Load `.json`, open Guitar Pro / MusicXML / MIDI, export `.gp` and Format-1 `.mid` (Export menu on desktop, ⋯ menu on phones). Inside Tauri these use native dialogs; in a browser they use file input and download.
- **Home page:** create an empty project (title, BPM, time signature) or start from one of four templates: Full Rock/Metal Band, Riff Sketchpad, Dual Guitar Harmony and Drum Groove Builder. You can also open a file or pick a recent project (with a thumbnail of its arrangement). The open project auto-saves to `localStorage` (`riffforge_recent_projects`) 0.8 s after each edit, and also when the app is hidden or closed.
- **Click to seek:** click or tap a bar number (or a bar in the Tracks lanes, the tab or the drum grid) to jump there. While playing, the playhead jumps to that bar at once: notes already scheduled are flushed (none get stuck) and playback continues from the bar's first beat. While stopped, the bar becomes where Play starts. Dragging along the bar numbers selects bars without jumping until you let go; then the playhead goes to the first selected bar. **Stop** works like a DAW: the first press stops and goes back to where you started; pressing it again goes back to bar 1 (as does **Go to start**, `Home`).
- **Key Finder:** **Find the key of this bar…** in the Bar menu (or the search button in the keyboard) shows the key of the selected bars: the best three keys with relative confidence, the scale notes spelled for the key (`D E F G A Bb C`), the relative major/minor and any chromatic passing notes. It reads every unmuted guitar, bass and synth track, or just the selected track. Notes count by their length, with a little extra weight on beat 1, on the lowest note of each beat and on bass tracks; the histogram is matched (Pearson correlation) against Krumhansl–Schmuckler major and minor profiles and profiles for harmonic minor, Dorian, Phrygian and Mixolydian. With fewer than three different notes (a lone power chord) it says *Too few notes to be certain — select more bars* and lists keys that contain them. **Use in Synth Keyboard** sends the key to the keyboard.
- **Synth Keyboard:** the **Keyboard** button (`Shift+K`; the piano button on phones) docks a playable keyboard under the editor, sliding up above the tabs on phones, so you can try vocal lines over the song or a looped section; while it's open it takes the note keypad's place. Pick a root and scale (major, minor, harmonic minor, Dorian, Phrygian, Mixolydian, major or minor pentatonic) or **Detect from selection**: the root is filled with the accent colour, notes in the key are tinted and named, notes outside it are dimmed (still playable unless **Lock** is on). **Labels** names every key (C3, D3 …). Slide a finger or the mouse across the keys for a glissando; several fingers play chords. The octave buttons move the range between C2 and C8 (C3–C5 on phones, C3–C6 on wider screens). With the keyboard open, the Z–M row plays the low octave (black keys on S D G H J) and Q–I the next one (black keys on 2 3 5 6 7). Sounds: a warm vocal-guide synth, Grand Piano, Electric Piano, Choir or Warm Pad. **Rec** records what you play, snapped to eighths or sixteenths, into the selected synth track (or a new **Keys** track), starting playback if needed; one undo removes a take.
- **Instruments:** every guitar, bass and synth track can play **GM sampled** instruments (the default) or the **Classic synth** (Karplus-Strong strings, the tightest for palm-muted chugs), chosen in the Sound tab. The samples come from the FluidR3 General MIDI soundfont: Clean, Muted, Overdriven and Distortion Electric Guitar, Steel Acoustic Guitar, Finger and Picked Bass, Grand Piano, Electric Piano, Strings, Choir Aahs, Saw Lead and Warm Pad. They go through the track's overdrive and distortion pedals, palm-muted notes on the clean electric use the muted-guitar samples, and bends, slides and vibrato bend the sample. If an instrument isn't available the track plays with the classic synth. MIDI and Guitar Pro exports write each track's General MIDI program, so the `.mid` sounds right in Windows' GM synth too.
- **Tempo changes:** the tempo popover and **Set tempo from this bar…** in the Bar menu set a tempo that holds from the selected bar until the next change (shown as ♩ on the ruler; the display shows the tempo of the selected bar). With several bars selected, **Ramp** steps the tempo once per bar from a start to an end tempo (accelerando or ritardando) and holds the end tempo.
- **Tempo:** click the BPM in the display. 30–300 BPM; while you type nothing is applied, the value is checked and set on Enter or when you leave the field, and Esc puts the old tempo back. There are −5/−1/+1/+5 buttons, Tap Tempo averages your last 4 taps, and a practice-speed slider slows playback to 50 %.
- **Drums:** five built-in recorded kits, picked per drum track in the Kit tab: **Rock** (default; FluidR3 standard kit, low toms, driven bus, big room), **Metal** (GeneralUser GS Power kit; gated clicky kick, scooped mids, cracking snare, even "triggered" velocity, heavy compression), **Jazz** (GeneralUser GS Jazz kit; wide soft dynamics, ride forward, open room), **Pop** (GeneralUser GS Standard kit; tight and polished) and **Electro** (GeneralUser GS 808/909 kit: 808 boom kick, 909 snare, 808 hats, toms and cymbal). All of them are bundled, so desktop and Android builds play them with no network access, and each is loaded only when a song uses it. A closed hi-hat cuts a ringing open hat, and every kit goes through the track's drum bus (saturation, glue compressor, stereo room) with its own settings. If a kit's samples can't load, it plays FluidR3 with the same voicing (Electro uses a synthesised drum machine instead); if FluidR3 is missing too, the procedural drum synth plays. Older projects using the "Studio Acoustic" kit open with Pop. The grid has 11 rows, including a **Ride Bell** (GM 53). **Choke** mode chokes crash, ride and China hits (tap a hit; a white notch marks it): playback cuts the cymbal after a sixteenth, Guitar Pro gets its "(choke)" articulations, and MIDI uses EZdrummer / Superior Drummer's choke conventions (see below). **Grooves** stamps a Half-Time Breakdown, 16th Double-Kick, Thrash Skank (ride bell on the beat) or Blast Beat onto the selected bars, replacing what they had.
- **MIDI import:** open a `.mid` file like any other. Each quarter note is snapped to sixteenths, or to sixteenth triplets when its notes clearly sit on triplets; tempo and meter changes move to the nearest bar line; markers become sections. Channel 10 (or a track named like a drum kit) folds onto the kit. Pitched parts become tab in a tuning that reaches their lowest note, each chord placed from its lowest note up near the current hand position (so power chords come out as power-chord shapes). The message after opening lists what changed and what was lost (unplayable notes, percussion outside the kit, pitch bends).
- **EZdrummer cymbal chokes:** a choked crash is exported as note **54**, the Cymbal 1 mute hit in Toontrack's default map. Toontrack's default map has no mute note for the ride or China, so those are struck and then choked with **polyphonic aftertouch** (note pressure 127 a sixteenth later, then 0), which Toontrack plug-ins treat as grabbing the cymbal. Import turns notes 54 and 58 (Cymbal 1/2 mute), note pressure on a cymbal and channel pressure ("Choke All") back into choked hits. In a General MIDI player note 54 is a tambourine, so use a Toontrack-mapped instrument for exported drum MIDI with chokes.
- **Phones (< 768 px wide or < 500 px tall):** bottom tabs (Tracks, Editor, Sound/Kit, Mixer); tap a bar in the Tracks view to select it and tap it again to edit it. The note keypad (a 0–12 fret pad with a +12 key, cursor and entry keys, rhythm and technique keys all visible together, every key at least 40 px) can be hidden. Menus and editors open as bottom sheets, touch targets are about 44 px, the back button closes sheets before leaving the studio, and the score, tracks and drum grid follow the playhead.

## Design

The UI follows **DESIGN.md** (dense, matte, hardware-style; locked Tailwind theme; shared primitives in `src/components/ui.tsx`). `node scripts/design-lint.mjs` checks it, and CI runs it inside the UI test. See **CLAUDE.md** for the working agreement.

**Themes:** Studio **Graphite** (default; calibrated dark slate with a crimson-rust accent), Score **Paper** (warm off-white sheets, charcoal ink, deep crimson; the tab is drawn in dark ink on the paper well) and Industrial **Steel** (anodized metal with tarnished brass). Switch in the Home header, in **Settings** in the studio header on desktop, or in the **More** menu on phones; the choice is remembered on the device. Track colours use a matte console palette that reads on all three.

## Commands

```bash
# 1. Install dependencies. This also downloads the recorded drum kit (~0.8 MB) into src/assets/drumkits/.
npm install

# 2. Web dev mode (http://localhost:1420)
npm run dev

# 3. Desktop dev window (Tauri)
npm run tauri dev

# 4. Windows installer (.exe via NSIS + .msi via WiX) — run on Windows
npm run tauri build
#   -> src-tauri/target/release/bundle/nsis/*.exe and bundle/msi/*.msi

# 5. Android (.apk) — needs Android Studio, SDK, NDK, JAVA_HOME / ANDROID_HOME / NDK_HOME set
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm run android:init     # tauri android init + microphone permissions + Android icons
npm run android:dev      # run on a device/emulator
npm run android:build    # -> src-tauri/gen/android/app/build/outputs/apk/universal/release/
```

The release APK is unsigned. Sign it with `apksigner` (or set up signing in `src-tauri/gen/android`) before installing it outside of dev mode.

## Custom drum kits

Use **Manage Kits** in the drum-grid toolbar to make as many named kits as you like (for example "Tama", "Pearl" or "Mapex"). For each of the
11 pieces you can **upload** a file (WAV, MP3, OGG or FLAC) or **record** one hit from a microphone or audio interface, then **play**
it through the drum bus or **clear** it. Echo cancellation, noise suppression and auto-gain are switched off for recording.

- **Fallback:** any piece without a sample uses the kit's fallback (Rock or Acoustic), so a kit with only a custom snare and hats works straight away.
- **Pitch:** custom samples play at their recorded pitch. A built-in kit's retuning only applies to the built-in pieces a custom kit falls back to. Any of the five kits can be the fallback (Electro fills empty slots with drum-machine sounds).
- **Trimming:** silence before the hit (anything below −48 dBFS) is cut off automatically, keeping a 2 ms fade-in, so recordings land on the beat.
- **Storage:** kits are stored in IndexedDB (`riffforge_drum_kits` database). A song saves which kit its drum track uses, plus that kit's name and fallback.
  If you open the song on a device that doesn't have the kit, the track plays the fallback kit instead.
- **Moving kits:** **Export** saves a portable `.rfkit.json` file with the audio inside, and **Import** loads it on another device, for example from your PC to your phone.
- **Android microphone:** `npm run android:init` (and `android:dev` / `android:build`) adds `RECORD_AUDIO` and
  `MODIFY_AUDIO_SETTINGS` to the generated `AndroidManifest.xml`. Android asks the user for permission the first time they record.

## Recorded drum kit download

`scripts/fetch-drum-kits.mjs` runs on `npm install` and again before `npm run dev` and `npm run build`. It downloads
`FluidR3_GM/percussion-mp3.js` (the Rock kit) from Paul Rosen's fork of gleitz/midi-js-soundfonts (the fork that
includes the percussion channel), keeping only GM notes 35–59. It tries GitHub Pages first, then jsDelivr, then
raw.githubusercontent. The file is saved to `src/assets/drumkits/fluidr3-percussion-mp3.js` (git-ignored), and Vite
bundles it with `?raw`. The Metal, Jazz, Pop and Electro kits are committed in `src/assets/drumkits/generaluser/`;
`scripts/render-generaluser-kits.py` re-renders them from the GeneralUser GS SoundFont if you want to change them.

- If the download fails (for example when you're offline or behind a proxy that Node's `fetch` doesn't go through), the install
  still succeeds. The script writes a placeholder and the Rock kit uses synth drums. Run `npm run fetch-drums` later, or put any
  MIDI.js-format percussion file at that path yourself.
- To use a different source, set `RIFFFORGE_DRUMKIT_URL=<url>`. To skip the network entirely, set `RIFFFORGE_SKIP_DRUM_DOWNLOAD=1`.
- The npm package called `midi-js-soundfonts` is an empty placeholder (version 1.0.0, containing only a package.json), so it is not used.

## Instrument download

`scripts/fetch-instruments.mjs` runs on `npm install` and before `npm run dev` / `npm run build`. It reads the instrument
list from `src/audio/gmInstruments.ts` and downloads each `FluidR3_GM/<name>-mp3.js` (file names checked against the
FluidR3_GM folder of paulrosen/midi-js-soundfonts) from GitHub Pages, jsDelivr or raw.githubusercontent. Each file
holds 88 notes (2–3 MB); only one note every third semitone in the instrument's range is kept (about 0.4–0.85 MB,
8 MB for all 13), and the sampler shifts the notes in between. The files go to `src/assets/instruments/`
(git-ignored) and each becomes its own lazily loaded chunk, decoded only when a track or the keyboard uses it.

- Offline installs still succeed: missing instruments get a placeholder and those tracks play with the classic synth.
  Run `npm run fetch-instruments` later.
- `RIFFFORGE_SKIP_INSTRUMENT_DOWNLOAD=1` skips the network, `RIFFFORGE_FORCE_INSTRUMENT_DOWNLOAD=1` re-downloads, and
  `RIFFFORGE_INSTRUMENT_SOURCE=<dir>` reads the `-mp3.js` files from a local folder.
- Windows' own `gm.dls` is proprietary and isn't used.

## Credits

GeneralUser GS by S. Christian Collins (https://www.schristiancollins.com/generaluser.php; license in `src/assets/drumkits/generaluser/`). FluidR3_GM soundfont by Frank Wen. MIDI.js pre-rendering by Benjamin Gleitzman (gleitz/midi-js-soundfonts),
with the percussion set and the instruments from Paul Rosen's fork (paulrosen/midi-js-soundfonts). See those repositories for license terms.

## Keyboard shortcuts

Press **?** in the studio for this list.

| Key | Action |
| --- | --- |
| Space | Play / pause |
| Home | Go to start |
| Stop button twice | Stop, then back to bar 1 |
| Shift+K | Open / close the Synth Keyboard |
| Z … M, Q … I (keyboard open) | Play the keyboard's low and high octave (black keys on S D G H J and 2 3 5 6 7) |
| C / K | Loop the selected bar / metronome |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+S | Save the project file |
| Shift+click (or drag along the bar numbers) | Select several bars |
| Ctrl+C / Ctrl+Shift+C | Copy the selected bars of all tracks / of the selected track only |
| Ctrl+V / Ctrl+Shift+V | Paste over the selection / insert the copied bars before it |
| Ctrl+D | Duplicate the selected bars |
| ← → / ↑ ↓ | Move across beats / strings |
| 0–9 | Write a fret. A second digit typed within 600 ms makes frets 10–24 |
| + / - | Halve / double the duration |
| . / T / R | Dotted / triplet / rest |
| M / H / B / S / N / L | Palm mute / hammer-on / bend / slide / natural harmonic / tie |
| Insert or Enter | Insert the next beat |
| Delete or Backspace | Clear the note, or the beat if it's empty |

## Project layout

```
src/audio/        AudioEngine.ts (scheduler, mixer, limiter), Synthesizers.ts, GuitarFxChain.ts
src/types/        song.ts — unified 480-PPQ data model
src/utils/        alphaTexGenerator.ts, guitarPro.ts, midiExport.ts, midiImport.ts, drumMap.ts (GM fold, Toontrack chokes),
                  tabEditing.ts, songOps.ts (every song edit: bars, tempo, sections, transpose, harmonize, grooves), timing.ts
src/services/     fileService.ts — Tauri dialog/fs ↔ browser fallback
src/components/   ui.tsx (design system), HomePage, TabViewer, DrumGridEditor, AddTrackModal, DrumKitManagerModal
src/components/studio/  Arrangement (tracks view), Transport (transport, display, tempo), TabEditor (toolbar, keypad),
                  SoundPanels (pedalboard, kit picker), Mixer, Dialogs (bar menu, sections), PitchTools (transpose,
                  harmonize), TuningEditor
src/data/         demoSong.ts — 4-bar, 5-track demo
src-tauri/        Tauri v2 config, capabilities, Rust entry points, icons
```

## Notes

- **Karplus-Strong tuning.** A feedback loop can't be shorter than one 128-frame render quantum, and Chromium adds a full quantum of latency to every cycle. At start-up the engine measures this behaviour on the current WebView, and high notes run the loop over several whole periods. Strings stay within about 1 cent from E1 to E6.
- **Tempo, speed and loop changes** take effect from the next bar.
- **Overfull bars.** Beats that go past the end of a bar are hidden in the notation and are not played. A warning banner names the bar.
