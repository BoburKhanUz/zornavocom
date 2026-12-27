#!/usr/bin/env python3
"""Ovoz yozuvini jumlalarga boʻlib, storyboard vaqtlariga joylaydi. Vaqtlar: storyboard/timeline.json."""
import json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
tl = json.loads((Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "storyboard/timeline.json").read_text())
src, out = ROOT / tl["voice"], Path(sys.argv[1])
parts, names = [], []
for i, c in enumerate(tl["lines"]):
    a, b = c["src"]
    ms, d = round(c["at"] * 1000), b - a
    parts.append(
        f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st={d - 0.03:.3f}:d=0.03,"
        f"aresample=48000,adelay={ms}[p{i}]"
    )
    names.append(f"[p{i}]")
parts.append(
    f"{''.join(names)}amix={len(names)}:normalize=0,highpass=f=80,"
    "acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2,equalizer=f=3500:t=q:w=1:g=2.5,"
    f"volume=2dB,alimiter=limit=0.8,apad=whole_dur={tl['duration']}[o]"
)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-filter_complex", ";".join(parts),
                "-map", "[o]", "-t", str(tl["duration"]), "-ar", "48000", str(out)], check=True)
