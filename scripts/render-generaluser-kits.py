#!/usr/bin/env python3
"""
Renders RiffForge's Metal, Jazz, Pop and Electro drum kits from the GeneralUser GS SoundFont into MIDI.js-format
files in src/assets/drumkits/generaluser/. The output is committed to the repository, so building the app does
not need this script, FluidSynth or the SoundFont. Run it only to change the kits.

Requirements: Python 3 with numpy, libfluidsynth (2.x or 3.x) and ffmpeg with libmp3lame.

    python3 scripts/render-generaluser-kits.py path/to/GeneralUserGS.sf2

Each piece is played once through FluidSynth (no reverb or chorus) at velocity 112, held 1.5 s, rendered up to
4 s, mixed to mono, trimmed below -60 dB and encoded as 96 kbps MP3. Each kit is normalised as a whole, so the
balance between its pieces is the SoundFont's own.

GeneralUser GS v1.471 by S. Christian Collins: https://www.schristiancollins.com/generaluser.php
(license: LICENSE-GeneralUser-GS.txt in the output folder).
"""
import ctypes, ctypes.util, sys, os, subprocess, base64, json
import numpy as np

SR = 44100
lib = ctypes.CDLL(ctypes.util.find_library('fluidsynth') or 'libfluidsynth.so.3')
lib.new_fluid_settings.restype = ctypes.c_void_p
lib.new_fluid_synth.restype = ctypes.c_void_p
lib.new_fluid_synth.argtypes = [ctypes.c_void_p]
lib.fluid_settings_setnum.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_double]
lib.fluid_settings_setint.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
lib.fluid_synth_sfload.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
lib.fluid_synth_program_select.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
lib.fluid_synth_noteon.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
lib.fluid_synth_noteoff.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
lib.fluid_synth_all_sounds_off.argtypes = [ctypes.c_void_p, ctypes.c_int]
lib.fluid_synth_write_float.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_void_p, ctypes.c_int, ctypes.c_int]

def make_synth(sf2):
    st = lib.new_fluid_settings()
    lib.fluid_settings_setnum(st, b'synth.sample-rate', SR)
    lib.fluid_settings_setnum(st, b'synth.gain', 0.6)
    lib.fluid_settings_setint(st, b'synth.reverb.active', 0)
    lib.fluid_settings_setint(st, b'synth.chorus.active', 0)
    lib.fluid_settings_setint(st, b'synth.polyphony', 64)
    syn = lib.new_fluid_synth(st)
    sfid = lib.fluid_synth_sfload(syn, sf2.encode(), 1)
    assert sfid >= 0, 'sfload failed'
    return syn, sfid

def render(syn, n):
    l = np.zeros(n, dtype=np.float32); r = np.zeros(n, dtype=np.float32)
    lib.fluid_synth_write_float(syn, n, l.ctypes.data, 0, 1, r.ctypes.data, 0, 1)
    return l, r

def hit(syn, sfid, preset, note, vel, max_s=4.0, hold_s=1.5):
    lib.fluid_synth_program_select(syn, 9, sfid, 128, preset)
    lib.fluid_synth_noteon(syn, 9, note, vel)
    a = render(syn, int(hold_s * SR))
    lib.fluid_synth_noteoff(syn, 9, note)
    b = render(syn, int((max_s - hold_s) * SR))
    lib.fluid_synth_all_sounds_off(syn, 9)
    render(syn, SR // 4)  # flush
    x = (np.concatenate([a[0], b[0]]) + np.concatenate([a[1], b[1]])) * 0.5
    pk = np.abs(x).max()
    if pk <= 0: return x[:1]
    # Trim the tail below -60 dB of the peak (with a 20 ms fade).
    idx = np.where(np.abs(x) > pk * 1e-3)[0]
    end = min(len(x), idx[-1] + int(0.02 * SR))
    x = x[:end].copy()
    f = min(len(x), int(0.02 * SR))
    x[-f:] *= np.linspace(1, 0, f)
    return x

def to_mp3_b64(x, kbps):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    mp3 = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0',
                          '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', '-f', 'mp3', 'pipe:1'], input=pcm, capture_output=True, check=True).stdout
    return base64.b64encode(mp3).decode()

NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
def note_name(m): return f"{NAMES[m % 12]}{m // 12 - 1}"


# RiffForge piece (GM note) -> (GeneralUser bank-128 preset, source note).
KITS = {
    'metal': ('Power kit (preset 16)', {n: (16, n) for n in [36, 38, 41, 42, 45, 46, 48, 49, 51, 52, 53]}),
    'jazz': ('Jazz kit (preset 32)', {n: (32, n) for n in [36, 38, 41, 42, 45, 46, 48, 49, 51, 52, 53]}),
    'pop': ('Standard kit (preset 0)', {n: (0, n) for n in [36, 38, 41, 42, 45, 46, 48, 49, 51, 52, 53]}),
    # Electro: TR-808 boom kick (source note 35), TR-909 snare (40), 808 hats, toms and cymbal.
    'electro': ('808/909 kit (preset 25)', {36: (25, 35), 38: (25, 40), 41: (25, 41), 42: (25, 42), 45: (25, 45),
                                            46: (25, 46), 48: (25, 48), 49: (25, 49), 51: (25, 51), 52: (25, 52),
                                            53: (25, 53)}),
}


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sf2 = sys.argv[1]
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'drumkits', 'generaluser')
    os.makedirs(out_dir, exist_ok=True)
    syn, sfid = make_synth(sf2)
    for kit, (source, pieces) in KITS.items():
        hits = {n: hit(syn, sfid, preset, src_note, 112) for n, (preset, src_note) in pieces.items()}
        scale = 0.95 / max(np.abs(x).max() for x in hits.values())
        entries, stats = [], []
        for n, x in sorted(hits.items()):
            x = x * scale
            stats.append(f"{n}:{len(x) / SR:.2f}s/{20 * np.log10(np.abs(x).max() + 1e-9):.0f}dB")
            entries.append(f'"{note_name(n)}": "data:audio/mp3;base64,{to_mp3_b64(x, 96)}"')
        text = (f"// RiffForge {kit} kit: rendered from GeneralUser GS v1.471 by S. Christian Collins, {source}.\n"
                "// Generated by scripts/render-generaluser-kits.py; license in LICENSE-GeneralUser-GS.txt (this folder).\n"
                "if (typeof(MIDI) === 'undefined') var MIDI = {};\n"
                "if (typeof(MIDI.Soundfont) === 'undefined') MIDI.Soundfont = {};\n"
                "MIDI.Soundfont.percussion = {\n" + ',\n'.join(entries) + "\n};\n")
        path = os.path.join(out_dir, f'{kit}-mp3.js')
        with open(path, 'w') as fh:
            fh.write(text)
        print(f"{kit}: {len(text) / 1024:.0f} KB  {' '.join(stats)}")


if __name__ == '__main__':
    main()
