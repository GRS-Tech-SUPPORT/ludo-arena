"""
LUDO ARENA — Studio audio (compositions et effets ORIGINAUX, libres de droits).
Synthèse procédurale : aucune source externe. Exécution :
    python3 scripts/audio/studio.py   ->  public/audio/*.mp3 + public/audio/manifest.json
"""
import json, os, subprocess, tempfile, wave
import numpy as np
from scipy.signal import lfilter, butter, sosfilt, fftconvolve

SR = 44100
RNG = np.random.default_rng(20261215)
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'audio')

# ---------------------------------------------------------------- utilitaires
def t_axis(d): return np.arange(int(d * SR)) / SR
def note(n):  # numéro MIDI -> Hz
    return 440.0 * 2 ** ((n - 69) / 12)
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def m(name):  # 'C4', 'F#3', 'Bb2'
    base = NOTE[name[0]]; i = 1
    if name[1] == '#': base += 1; i = 2
    elif name[1] == 'b': base -= 1; i = 2
    return 12 * (int(name[i:]) + 1) + base

def env_adsr(n, a=0.005, d=0.1, s=0.6, r=0.2, sus_time=None):
    a_n, d_n, r_n = int(a * SR), int(d * SR), int(r * SR)
    hold = max(0, n - a_n - d_n - r_n) if sus_time is None else int(sus_time * SR)
    e = np.concatenate([np.linspace(0, 1, max(a_n, 1)), np.linspace(1, s, max(d_n, 1)),
                        np.full(hold, s), np.linspace(s, 0, max(r_n, 1))])
    return np.pad(e, (0, max(0, n - len(e))))[:n]

def exp_env(n, tau): return np.exp(-np.arange(n) / (tau * SR))
def lp(x, fc, order=2): return sosfilt(butter(order, fc / (SR / 2), 'low', output='sos'), x)
def hp(x, fc, order=2): return sosfilt(butter(order, fc / (SR / 2), 'high', output='sos'), x)
def bp(x, lo, hi, order=2): return sosfilt(butter(order, [lo / (SR / 2), hi / (SR / 2)], 'band', output='sos'), x)

def place(buf, sig, at, gain=1.0, pan=0.0):
    """Ajoute sig (mono) dans buf (stéréo N×2) à la seconde `at`."""
    i = int(at * SR)
    if i >= len(buf): return
    j = min(len(buf), i + len(sig))
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[i:j, 0] += sig[:j - i] * gain * l * 1.41
    buf[i:j, 1] += sig[:j - i] * gain * r * 1.41

def reverb_ir(seconds=1.6, damp=4000):
    n = int(seconds * SR)
    ir = np.stack([RNG.standard_normal(n), RNG.standard_normal(n)], 1) * exp_env(n, seconds / 5)[:, None]
    ir[:, 0] = lp(ir[:, 0], damp); ir[:, 1] = lp(ir[:, 1], damp)
    return ir / np.sqrt((ir ** 2).sum(0))

IR = reverb_ir()
def reverb(x, wet=0.18):
    if x.ndim == 1: x = np.stack([x, x], 1)
    y = np.stack([fftconvolve(x[:, c], IR[:, c])[:len(x)] for c in range(2)], 1)
    return x * (1 - wet) + y * wet

def master(x, peak_db=-1.0, drive=1.2):
    x = np.tanh(x * drive) / np.tanh(drive)
    p = np.max(np.abs(x)) or 1
    return x / p * 10 ** (peak_db / 20)

# ---------------------------------------------------------------- instruments
def pluck(freq, dur, bright=0.5, decay=0.996):
    """Guitare : Karplus-Strong (filtre IIR, rapide)."""
    n = int(dur * SR); L = max(2, int(round(SR / freq - 0.5)))  # compense le demi-échantillon du filtre moyenneur
    exc = lp(RNG.uniform(-1, 1, L), 1500 + 6000 * bright)
    x = np.zeros(n); x[:L] = exc
    a = np.zeros(L + 2); a[0] = 1; a[L] = -decay / 2; a[L + 1] = -decay / 2
    y = lfilter([1.0], a, x)
    y = y * env_adsr(n, 0.001, 0.05, 1.0, 0.04)
    return hp(y, 80) / (np.max(np.abs(y)) or 1)

def epiano(freq, dur, vel=1.0):
    """Piano électrique (FM)."""
    t = t_axis(dur); n = len(t)
    mod = np.sin(2 * np.pi * freq * t) * (1.8 * exp_env(n, 0.25) + 0.3)
    y = np.sin(2 * np.pi * freq * t + mod) * exp_env(n, 0.9)
    y += 0.25 * np.sin(2 * np.pi * freq * 2 * t) * exp_env(n, 0.3)
    return y * env_adsr(n, 0.003, 0.05, 1, 0.08) * vel

