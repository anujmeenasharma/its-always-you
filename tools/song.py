#!/usr/bin/env python3
"""Cut an MP3 without re-encoding, so the site's song starts where it should.

    .venv/bin/python tools/song.py source/song.mp3 10
    afconvert -f m4af -d aac -b 128000 source/song-cut.mp3 public/song.m4a
"""
import sys
from pathlib import Path

RATES = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}
KBPS = {True: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
        False: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}


def frames(d):
    i = 0
    if d[:3] == b"ID3":  # skip the tag (and its cover art)
        i = 10 + sum(b << s for b, s in zip(d[6:10], (21, 14, 7, 0)))
    while i + 4 <= len(d):
        a, b, c = d[i], d[i + 1], d[i + 2]
        ver, layer, br, sr = b >> 3 & 3, b >> 1 & 3, c >> 4, c >> 2 & 3
        if a != 255 or b >> 5 != 7 or ver == 1 or layer != 1 or br in (0, 15) or sr == 3:
            i += 1
            continue
        rate, full = RATES[ver][sr], ver == 3
        size = (144 if full else 72) * KBPS[full][br] * 1000 // rate + (c >> 1 & 1)
        yield d[i:i + size], (1152 if full else 576) / rate
        i += size


src, start = Path(sys.argv[1]), float(sys.argv[2])
t, out = 0.0, []
for data, length in frames(src.read_bytes()):
    if t >= start:
        out.append(data)
    t += length
dest = Path(__file__).resolve().parent.parent / "source" / "song-cut.mp3"
dest.write_bytes(b"".join(out))
print(f"{dest.name}: {t - start:.0f}s, {dest.stat().st_size / 1e6:.1f} MB")
