# For you

A static site. The opening scene plays a video as text characters.

## Change the video

Put clips in `source/` (never committed), list them in `tools/shots.json`, then:

```bash
python3 -m venv .venv
.venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/ascii.py
```

## Change the photos and lines

Photos are in `public/photos/` (3:4). Their big and small lines are in `public/index.html`.

## Change the song

Put it at `source/song.mp3`, then cut it (here from 10 seconds) and shrink it on a Mac:

```bash
.venv/bin/python tools/song.py source/song.mp3 10
afconvert -f m4af -d aac -b 128000 source/song-cut.mp3 public/song.m4a
```

## Run it locally

```bash
python3 -m http.server 4173 -d public
```

Vercel serves the `public/` folder; there is no build step.
