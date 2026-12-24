import { createGlyphs } from "./glyphs.js";

const $ = (s) => document.querySelector(s);
const opening = $(".opening");
const stage = $(".stage");
const canvas = $("#ascii");
const story = $(".story");
const cue = $(".cue");
const lines = [...document.querySelectorAll(".line")].map((svg) => ({
  svg,
  track: svg.querySelector(".track"),
  progress: svg.querySelector(".progress"),
  anchor: svg.querySelector(".anchor"),
}));
const stageLine = lines[0];
const storyLine = lines[1];

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const tall = matchMedia("(max-aspect-ratio: 4/5)");
const glyphs = createGlyphs(canvas, getComputedStyle(document.documentElement).getPropertyValue("--mono"));

const VIEW = 1400; // the line is drawn in a space this wide
// The first point is the dot at the centre of the screen; the rest are measured from it.
const POINTS = [
  [700, 0], [750, 290], [900, 620], [600, 960], [420, 1340], [520, 1740],
  [800, 2040], [1000, 2390], [900, 2790], [650, 3090], [500, 3440], [650, 3790],
  [950, 4090], [720, 4440], [450, 4790], [620, 5140], [900, 5490], [760, 5840],
  [480, 6190], [640, 6540], [900, 6890], [860, 7240], [700, 7590],
];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v) => v * v * (3 - 2 * v);

/* ---------- the line ---------- */

