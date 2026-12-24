#!/usr/bin/env python3
"""Turn the videos in source/ into the ASCII frames the site plays.

    .venv/bin/python tools/ascii.py

tools/shots.json lists the clips in order. For each one: which way to turn it,
the seconds to use, and the part of the (turned) picture to show on computers
("wide") and phones ("tall") as fractions: x, y, width, height. "face" is the part to expose for.
"follow" is optional, for a moving subject: [seconds, horizontal centre] points
that every box is centred on, with the exposure following too.
Writes public/scene-wide.json and public/scene-tall.json.
"""
import json
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAMP = " .,:;i1tfLCG08@"  # dark -> bright
CELL = 0.5               # a character cell is half as wide as it is tall
CUTS = {"wide": (288, 81), "tall": (108, 117)}  # columns, rows
FPS = 15
BLEND = 9                # frames of crossfade between clips, and back to the start
GAMMA = 1.25             # above 1 deepens the shadows
TURNS = {"left": cv2.ROTATE_90_COUNTERCLOCKWISE, "right": cv2.ROTATE_90_CLOCKWISE}


def fit(gray, box, cols, rows):
    h, w = gray.shape
    x, y, bw, bh = (round(v * s) for v, s in zip(box, (w, h, w, h)))
    gray = gray[y:y + bh, x:x + bw]
    h, w = gray.shape
    aspect = cols * CELL / rows
    if w / h <= aspect:  # fill the frame, keeping the middle
        ch = round(w / aspect)
        top = (h - ch) // 2
        return cv2.resize(gray[top:top + ch], (cols, rows), interpolation=cv2.INTER_AREA).astype(np.float32)
    # Wider than the frame: show the full width as a band that melts into the dark.
    band = round(cols * CELL * h / w)
    small = cv2.resize(gray, (cols, band), interpolation=cv2.INTER_AREA).astype(np.float32)
    out = np.zeros((rows, cols), np.float32)
    top = max(0, round((rows - band) * 0.44))
    out[top:top + band] = small
    return out


def melt(cols, rows, box, shape):
    """Soft top and bottom edges for a band; 1 everywhere when the frame is full."""
    h, w = shape[0] * box[3], shape[1] * box[2]
    if w / h <= cols * CELL / rows:
        return 1.0
    band = round(cols * CELL * h / w)
    top = max(0, round((rows - band) * 0.44))
    y = np.arange(rows, dtype=np.float32)
    edge = np.minimum(y - top, top + band - 1 - y) / (band * 0.2)
    e = np.clip(edge, 0, 1)
    return (e * e * (3 - 2 * e))[:, None]


def read(shot):
    cap = cv2.VideoCapture(str(ROOT / "source" / shot["video"]))
    if not cap.isOpened():
        raise SystemExit(f"Could not open source/{shot['video']}")
    native, due, i = cap.get(cv2.CAP_PROP_FPS) or 30, shot["start"], 0
    while True:
        ok, frame = cap.read()
        t = i / native
        if not ok or t >= shot["end"]:
            break
        if t + 1e-6 >= due:
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            yield cv2.rotate(gray, TURNS[shot["rotate"]]) if shot.get("rotate") else gray
            due += 1 / FPS
        i += 1
    cap.release()


def crisp(gray):
    """Lift eyes, lashes and lips without flattening the natural shading."""
    g = gray.astype(np.float32)
    wide = cv2.GaussianBlur(g, (0, 0), gray.shape[1] / 45)
    fine = cv2.GaussianBlur(g, (0, 0), gray.shape[1] / 220)
    return np.clip(g + 0.55 * (g - wide) + 0.5 * (g - fine), 0, 255)


def boxes(shot, name, count):
    """The box for each frame; it moves when the shot follows its subject."""
    x, y, w, h = shot[name]
    if "follow" not in shot:
        return [shot[name]] * count
    times, centres = zip(*shot["follow"])
    cx = np.interp(shot["start"] + np.arange(count) / FPS, times, centres)
    cx = np.convolve(np.pad(cx, 4, "edge"), np.ones(9) / 9, "valid")  # glide, no jerks
    return [[float(np.clip(c - w / 2, 0, 1 - w)), y, w, h] for c in cx]


def tone(v, frames, faces, moving, gamma):
    for i in range(1, len(v)):  # settle sensor noise so characters don't flicker
        v[i] = 0.7 * v[i] + 0.3 * v[i - 1]
    h, w = frames[0].shape
    parts = []
    for f, box in zip(frames, faces):
        x, y, bw, bh = (round(b * s) for b, s in zip(box, (w, h, w, h)))
        parts.append(f[y:y + bh:4, x:x + bw:4])
    if moving:  # the light changes with the camera: follow it, slowly
        each = np.array([np.percentile(p, (3, 98)) for p in parts])
        soft = [np.convolve(np.pad(c, 7, "edge"), np.ones(15) / 15, "valid") for c in each.T]
        lo, hi = (s[:, None, None] for s in soft)
    else:  # one range per clip, so exposure never pumps
        lo, hi = np.percentile(np.stack(parts), (3, 98.5))
    return np.clip((v - lo) / np.maximum(hi - lo, 1), 0, 1) ** gamma


def main():
    shots = json.loads((ROOT / "tools" / "shots.json").read_text())
    clips = {name: [] for name in CUTS}
    for shot in shots:
        frames = [crisp(g) for g in read(shot)]
        for name, (cols, rows) in CUTS.items():
            crops = boxes(shot, name, len(frames))
            v = np.stack([fit(g, box, cols, rows) for g, box in zip(frames, crops)])
            v = tone(v, frames, boxes(shot, "face", len(frames)), "follow" in shot, shot.get("gamma", GAMMA))
            clips[name].append(v * melt(cols, rows, shot[name], frames[0].shape))

    for name, parts in clips.items():
        mix = np.linspace(0, 1, BLEND + 2)[1:-1, None, None]
        out = []
        for i, part in enumerate(parts):  # each clip opens by fading from the one before
            before = parts[i - 1][-BLEND:]
            out += [before * (1 - mix) + part[:BLEND] * mix, part[BLEND:-BLEND]]
        v = np.concatenate(out)
        chars = np.array(list(RAMP))[np.rint(v * (len(RAMP) - 1)).astype(int)]
        path = ROOT / "public" / f"scene-{name}.json"
        path.write_text(json.dumps({
            "cols": v.shape[2], "rows": v.shape[1], "fps": FPS, "ramp": RAMP,
            "frames": ["".join(f.ravel()) for f in chars],
        }, separators=(",", ":")))
        print(f"{path.name}: {len(v)} frames, {path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