def bell(freq, dur):
    t = t_axis(dur); n = len(t)
    mod = np.sin(2 * np.pi * freq * 3.5 * t) * 2.2 * exp_env(n, 0.4)
    return np.sin(2 * np.pi * freq * t + mod) * exp_env(n, 0.55) * env_adsr(n, 0.002, 0.01, 1, 0.05)

def pad(freqs, dur, cutoff=1800):
    t = t_axis(dur); n = len(t); y = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.11):
            ph = RNG.uniform(0, 1)
            y += 2 * (((f * 2 ** (det / 12)) * t + ph) % 1) - 1
    y = lp(y / (len(freqs) * 3), cutoff, 2)
    return y * env_adsr(n, 0.6, 0.3, 0.85, 0.8)

def brass(freq, dur):
    t = t_axis(dur); n = len(t)
    y = 2 * ((freq * t) % 1) - 1 + 0.5 * (2 * ((freq * 1.003 * t) % 1) - 1)
    cut = 600 + 3500 * env_adsr(n, 0.04, 0.25, 0.55, 0.2)
    out = np.zeros(n); step = 512
    for i in range(0, n, step):  # filtre à fréquence variable par blocs
        out[i:i + step] = lp(y[max(0, i - 2048):i + step], cut[i], 2)[-len(y[i:i + step]):]
    return out * env_adsr(n, 0.03, 0.15, 0.8, 0.25) * 0.6

def bass(freq, dur):
    t = t_axis(dur); n = len(t)
    y = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(4 * np.pi * freq * t) + 0.12 * np.sin(6 * np.pi * freq * t)
    return np.tanh(1.6 * y) * env_adsr(n, 0.004, 0.08, 0.7, 0.06)

def kick(d=0.35):
    t = t_axis(d); n = len(t)
    f = 45 + 85 * np.exp(-t / 0.035)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * exp_env(n, 0.12)
    y[:200] += RNG.uniform(-0.6, 0.6, 200) * np.linspace(1, 0, 200)
    return np.tanh(2 * y)

def snare(d=0.22):
    n = int(d * SR)
    tone = np.sin(2 * np.pi * 190 * t_axis(d)) * exp_env(n, 0.04)
    noise = bp(RNG.standard_normal(n), 1500, 7000) * exp_env(n, 0.06)
    return 0.5 * tone + noise

def rim(d=0.08):
    n = int(d * SR)
    return bp(RNG.standard_normal(n), 1800, 4200) * exp_env(n, 0.012) + 0.4 * np.sin(2 * np.pi * 820 * t_axis(d)) * exp_env(n, 0.01)

def hat(d=0.06, open_=False):
    n = int((0.25 if open_ else d) * SR)
    return hp(RNG.standard_normal(n), 7000, 4) * exp_env(n, 0.09 if open_ else 0.018)

def guira(d=0.12):
    """Racleur (guira/graj) : bruit filtré modulé."""
    n = int(d * SR); t = t_axis(d)
    return bp(RNG.standard_normal(n), 2500, 7000) * (0.6 + 0.4 * np.sin(2 * np.pi * 90 * t)) * env_adsr(n, 0.01, 0.03, 0.6, 0.04)

def cowbell(d=0.25):
    t = t_axis(d); n = len(t)
    y = np.sign(np.sin(2 * np.pi * 562 * t)) + np.sign(np.sin(2 * np.pi * 845 * t))
    return bp(y, 400, 3000) * exp_env(n, 0.07) * 0.5

def tom(freq, d=0.35):
    t = t_axis(d); n = len(t)
    f = freq * (1 + 0.6 * np.exp(-t / 0.04))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * exp_env(n, 0.13)

CHORD = {  # accords (MIDI)
    'Dm7': ['D3', 'F3', 'A3', 'C4'], 'G7': ['G2', 'B3', 'D4', 'F4'], 'Cmaj7': ['C3', 'E3', 'G3', 'B3'], 'Am7': ['A2', 'C4', 'E4', 'G4'],
    'Fmaj7': ['F3', 'A3', 'C4', 'E4'], 'Em7': ['E3', 'G3', 'B3', 'D4'], 'C': ['C3', 'E3', 'G3', 'C4'], 'Am': ['A2', 'C4', 'E4', 'A4'],
    'F': ['F2', 'A3', 'C4', 'F4'], 'G': ['G2', 'B3', 'D4', 'G4'], 'E': ['E2', 'G#3', 'B3', 'E4'],
}
def hz(names): return [note(m(x)) for x in names]

