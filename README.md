# RiffForge Studio

Multi-track Guitar Pro-style tablature, overdrive/distortion and MIDI drum songwriting workstation for **Windows** (Tauri v2 `.exe`/`.msi`) and **Android** (Tauri v2 `.apk`), also runnable in any modern browser.

- **Notation:** alphaTab (tab + rhythm stems), compiled from the song model to alphaTex. alphaTab's own player is disabled; it only renders and reports clicks.
- **Audio:** a native Web Audio engine using a 480-PPQ master clock. The scheduler wakes every 25 ms and schedules 100 ms ahead. Strings use Karplus-Strong synthesis, keys use a detuned saw + triangle, drums are procedural, and each pitched track has its own Overdrive → Distortion chain. Everything feeds a master limiter.
- **Layout (DAW-style, after GarageBand / Cubase / BandLab):** a control bar with transport (go to start, play, stop, loop, metronome) and a position · tempo · time-signature display; a **Tracks** view (track headers with mute/solo and a menu, a bar ruler and colour regions previewing each bar, a playhead); and an editor area with **Editor** (tab or drum grid), **Sound** (pedalboard, or kit picker for drums) and **Mixer** (channel strips with pan knob and fader) tabs. On desktop the editor sits below the tracks (drag the divider, or hide the tracks for a bigger editor). On phones the four views are bottom tabs, with the transport above them; in landscape the transport moves into the top bar.
- **Fast tab entry:** type frets (two digits within 600 ms for 10–24), `P` stamps a power chord (root + fifth) and `O` adds the octave, using the track's tuning (drop tunings give the one-finger shape), and `/` repeats the previous beat. With **Auto** on (toolbar, or the ⏩ button on phones) the cursor moves to the next beat after each fret or chord; a 1 or 2 waits out the two-digit window first.
- **Techniques:** palm mute (M), dead note (X), hammer-on / pull-off (H), slide (S), tapping (Shift+T), tremolo picking (Q, sixteenths), bend (B; press again for ½, Full, 1½, Pre-bend), vibrato (V), natural harmonic (N), pinch harmonic (Shift+N), let ring (Shift+L) and tie (L). All of them render in the tab, play back, export to Guitar Pro and MIDI (bends as pitch bend over a ±3-semitone range, vibrato as modulation) and import from Guitar Pro. Projects saved before bend sizes load their bends as Full.
- **Tunings:** 6-string Standard E and Drop D/C/B/A/G#/F#, 7-string Standard B and Drop A/G#/F#, 8-string Standard F#, Drop E and Drop D#, 4-string bass Standard and Drop D, 5-string bass Standard, Drop A and Drop G, plus **Custom…** in the tuning picker: a per-string ± semitone editor. Frets are kept when the tuning changes.
- **Bars:** drag along the bar numbers (or Shift+click) to select several bars. The **Bar** menu copies them (all tracks, or only the selected track), pastes over the selection or inserts the copied bars before it, duplicates, clears the selected track, deletes, sets the time signature and loops the selection. The clipboard is kept on the device, so bars can be pasted into another project. Pasting a whole-song copy brings its time signatures; notes on strings the target track doesn't have are dropped.
- **Files:** Save/Load `.json`, open Guitar Pro / MusicXML, export `.gp` and Format-1 `.mid` (Export menu on desktop, ⋯ menu on phones). Inside Tauri these use native dialogs; in a browser they use file input and download.
- **Home page:** create an empty project (title, BPM, time signature) or start from one of four templates: Full Rock/Metal Band, Riff Sketchpad, Dual Guitar Harmony and Drum Groove Builder. You can also open a file or pick a recent project (with a thumbnail of its arrangement). The open project auto-saves to `localStorage` (`riffforge_recent_projects`) 0.8 s after each edit, and also when the app is hidden or closed.
- **Tempo:** click the BPM in the display. 30–300 BPM; while you type nothing is applied, the value is checked and set on Enter or when you leave the field, and Esc puts the old tempo back. There are −5/−1/+1/+5 buttons, Tap Tempo averages your last 4 taps, and a practice-speed slider slows playback to 50 %.
- **Drums:** five built-in recorded kits, picked per drum track in the Kit tab: **Rock** (default; FluidR3 standard kit, low toms, driven bus, big room), **Metal** (GeneralUser GS Power kit; gated clicky kick, scooped mids, cracking snare, even "triggered" velocity, heavy compression), **Jazz** (GeneralUser GS Jazz kit; wide soft dynamics, ride forward, open room), **Pop** (GeneralUser GS Standard kit; tight and polished) and **Electro** (GeneralUser GS 808/909 kit: 808 boom kick, 909 snare, 808 hats, toms and cymbal). All of them are bundled, so desktop and Android builds play them with no network access, and each is loaded only when a song uses it. A closed hi-hat cuts a ringing open hat, and every kit goes through the track's drum bus (saturation, glue compressor, stereo room) with its own settings. If a kit's samples can't load, it plays FluidR3 with the same voicing (Electro uses a synthesised drum machine instead); if FluidR3 is missing too, the procedural drum synth plays. Older projects using the "Studio Acoustic" kit open with Pop.
- **Phones (< 768 px wide or < 500 px tall):** bottom tabs (Tracks, Editor, Sound/Kit, Mixer); tap a bar in the Tracks view to select it and tap it again to edit it. The note keypad (a 0–12 fret pad with a +12 key, cursor and entry keys, rhythm and technique keys all visible together, every key at least 40 px) can be hidden. Menus and editors open as bottom sheets, touch targets are about 44 px, the back button closes sheets before leaving the studio, and the score, tracks and drum grid follow the playhead.

