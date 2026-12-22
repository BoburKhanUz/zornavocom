# Generates short royalty-free demo loops (original synthesized arpeggios) for the mock layer.
import numpy as np, wave, sys
SR = 44100
def note(freq, dur, amp=0.25):
    t = np.arange(int(SR * dur)) / SR
    env = np.minimum(1, t / 0.01) * np.exp(-t * 3.0)
    s = np.sin(2*np.pi*freq*t) + 0.35*np.sin(2*np.pi*2*freq*t) + 0.12*np.sin(2*np.pi*3*freq*t)
    return amp * env * s
def song(root, prog, bpm, bars, out):
    beat = 60 / bpm
    total = int(SR * beat * 4 * bars) + SR
    buf = np.zeros(total)
    pos = 0
    for b in range(bars):
        chord = prog[b % len(prog)]
        # bass
        bass = note(root * 2 ** (chord[0] / 12) / 2, beat * 4, 0.22)
        buf[pos:pos+len(bass)] += bass
        pattern = [0, 1, 2, 1, 0, 2, 1, 2]
        for i, k in enumerate(pattern):
            f = root * 2 ** (chord[k] / 12)
            n = note(f * (2 if i % 4 == 3 else 1), beat * 1.5, 0.16)
            s = pos + int(i * beat / 2 * SR)
            buf[s:s+len(n)] += n[:max(0, min(len(n), total - s))]
        pos += int(beat * 4 * SR)
    buf = buf / np.max(np.abs(buf)) * 0.8
    pcm = (buf * 32767).astype(np.int16)
    with wave.open(out, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
song(220.0, [[0,4,7],[-3,0,4],[5,9,12],[7,11,14]], 96, 8, 'demo-1.wav')   # A: I-vi-IV-V
song(196.0, [[0,3,7],[-4,0,3],[-7,-4,0],[-2,2,5]], 84, 8, 'demo-2.wav')   # G minor
song(261.6, [[0,4,7],[7,11,14],[9,12,16],[5,9,12]], 104, 8, 'demo-3.wav') # C: I-V-vi-IV