# ---------------------------------------------------------------- musiques
def lobby_compas():
    """Thème du lobby, inspiré du konpa : 112 BPM, ii-V-I-vi, guitare en arpèges, kata (cloche), guira."""
    bpm = 112; beat = 60 / bpm; s16 = beat / 4; bars = 8; L = bars * 4 * beat
    buf = np.zeros((int((L + 2.5) * SR), 2))
    prog = ['Dm7', 'G7', 'Cmaj7', 'Am7'] * 2
    riff = [[14, 12, 9, 12, 14, 17, 16, 14], [11, 14, 17, 14, 11, 9, 7, 9], [16, 12, 7, 12, 16, 19, 16, 12], [12, 9, 4, 9, 12, 16, 14, 12]]
    for b, ch in enumerate(prog):
        t0 = b * 4 * beat
        notes = CHORD[ch]; root = m(notes[0])
        # basse syncopée typique (1, a-de-2, 3, et-de-4)
        for pos, off in ((0, 0), (6, 0), (8, 7), (11, 12), (14, 7)):
            place(buf, bass(note(root - 12 + off), s16 * 2.2), t0 + pos * s16, 0.55)
        # piano électrique en contretemps
        for pos in (2, 6, 10, 14):
            for f in hz(notes):
                place(buf, epiano(f * 2, s16 * 1.8, 0.45), t0 + pos * s16, 0.11, pan=-0.3)
        # guitare : arpèges en doubles-croches (le cœur du konpa)
        motif = riff[b % 4]
        for k in range(16):
            if k % 2 == 1 and k not in (3, 11): continue
            st = motif[(k // 2) % 8] + (12 if b >= 4 and k in (12, 14) else 0)
            place(buf, pluck(note(60 + st), s16 * 3, 0.7), t0 + k * s16, 0.32, pan=0.35)
        # batterie : grosse caisse, cloche « kata » 3-3-2, guira, rim
        for pos in (0, 8): place(buf, kick(), t0 + pos * s16, 0.9)
        for pos in (0, 3, 6, 8, 11, 14): place(buf, cowbell(), t0 + pos * s16, 0.18, pan=0.5)
        for pos in range(0, 16, 2): place(buf, guira(), t0 + pos * s16, 0.17 if pos % 4 else 0.11, pan=-0.45)
        for pos in (4, 12): place(buf, rim(), t0 + pos * s16, 0.35, pan=0.1)
        for pos in (2, 6, 10, 14): place(buf, hat(), t0 + pos * s16, 0.12, pan=0.25)
        if b % 4 == 3:  # relance en fin de phrase
            for k, f in enumerate((220, 180, 150)): place(buf, tom(f), t0 + (13 + k) * s16, 0.4, pan=-0.2 + 0.2 * k)
    return master(reverb(buf, 0.16), -1.5), L

def game_ambient():
    """Ambiance de partie : 92 BPM, nappes douces + arpèges, discrète pour ne pas fatiguer."""
    bpm = 92; beat = 60 / bpm; bars = 8; L = bars * 4 * beat
    buf = np.zeros((int((L + 3) * SR), 2))
    prog = ['Fmaj7', 'Em7', 'Dm7', 'C'] * 2
    for b, ch in enumerate(prog):
        t0 = b * 4 * beat; f = hz(CHORD[ch])
        place(buf, pad(f, 4 * beat + 0.6, 1400), t0, 0.32, pan=-0.15)
        place(buf, bass(f[0] / 2, beat * 1.6), t0, 0.35)
        place(buf, bass(f[0] / 2, beat * 0.8), t0 + 2.5 * beat, 0.25)
        arp = [f[1], f[2], f[3], f[2] * 2, f[3], f[2]]
        for k in range(8):
            place(buf, bell(arp[k % len(arp)] * 2, 1.2), t0 + k * beat / 2, 0.09, pan=0.4 * np.sin(k))
        for k in range(8): place(buf, hat(0.04), t0 + k * beat / 2 + beat / 4, 0.05, pan=0.3)
        place(buf, rim(), t0 + beat, 0.12); place(buf, rim(), t0 + 3 * beat, 0.12)
    return master(reverb(buf, 0.28), -3), L

def tension():
    """Fin de partie serrée : 124 BPM, la mineur, basse pulsée et toms."""
    bpm = 124; beat = 60 / bpm; e8 = beat / 2; bars = 4; L = bars * 4 * beat
    buf = np.zeros((int((L + 2) * SR), 2))
    prog = ['Am', 'F', 'G', 'E']
    for b, ch in enumerate(prog):
        t0 = b * 4 * beat; f = hz(CHORD[ch])
        for k in range(8):
            place(buf, bass(f[0], e8 * 0.9), t0 + k * e8, 0.5)
            place(buf, hat(), t0 + k * e8, 0.1 if k % 2 else 0.05, pan=0.3)
        for pos in (0, 3, 4, 7): place(buf, kick(), t0 + pos * e8, 0.8)
        place(buf, lp(snare(), 6000), t0 + 2 * e8, 0.3); place(buf, lp(snare(), 6000), t0 + 6 * e8, 0.3)
        place(buf, pad(f, 4 * beat + 0.3, 2200), t0, 0.22, pan=0.2)
        for k, st in enumerate((0, 3, 7, 12, 7, 3, 0, -5)):
            place(buf, pluck(f[1] * 2 ** (st / 12) * 2, e8 * 2, 0.9), t0 + k * e8, 0.18, pan=-0.35)
        if b == 3:
            for k, fr in enumerate((260, 220, 180, 150)): place(buf, tom(fr), t0 + (4 + k) * e8, 0.5)
    return master(reverb(buf, 0.14), -1.5), L

# ---------------------------------------------------------------- effets sonores (mono)
def mono(x): return x if x.ndim == 1 else x.mean(1)
def finish(x, peak_db=-3): x = x - np.mean(x); x *= 10 ** (peak_db / 20) / (np.max(np.abs(x)) or 1); return x

def click_hit(freq, d=0.05, noise=0.6):
    n = int(d * SR)
    return (bp(RNG.standard_normal(n), freq * 0.6, min(freq * 2.5, 18000)) * noise + np.sin(2 * np.pi * freq * t_axis(d)) * (1 - noise)) * exp_env(n, d / 5)

def sfx_dice_roll():
    d = 0.75; y = np.zeros(int(d * SR)); t = 0.0
    while t < d - 0.08:
        g = 1 - t / d
        hit = click_hit(RNG.uniform(1800, 3600), 0.04) * (0.4 + 0.6 * g)
        i = int(t * SR); y[i:i + len(hit)] += hit[:len(y) - i]
        t += RNG.uniform(0.025, 0.05) + 0.06 * (t / d) ** 2
    y += bp(RNG.standard_normal(len(y)), 600, 3000) * 0.08 * np.linspace(1, 0.2, len(y))
    return finish(mono(reverb(y, 0.12)), -4)

def sfx_dice_land():
    y = np.zeros(int(0.35 * SR))
    for at, f, g in ((0, 2600, 1), (0.06, 2200, 0.6), (0.11, 2900, 0.3)):
        h = click_hit(f, 0.05) * g; i = int(at * SR); y[i:i + len(h)] += h
    th = np.sin(2 * np.pi * 140 * t_axis(0.12)) * exp_env(int(0.12 * SR), 0.03); y[:len(th)] += 0.5 * th
    return finish(mono(reverb(y, 0.1)), -3)

def sfx_step(var=0):
    f = (900, 1010, 1130)[var]
    y = np.sin(2 * np.pi * f * t_axis(0.07)) * exp_env(int(0.07 * SR), 0.012) + 0.5 * click_hit(f * 2, 0.07)
    return finish(y, -8)

def sfx_exit():
    d = 0.5; t = t_axis(d); n = len(t)
    sweep = bp(RNG.standard_normal(n), 400, 5000) * np.sin(np.pi * t / d) ** 2 * 0.4
    up = np.zeros(n)
    for k, st in enumerate((0, 4, 7, 12)):
        p = pluck(note(67 + st), 0.4, 0.8); i = int(k * 0.06 * SR); up[i:i + len(p)] += p[:n - i] * 0.6
    return finish(mono(reverb(sweep + up, 0.15)), -4)

def sfx_capture():
    d = 0.7; t = t_axis(d); n = len(t)
    thump = kick(0.4); zap_f = 900 * np.exp(-t / 0.18) + 90
    zap = np.sin(2 * np.pi * np.cumsum(zap_f) / SR) * exp_env(n, 0.22) * 0.6
    y = zap.copy(); y[:len(thump)] += thump
    y += bp(RNG.standard_normal(n), 200, 2000) * exp_env(n, 0.05) * 0.5
    return finish(mono(reverb(y, 0.15)), -2)

def sfx_home():
    y = np.zeros(int(1.4 * SR))
    for k, n_ in enumerate(('C6', 'E6', 'G6', 'C7')):
        b = bell(note(m(n_)), 1.0); i = int(k * 0.08 * SR); y[i:i + len(b)] += b * 0.5
    return finish(mono(reverb(y, 0.3)), -4)

def sfx_six():
    y = np.zeros(int(0.9 * SR))
    for k in range(7):
        b = bell(note(84 + RNG.choice([0, 4, 7, 12, 16])), 0.5); i = int(k * 0.045 * SR); y[i:i + len(b)] += b * 0.35
    return finish(mono(reverb(y, 0.35)), -6)

def sfx_turn():
    y = np.zeros(int(0.9 * SR))
    for k, n_ in enumerate(('G5', 'D6')):
        b = epiano(note(m(n_)), 0.7); i = int(k * 0.12 * SR); y[i:i + len(b)] += b
    return finish(mono(reverb(y, 0.25)), -6)

def sfx_tick():
    return finish(click_hit(3200, 0.03, 0.4) + 0.3 * click_hit(1600, 0.03, 0.2), -10)

def sfx_win():
    d = 3.2; y = np.zeros((int(d * SR), 2))
    for k, n_ in enumerate(('C4', 'E4', 'G4')):
        place(y, brass(note(m(n_)), 0.22), k * 0.16, 0.5)
    for n_ in ('C4', 'E4', 'G4', 'C5'):
        place(y, brass(note(m(n_)), 1.6), 0.52, 0.32)
    place(y, kick(), 0.52, 0.6)
    for k in range(10):
        place(y, bell(note(84 + RNG.choice([0, 4, 7, 12])), 0.8), 0.55 + k * 0.08, 0.16, pan=RNG.uniform(-0.8, 0.8))
    return master(reverb(y, 0.25), -1.5)

def sfx_lose():
    y = np.zeros((int(2.0 * SR), 2))
    for k, n_ in enumerate(('E4', 'D4', 'C4', 'A3')):
        place(y, epiano(note(m(n_)), 0.9, 0.8), k * 0.28, 0.45)
    place(y, pad(hz(['A2', 'C3', 'E3']), 1.6, 900), 0.84, 0.3)
    return master(reverb(y, 0.3), -4)

def sfx_click(): return finish(click_hit(2400, 0.03, 0.3), -12)
def sfx_pop():
    d = 0.12; t = t_axis(d); f = 500 + 900 * (1 - np.exp(-t / 0.03))
    return finish(np.sin(2 * np.pi * np.cumsum(f) / SR) * exp_env(len(t), 0.03), -9)
def sfx_message():
    y = np.zeros(int(0.4 * SR)); b = bell(note(m('A5')), 0.35); y[:len(b)] += b
    b2 = bell(note(m('E6')), 0.3); i = int(0.07 * SR); y[i:i + len(b2)] += b2 * 0.7
    return finish(y, -9)

# ---------------------------------------------------------------- export
def write_mp3(name, x, bitrate):
    stereo = x.ndim == 2
    data = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f: tmp = f.name
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(2 if stereo else 1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())
    out = os.path.join(OUT, f'{name}.mp3')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-codec:a', 'libmp3lame', '-b:a', bitrate, out], check=True)
    os.unlink(tmp)
    peak = 20 * np.log10(np.max(np.abs(x)) or 1e-9); rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)) or 1e-9)
    return {'file': f'{name}.mp3', 'seconds': round(len(x) / SR, 3), 'peak_db': round(peak, 1), 'rms_db': round(rms, 1), 'kb': round(os.path.getsize(out) / 1024)}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    manifest = {'version': 1, 'music': {}, 'sfx': {}}
    for name, fn in (('music-lobby', lobby_compas), ('music-game', game_ambient), ('music-tension', tension)):
        x, loop = fn()
        info = write_mp3(name, x, '128k'); info['loop'] = round(loop, 4)
        manifest['music'][name.split('-')[1]] = info; print(name, info)
    sfx = {
        'roll': sfx_dice_roll, 'land': sfx_dice_land, 'step1': lambda: sfx_step(0), 'step2': lambda: sfx_step(1), 'step3': lambda: sfx_step(2),
        'exit': sfx_exit, 'capture': sfx_capture, 'home': sfx_home, 'six': sfx_six, 'turn': sfx_turn, 'tick': sfx_tick,
        'win': sfx_win, 'lose': sfx_lose, 'click': sfx_click, 'pop': sfx_pop, 'message': sfx_message,
    }
    for name, fn in sfx.items():
        info = write_mp3(f'sfx-{name}', fn(), '96k'); manifest['sfx'][name] = info; print(name, info)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f: json.dump(manifest, f, indent=1)