## Design

The UI follows **DESIGN.md** (dense, matte, hardware-style; locked Tailwind theme; shared primitives in `src/components/ui.tsx`). `node scripts/design-lint.mjs` checks it, and CI runs it inside the UI test. See **CLAUDE.md** for the working agreement.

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
10 pieces you can **upload** a file (WAV, MP3, OGG or FLAC) or **record** one hit from a microphone or audio interface, then **play**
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

## Credits

GeneralUser GS by S. Christian Collins (https://www.schristiancollins.com/generaluser.php; license in `src/assets/drumkits/generaluser/`). FluidR3_GM soundfont by Frank Wen. MIDI.js pre-rendering by Benjamin Gleitzman (gleitz/midi-js-soundfonts),
with the percussion set from Paul Rosen's fork (paulrosen/midi-js-soundfonts). See those repositories for license terms.

## Keyboard shortcuts

Press **?** in the studio for this list.

| Key | Action |
| --- | --- |
| Space | Play / pause |
| Home | Go to start |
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
src/utils/        alphaTexGenerator.ts, midiExport.ts, tabEditing.ts, songOps.ts, timing.ts
src/services/     fileService.ts — Tauri dialog/fs ↔ browser fallback
src/components/   ui.tsx (design system), HomePage, TabViewer, DrumGridEditor, AddTrackModal, DrumKitManagerModal
src/components/studio/  Arrangement (tracks view), Transport (transport, display, tempo), TabEditor (toolbar, keypad),
                  SoundPanels (pedalboard, kit picker), Mixer, Dialogs
src/data/         demoSong.ts — 4-bar, 5-track demo
src-tauri/        Tauri v2 config, capabilities, Rust entry points, icons
```

## Notes

- **Karplus-Strong tuning.** A feedback loop can't be shorter than one 128-frame render quantum, and Chromium adds a full quantum of latency to every cycle. At start-up the engine measures this behaviour on the current WebView, and high notes run the loop over several whole periods. Strings stay within about 1 cent from E1 to E6.
- **Tempo, speed and loop changes** take effect from the next bar.
- **Overfull bars.** Beats that go past the end of a bar are hidden in the notation and are not played. A warning banner names the bar.