function curve(pts) {
  let d = `M ${pts[0]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1] || pts[i], pts[i], pts[i + 1]];
    const e = pts[i + 2] || c;
    d += ` C ${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6}, ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6}, ${c}`;
  }
  return d;
}

// Wrap each word, so text can arrive one word at a time.
function split(el) {
  const words = el.textContent.trim().split(/\s+/).map((text) => {
    const span = document.createElement("span");
    span.className = "w";
    span.textContent = text;
    return span;
  });
  el.replaceChildren(...words.flatMap((w, i) => (i ? [" ", w] : [w])));
  return words;
}

const stops = [...document.querySelectorAll(".stop")].map((el, i) => {
  const point = 2 + i * 2;
  el.classList.toggle("flip", POINTS[point][0] > 700); // words go on the roomier side
  return { el, photo: el.querySelector(".photo"), heart: el.querySelector(".heart path"), note: el.querySelector(".note"), big: split(el.querySelector(".big")), small: el.querySelector(".small") ? split(el.querySelector(".small")) : [], point, y: 0, open: null };
});

let line = null; // geometry for the current screen size

// Upright screens: space the stops by how tall each photo and its words really are.
function stack(start, k, h) {
  const gap = clamp(h * 0.17, 90, 200);
  const pts = [[700, start]];
  let bottom = start * k + h * 0.12;
  stops.forEach((s) => {
    const photo = s.el.offsetHeight;
    const top = bottom + gap;
    const [ax] = POINTS[s.point - 1];
    const [bx] = POINTS[s.point];
    pts.push([700 + (ax - 700) * 0.45, (bottom + gap / 2) / k], [700 + (bx - 700) * 0.22, (top + photo / 2) / k]);
    bottom = top + photo + s.note.offsetHeight;
  });
  return pts;
}

function layoutLine() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const k = w / VIEW;
  const start = calm.matches ? 80 : h / 2 / k;
  const pts = tall.matches ? stack(start, k, h) : POINTS.map(([x, y]) => [x, start + y]);
  const width = tall.matches ? 26 : 16;
  const end = pts.at(-1)[1];
  for (const { svg, track, progress, anchor } of lines) {
    svg.setAttribute("viewBox", `0 0 ${VIEW} ${end}`);
    svg.style.height = `${end * k}px`;
    for (const path of [track, progress].filter(Boolean)) {
      path.setAttribute("d", curve(pts));
      path.setAttribute("stroke-width", width);
    }
    anchor.setAttribute("cx", pts[0][0]);
    anchor.setAttribute("cy", pts[0][1]);
    anchor.setAttribute("r", width * 1.2);
  }
  const path = storyLine.progress;
  const total = path.getTotalLength();
  const samples = Array.from({ length: 801 }, (_, i) => {
    const length = (i / 800) * total;
    const { x, y } = path.getPointAtLength(length);
    return { length, x, y };
  });
  line = { k, h, width, total, samples };
  storyLine.progress.style.strokeDasharray = total;
  // Leaves half a screen below the last stop, so the line can reach it.
  story.style.height = `${end * k + h * 0.62}px`;
  for (const s of stops) {
    const [x, y] = pts[s.point];
    s.y = y - (s.el.offsetHeight / 2 / k) * 0.9; // as the line touches the photo
    s.el.style.left = `${x * k}px`;
    s.el.style.top = `${y * k}px`;
  }
}

function lengthAt(y) {
  const { samples, total } = line;
  const i = samples.findIndex((s) => s.y >= y);
  if (i < 0) return total;
  if (i === 0) return 0;
  const [a, b] = [samples[i - 1], samples[i]];
  return a.length + ((b.length - a.length) * (y - a.y)) / (b.y - a.y);
}

const drawTo = (path, length) => {
  path.style.strokeDashoffset = line.total - length;
  path.style.opacity = length > 0 ? 1 : 0;
};

/* ---------- the stops ---------- */

const HIDDEN = { opacity: 0, y: 28, filter: "blur(12px)" };
const SHOWN = { opacity: 1, y: 0, filter: "blur(0px)" };

const wordsIn = (words, delay = 0, stagger = 0.07) =>
  gsap.to(words, { ...SHOWN, duration: 0.9, delay, stagger, ease: "power3.out", overwrite: true });

function setStop(s, open, instant) {
  if (s.open === open) return;
  s.open = open;
  if (instant) {
    gsap.set(s.photo, { scale: open ? 1 : 0, rotate: open ? 0 : -12 });
    gsap.set([...s.big, ...s.small], open ? SHOWN : HIDDEN);
    if (s.heart) gsap.set(s.heart, { strokeDasharray: 1, strokeDashoffset: open ? 0 : 1 });
  } else if (open) {
    gsap.to(s.photo, { scale: 1, rotate: 0, duration: 0.9, ease: "back.out(1.4)", overwrite: true });
    if (s.heart) gsap.to(s.heart, { strokeDashoffset: 0, duration: 1.2, delay: 0.4, ease: "power2.inOut", overwrite: true });
    wordsIn(s.big, 0.35);
    if (s.small.length) wordsIn(s.small, 0.75, 0.035);
  } else {
    gsap.to(s.photo, { scale: 0, rotate: -12, duration: 0.4, ease: "power2.in", overwrite: true });
    if (s.heart) gsap.to(s.heart, { strokeDashoffset: 1, duration: 0.3, overwrite: true });
    gsap.to([...s.big, ...s.small], { ...HIDDEN, duration: 0.3, ease: "power2.in", overwrite: true });
  }
}

/* ---------- the ASCII scene ---------- */

const cache = {};
let scene = null;

function load(name, onBytes) {
  return (cache[name] ??= download(`scene-${name}.json`, onBytes)
    .then((blob) => blob.text())
    .then((text) => {
      const { cols, rows, fps, ramp, frames } = JSON.parse(text);
      const level = new Uint8Array(128);
      [...ramp].forEach((c, i) => (level[c.charCodeAt(0)] = i));
      const pack = (f) => {
        const out = new Uint8Array(f.length);
        for (let i = 0; i < f.length; i++) out[i] = level[f.charCodeAt(i)];
        return out;
      };
      return { cols, rows, fps, ramp, frames: frames.map(pack) };
    }));
}

// Fetch a file, reporting progress as it arrives.
async function download(url, onBytes = () => {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (!res.body?.getReader) return res.blob();
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    onBytes((got += value.length));
  }
  return new Blob(parts, { type: res.headers.get("content-type") || "" });
}

async function choose() {
  const name = tall.matches ? "tall" : "wide";
  try {
    const next = await load(name);
    if (name !== (tall.matches ? "tall" : "wide")) return;
    scene = next;
    layoutGlyphs();
  } catch (err) {
    delete cache[name];
    console.error(err);
  }
}

function layoutGlyphs() {
  if (scene) glyphs?.layout(scene, line.width * 1.2 * line.k);
  if (calm.matches) render(0);
}

/* ---------- scroll ---------- */

let cleared = false;
const intro = { p: 0.8 }; // the picture starts as the dot, and Start opens it up

function render(seconds) {
  const top = story.getBoundingClientRect().top;
  if (calm.matches) {
    if (scene) glyphs?.draw(scene.frames[0], 0);
    drawTo(storyLine.progress, line.total);
    stops.forEach((s) => setStop(s, true, true));
    return;
  }

  const p = clamp(-opening.getBoundingClientRect().top / (opening.offsetHeight - line.h));

  const shown = Math.max(p, intro.p);

  // The picture. Nothing to draw once it has become the dot.
  if (shown < 0.92) {
    if (scene) glyphs?.draw(scene.frames[Math.floor(seconds * scene.fps) % scene.frames.length], shown);
    cleared = false;
  } else if (!cleared && scene) {
    glyphs?.draw(scene.frames[0], 1);
    cleared = true;
  }
  stage.style.setProperty("--cue", clamp(1 - shown / 0.05).toFixed(3));
  cue.style.pointerEvents = p > 0.03 ? "none" : "";

  // The solid dot takes over, then the way ahead fades in.
  stageLine.anchor.setAttribute("r", line.width * 1.2 * ease(clamp((shown - 0.7) / 0.12)));
  stageLine.track.style.opacity = ease(clamp((p - 0.82) / 0.16));

  // From here the page scrolls again and the line leads the way.
  const live = p >= 1;
  story.classList.toggle("live", live);
  const tip = (line.h / 2 - top) / line.k;
  drawTo(storyLine.progress, live ? lengthAt(tip) : 0);
  stops.forEach((s) => setStop(s, live && tip >= s.y - 1));
}

function layout() {
  layoutLine();
  layoutGlyphs();
}

const cueWords = split($(".cue-text"));
layoutLine();
stops.forEach((s) => setStop(s, false, true));

let lenis = null;
if (!calm.matches) {
  gsap.set(cueWords, HIDDEN);
  lenis = new Lenis({ lerp: 0.09 });
  lenis.stop();
}

gsap.ticker.lagSmoothing(0);
gsap.ticker.add((seconds) => {
  lenis?.raf(seconds * 1000);
  if (!calm.matches) render(seconds);
});

cue.addEventListener("click", (e) => {
  if (!lenis) return;
  e.preventDefault();
  lenis.scrollTo(opening.offsetHeight - line.h + 2, { duration: 3, easing: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) });
});

let size = "";
new ResizeObserver(() => {
  const now = `${stage.clientWidth}x${stage.clientHeight}`;
  if (now !== size) layout();
  size = now;
}).observe(stage);
tall.addEventListener("change", () => ready && choose());
calm.addEventListener("change", () => location.reload());

/* ---------- the song ---------- */

const song = new Audio();
song.loop = true;
song.preload = "auto";
const sound = $(".sound");
let wanted = true; // what the visitor chose, as opposed to a hidden tab

function setSound(on) {
  wanted = on;
  sound.setAttribute("aria-pressed", on);
  if (on) song.play().catch(() => setSound(false));
  else song.pause();
}

sound.addEventListener("click", () => setSound(!wanted));
document.addEventListener("visibilitychange", () => {
  if (!ready || !song.src || !sound.isConnected || sound.hidden) return;
  if (document.hidden) song.pause();
  else if (wanted) song.play().catch(() => {});
});

/* ---------- loader ---------- */

const loader = $(".loader");
const count = $(".loader-count");
const start = $(".start");
let ready = false;

history.scrollRestoration = "manual";
scrollTo(0, 0);

async function preload() {
  const jobs = []; // [weight, share done]
  const track = (weight, run) => {
    const job = [weight, 0];
    jobs.push(job);
    // Sizes are not always known up front, so progress eases toward the end of each file.
    const bytes = (got) => (job[1] = 0.95 * (1 - Math.exp(-got / 1.6e6)));
    return run(bytes).then((v) => ((job[1] = 1), v));
  };
  const all = Promise.all([
    track(6, (bytes) => load(tall.matches ? "tall" : "wide", bytes)),
    track(5, (bytes) => download("song.m4a", bytes).then((blob) => {
      song.src = URL.createObjectURL(blob);
    }).catch(console.error)), // the site still works without its song
    track(1, () => document.fonts.load('800 40px "Barlow Condensed"').catch(() => {})),
    ...[...document.images].map((img) => track(0.6, () => img.decode().catch(() => {}))),
  ]);

  const meter = { v: 0 };
  const total = jobs.reduce((n, [w]) => n + w, 0);
  const paint = () => {
    const goal = jobs.reduce((n, [w, done]) => n + w * done, 0) / total;
    meter.v += (goal - meter.v) * 0.12;
    if (goal > 0.999 && meter.v > 0.99) meter.v = 1;
    $(".loader-line").style.strokeDashoffset = 1 - meter.v;
    count.textContent = `${Math.round(meter.v * 100)}%`;
  };
  gsap.ticker.add(paint);
  try {
    await all;
    await choose();
    await new Promise((done) => {
      const check = () => meter.v === 1 && (gsap.ticker.remove(check), done());
      gsap.ticker.add(check);
    });
    layout(); // the words have their real font now
    ready = true;
    start.onclick = begin;
  } catch (err) {
    console.error(err);
    start.textContent = "Try again";
    start.onclick = () => location.reload();
  }
  gsap.ticker.remove(paint);
  count.hidden = true;
  start.hidden = false;
  gsap.from(start, { opacity: 0, y: 14, filter: "blur(8px)", duration: 0.7, ease: "power3.out", clearProps: "all" });
}

function begin() {
  start.onclick = null;
  if (song.src) {
    sound.hidden = false;
    setSound(true);
    song.volume = 0;
    gsap.to(song, { volume: 1, duration: 2.5, ease: "none" });
  }
  const open = () => {
    loader.remove();
    document.documentElement.classList.remove("locked");
    $("main").inert = false;
    lenis?.start();
  };
  if (calm.matches) return open();
  // The heart closes into the dot, and the dot opens into her.
  const heart = $(".loader-heart").getBoundingClientRect();
  const drop = stage.clientHeight / 2 - (heart.top + heart.height / 2);
  gsap.timeline()
    .to(".loader-foot", { opacity: 0, y: 12, filter: "blur(8px)", duration: 0.4, ease: "power2.in" })
    .to(".loader-line", { fill: "#ff5c86", duration: 0.4 }, 0)
    .to(".loader-heart", { scale: 0.08, y: drop, duration: 0.7, ease: "power3.in", transformOrigin: "50% 50%" }, 0.25)
    .set(loader, { display: "none" })
    .to(intro, { p: 0, duration: 2.6, ease: "power2.inOut" })
    .add(open, "-=0.5")
    .add(() => wordsIn(cueWords), "-=0.5");
}

preload();
