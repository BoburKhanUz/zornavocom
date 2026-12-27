import numpy as np, wave, sys
SR = 44100
def note(f, dur, kind='pluck'):
    t = np.arange(int(SR*dur))/SR
    if kind == 'pluck':
        env = np.exp(-t*6)
        w = np.sin(2*np.pi*f*t) + 0.35*np.sin(4*np.pi*f*t) + 0.12*np.sin(6*np.pi*f*t)
    else:
        env = np.minimum(1, t*4) * np.minimum(1, (dur-t)*4)
        w = np.sin(2*np.pi*f*t) + 0.2*np.sin(2*np.pi*f*1.005*t)
    a = np.minimum(1, t*200)
    return w*env*a
def song(seed, key, bpm, prog, minor, secs=40):
    rng = np.random.default_rng(seed)
    out = np.zeros(int(SR*(secs+2)))
    beat = 60/bpm
    f0 = 220*2**(key/12)
    bar = beat*4
    nbars = int(secs/bar)
    pattern = rng.permutation([0,1,2,3,2,1,3,0])
    for b in range(nbars):
        root = prog[b % len(prog)]
        third = 3 if (minor ^ (root in (9,2,4))) else 4
        chord = [0, third, 7, 12]
        # pad
        for iv in chord[:3]:
            n = note(f0/2*2**((root+iv)/12), bar, 'pad')*0.10
            s = int(b*bar*SR); out[s:s+len(n)] += n
        # arpeggio 8ths
        for i in range(8):
            iv = chord[pattern[i] % 4]
            n = note(f0*2**((root+iv)/12), beat*1.5)*0.22
            s = int((b*bar + i*beat/2)*SR); out[s:s+len(n)] += n[:len(out)-s]
        # bass + kick
        for i in range(4):
            t = np.arange(int(SR*0.25))/SR
            kick = np.sin(2*np.pi*(50+80*np.exp(-t*30))*t)*np.exp(-t*14)*0.5
            s = int((b*bar + i*beat)*SR); out[s:s+len(kick)] += kick
            bn = note(f0/4*2**(root/12), beat*0.9)*0.25
            out[s:s+len(bn)] += bn
            if i % 2 == 1:
                hh = rng.standard_normal(int(SR*0.05))*np.exp(-np.arange(int(SR*0.05))/SR*80)*0.06
                s2 = s + int(beat/2*SR); out[s2:s2+len(hh)] += hh
    out = out[:int(SR*secs)]
    fade = int(SR*2); out[-fade:] *= np.linspace(1,0,fade); out[:int(SR*0.5)] *= np.linspace(0,1,int(SR*0.5))
    out /= np.max(np.abs(out))*1.1
    return out
songs = [
  (1, 0, 92, [0,9,5,7], False),
  (2, 2, 104, [0,5,9,7], False),
  (3, -3, 84, [0,8,3,10], True),
  (4, 5, 118, [0,7,9,5], False),
]
for i,(seed,key,bpm,prog,minor) in enumerate(songs, 1):
    x = song(seed,key,bpm,prog,minor)
    st = np.stack([x, np.roll(x, 300)*0.95], axis=1)
    pcm = (st*32767).astype('<i2')
    with wave.open(f's{i}.wav','wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
