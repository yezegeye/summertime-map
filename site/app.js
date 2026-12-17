"use strict";

/* Summertime Map: draws site/data.json (written by `python -m summertime.export`). */

const ERAS = ["1930s–40s", "1950s", "1960s", "1970s–90s", "2000s+"];
const COMPOSERS = new Set(["george gershwin", "ira gershwin", "dubose heyward"]);

// Words for each end of a feature: [below average, above average].
const WORDS = {
  energy: ["subdued", "energetic"],
  loudness: ["quiet", "loud"],
  valence: ["sombre", "bright"],
  danceability: ["loose rhythm", "steady groove"],
  tempo: ["slower", "faster"],
  acousticness: ["electric", "acoustic"],
  instrumentalness: ["vocal", "instrumental"],
};
const FEATURE_NAMES = {
  danceability: "Danceability", energy: "Energy", valence: "Valence (mood)", tempo: "Tempo",
  loudness: "Loudness", acousticness: "Acousticness", instrumentalness: "Instrumentalness",
  speechiness: "Speechiness", liveness: "Liveness",
};
const TRUST = {           // verdict prefix -> [bars lit out of 3, short name]
  strong: [3, "Strong group"],
  real: [2, "Real but loose"],
  weak: [1, "Weak: a tendency"],
  not: [0, "Not a real group"],
};

const state = { data: null, colorBy: "cluster", highlight: null, selected: null };
const $ = (sel) => document.querySelector(sel);
const SVG = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, ...children) {
  const node = tag.startsWith("svg:") ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.setAttribute("class", v);
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c);
  return node;
}

/* ---------- Colours and shapes ---------- */

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const clusterColor = (id) => css(`--c${((id - 1) % 8) + 1}`);
const eraColor = (era) => (ERAS.includes(era) ? css(`--e${ERAS.indexOf(era) + 1}`) : null);

// One shape per cluster, so identity never depends on colour alone.
function shapePath(i, r) {
  const s = r * 0.9;
  switch (i % 5) {
    case 0: return `M${-r},0a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;   // circle
    case 1: return `M${-s},${-s}h${2 * s}v${2 * s}h${-2 * s}z`;                         // square
    case 2: return `M0,${-r * 1.15}L${r * 1.05},${r * 0.75}L${-r * 1.05},${r * 0.75}z`;   // triangle
    case 3: return `M0,${-r * 1.25}L${r * 1.1},0L0,${r * 1.25}L${-r * 1.1},0z`;          // diamond
    default: return `M0,${r * 1.15}L${r * 1.05},${-r * 0.75}L${-r * 1.05},${-r * 0.75}z`; // down triangle
  }
}

function swatch(song, r = 6) {
  const size = r * 2 + 4;
  const svg = el("svg:svg", { width: size, height: size, viewBox: `${-size / 2} ${-size / 2} ${size} ${size}`, "aria-hidden": "true" });
  svg.append(markFor(song, r));
  return svg;
}

function markFor(song, r) {
  const c = state.colorBy === "cluster" ? clusterColor(song.cluster) : eraColor(song.era);
  const shape = state.colorBy === "cluster" ? song.cluster - 1 : 0;
  const path = el("svg:path", { d: shapePath(shape, r) });
  if (c) path.setAttribute("fill", c);
  else { path.setAttribute("fill", css("--surface")); path.setAttribute("stroke", css("--muted")); path.setAttribute("stroke-width", "1.5"); }
  return path;
}

/* ---------- Text helpers ---------- */

function performerLine(song) {
  const people = song.artists.filter((a) => !COMPOSERS.has(a.toLowerCase()));
  const shown = people.slice(0, 2).join(" & ");
  return people.length > 2 ? `${shown} & others` : shown;
}
function titleLine(song) {
  const t = song.title;
  return /^summertime$/i.test(t.trim()) ? null : t;
}
function yearText(song) {
  if (song.year == null) return "year unknown";
  return song.year_is_draft ? `${song.year} (unverified)` : String(song.year);
}
// Covers come at 500x500 from Deezer and Apple; both CDNs take the size from the URL.
function coverAt(url, px) {
  return url ? url.replace(/\/500x500(?=[-b.])/, `/${px}x${px}`) : url;
}
function clusterById(id) { return state.data.clusters.find((c) => c.id === id); }
function trustOf(verdict) {
  const key = Object.keys(TRUST).find((k) => verdict.startsWith(k));
  return TRUST[key] || [0, verdict];
}
function sideWords(loadings, sign, n = 3) {
  // Features that push a song toward this side of an axis, in plain words.
  return Object.entries(loadings)
    .filter(([f, v]) => WORDS[f] && Math.abs(v) >= 0.25)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, n)
    .map(([f, v]) => WORDS[f][(v * sign) > 0 ? 1 : 0]);
}

/* ---------- Map ---------- */

function drawMap() {
  const host = $("#map");
  host.replaceChildren();
  const { width, height } = host.getBoundingClientRect();
  const m = { top: 28, right: 16, bottom: 30, left: 16 };
  const songs = state.data.songs;
  const xs = songs.map((s) => s.x), ys = songs.map((s) => s.y);
  const pad = 0.6;
  const [x0, x1] = [Math.min(...xs) - pad, Math.max(...xs) + pad];
  const [y0, y1] = [Math.min(...ys) - pad, Math.max(...ys) + pad];
  const X = (v) => m.left + ((v - x0) / (x1 - x0)) * (width - m.left - m.right);
  const Y = (v) => height - m.bottom - ((v - y0) / (y1 - y0)) * (height - m.top - m.bottom);
  const r = width < 500 ? 5 : 6.5;

  const svg = el("svg:svg", { viewBox: `0 0 ${width} ${height}` });
  const grid = el("svg:g", { class: "grid" });
  for (let gx = Math.ceil(x0); gx <= x1; gx++) grid.append(el("svg:line", { x1: X(gx), x2: X(gx), y1: m.top, y2: height - m.bottom }));
  for (let gy = Math.ceil(y0); gy <= y1; gy++) grid.append(el("svg:line", { x1: m.left, x2: width - m.right, y1: Y(gy), y2: Y(gy) }));
  svg.append(grid);
  svg.append(el("svg:line", { class: "zero", x1: X(0), x2: X(0), y1: m.top, y2: height - m.bottom }));
  svg.append(el("svg:line", { class: "zero", x1: m.left, x2: width - m.right, y1: Y(0), y2: Y(0) }));

  // A soft glow under each group, centred on its members and sized by their spread.
  if (state.colorBy === "cluster") {
    const defs = el("svg:defs");
    const halos = el("svg:g");
    for (const c of state.data.clusters) {
      const members = songs.filter((s) => s.cluster === c.id);
      const px = members.map((s) => X(s.x)), py = members.map((s) => Y(s.y));
      const mean = (a) => a.reduce((t, v) => t + v, 0) / a.length;
      const sd = (a, mu) => Math.sqrt(mean(a.map((v) => (v - mu) ** 2)));
      const cx = mean(px), cy = mean(py);
      const gid = `halo-${c.id}`;
      defs.append(el("svg:radialGradient", { id: gid },
        el("svg:stop", { offset: "0%", "stop-color": clusterColor(c.id), "stop-opacity": "0.26" }),
        el("svg:stop", { offset: "60%", "stop-color": clusterColor(c.id), "stop-opacity": "0.08" }),
        el("svg:stop", { offset: "100%", "stop-color": clusterColor(c.id), "stop-opacity": "0" })));
      halos.append(el("svg:ellipse", {
        class: "halo" + (state.highlight && state.highlight !== c.id ? " dim" : ""),
        cx, cy, rx: sd(px, cx) * 2.4 + 20, ry: sd(py, cy) * 2.4 + 20, fill: `url(#${gid})`,
      }));
    }
    svg.append(defs, halos);
  }

  // Axis captions in plain words, from the PCA loadings.
  const [ax, ay] = state.data.map.axes;
  const cap = (x, y, anchor, text) => el("svg:text", { class: "axis-caption", x, y, "text-anchor": anchor, text });
  const nx = width < 500 ? 2 : 3;   // fewer words when the two bottom captions would collide
  svg.append(cap(m.left, height - 8, "start", "← " + sideWords(ax.loadings, -1, nx).join(", ")));
  svg.append(cap(width - m.right, height - 8, "end", sideWords(ax.loadings, 1, nx).join(", ") + " →"));
  svg.append(cap(m.left, 14, "start", "↑ " + sideWords(ay.loadings, 1, 2).join(", ")));
  svg.append(cap(m.left, height - m.bottom - 8, "start", "↓ " + sideWords(ay.loadings, -1, 2).join(", ")));

  // Points (unknown-era hollow circles first, so coloured marks sit on top).
  const order = [...songs].sort((a, b) => (eraColor(a.era) ? 1 : 0) - (eraColor(b.era) ? 1 : 0));
  const points = el("svg:g");
  const enter = !state.entered;   // points pop in, left to right, on the first draw only
  for (const s of order) {
    const dim = state.highlight && s.cluster !== state.highlight;
    const g = el("svg:g", {
      class: ["point", enter && "enter", dim && "dim", state.colorBy === "era" && !eraColor(s.era) && "unknown", state.selected === s.id && "selected"].filter(Boolean).join(" "),
      transform: `translate(${X(s.x)},${Y(s.y)})`,
      style: enter ? `--d:${Math.round(((X(s.x) - m.left) / width) * 900)}ms` : null,
      "data-id": s.id,
      "data-r": r,
    });
    g.append(markFor(s, r));
    if (state.selected === s.id) g.append(el("svg:circle", { class: "ring", r: r * 2.4 }));
    g.append(el("svg:circle", {
      class: "hit", r: Math.max(12, r * 2), tabindex: "0", role: "button",
      "aria-label": `${performerLine(s)}, ${yearText(s)}, ${clusterById(s.cluster).label}`,
      onmouseenter: (e) => { showTooltip(s, e.currentTarget); hoverStart(s); },
      onmouseleave: () => { hideTooltip(); hoverEnd(s); },
      onfocus: (e) => { showTooltip(s, e.currentTarget); hoverStart(s); },
      onblur: () => { hideTooltip(); hoverEnd(s); },
      onclick: () => pick(s),
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(s); } },
    }));
    points.append(g);
  }
  // The selected point goes last so its ring sits above its neighbours.
  const sel = points.querySelector(".point.selected");
  if (sel) points.append(sel);
  svg.append(points);
  state.entered = true;

  // Selective labels: the outermost versions whose label doesn't collide with another.
  const labels = el("svg:g");
  const placed = [];
  const maxLabels = width < 500 ? 6 : 12;
  const byReach = [...songs].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
  for (const s of byReach) {
    if (placed.length >= maxLabels) break;
    const name = s.performer.replace(/^The /, "");
    const w = name.length * 7, h = 13;
    let px = X(s.x) + r + 4;
    let anchor = "start";
    if (px + w > width - m.right) { px = X(s.x) - r - 4; anchor = "end"; }
    const box = anchor === "start" ? [px, px + w, Y(s.y) - h, Y(s.y)] : [px - w, px, Y(s.y) - h, Y(s.y)];
    if (placed.some((b) => box[0] < b[1] && b[0] < box[1] && box[2] < b[3] && b[2] < box[3])) continue;
    placed.push(box);
    const dim = state.highlight && s.cluster !== state.highlight;
    labels.append(el("svg:text", { class: "label" + (dim ? " dim" : ""), x: px, y: Y(s.y) - 4, "text-anchor": anchor, text: name }));
  }
  svg.append(labels);
  host.append(svg);
  updateAudioUI();
}

/* ---------- Tooltip ---------- */

function coverEl(song) {
  if (!song.cover) return el("div", { class: "no-cover", "aria-hidden": "true" });
  return el("img", { src: coverAt(song.cover, 250), alt: "", loading: "lazy", width: 76, height: 76 });
}

function showTooltip(song, target) {
  const tip = $("#tooltip");
  const c = clusterById(song.cluster);
  tip.replaceChildren(
    coverEl(song),
    el("div", {},
      el("div", { class: "t-name", text: performerLine(song) }),
      titleLine(song) && el("div", { class: "t-meta", text: titleLine(song) }),
      el("div", { class: "t-meta", text: [yearText(song), song.album].filter(Boolean).join(" · ") }),
      el("div", { class: "t-group" }, swatch({ ...song }, 5), `Group ${c.id}: ${c.label}`),
      el("div", { class: "t-audio", "data-song": song.id },
        el("span", { class: "t-audio-text" }),
        el("span", { class: "progress", "aria-hidden": "true" }, el("span"))),
    ),
  );
  state.tipSong = song;
  tip.hidden = false;
  updateAudioUI();
  const card = $(".map-card").getBoundingClientRect();
  const pt = target.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let left = pt.left - card.left + pt.width / 2 + 14;
  let top = pt.top - card.top - th - 8;
  if (left + tw > card.width - 8) left = pt.left - card.left - tw - 6;
  if (left < 8) left = 8;
  if (top < 8) top = pt.top - card.top + pt.height + 8;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
function hideTooltip() { $("#tooltip").hidden = true; state.tipSong = null; }

/* ---------- Audio previews ---------- */

// Previews are 30-second clips from Deezer (or iTunes). Their links expire within hours, so
// data.json stores only the track id and the page asks for a fresh link when it needs one.
// Deezer's API sends no CORS headers, so it is called as JSONP; iTunes allows fetch.

const HOVER_DELAY = 700;          // ms of resting on a point before it plays
const LINK_TTL = 20 * 60e3;       // re-ask for a link after this long
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

const player = {
  audio: new Audio(),
  soundOn: false,
  songId: null,        // the song playing, loading or about to play
  status: "idle",      // idle | pending | loading | playing | error
  mode: null,          // "hover" stops when the pointer leaves; "pinned" keeps playing
  token: 0,            // bumps on every play/stop so stale async work is ignored
  fadeId: 0,
  timer: null,
  links: new Map(),    // song id -> { at, promise }
};
player.audio.preload = "none";

let jsonpSeq = 0;
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = `__summertimeJsonp${++jsonpSeq}`;
    const script = document.createElement("script");
    const done = () => { window[cb] = () => {}; script.remove(); clearTimeout(timeout); };
    const timeout = setTimeout(() => { done(); reject(new Error("timed out")); }, 8000);
    window[cb] = (data) => { done(); resolve(data); };
    script.onerror = () => { done(); reject(new Error("network error")); };
    script.src = `${url}?output=jsonp&callback=${cb}`;
    document.head.append(script);
  });
}

function previewLink(song) {
  const p = song.preview;
  if (!p) return Promise.reject(new Error("no preview"));
  const hit = player.links.get(song.id);
  if (hit && Date.now() - hit.at < LINK_TTL) return hit.promise;
  const id = encodeURIComponent(p.id);
  const promise = (p.source === "deezer"
    ? jsonp(`https://api.deezer.com/track/${id}`).then((d) => d.preview)
    : fetch(`https://itunes.apple.com/lookup?id=${id}`).then((r) => r.json()).then((d) => d.results?.[0]?.previewUrl)
  ).then((url) => {
    if (!url) throw new Error("no preview");
    return url;
  });
  promise.catch(() => player.links.delete(song.id));
  player.links.set(song.id, { at: Date.now(), promise });
  return promise;
}

function fadeTo(volume, ms) {
  // A timer rather than requestAnimationFrame, which stalls in background tabs and would
  // leave a "stopped" preview playing.
  const a = player.audio, from = a.volume, t0 = performance.now(), id = ++player.fadeId;
  return new Promise((resolve) => {
    const step = () => {
      if (id !== player.fadeId) return resolve(false);
      const k = Math.min(1, (performance.now() - t0) / ms);
      a.volume = from + (volume - from) * k;
      if (k < 1) setTimeout(step, 16); else resolve(true);
    };
    step();
  });
}

function setPlayer(fields) { Object.assign(player, fields); updateAudioUI(); }

async function playSong(song, mode) {
  clearTimeout(player.timer);
  if (phrase.playing) stopPhrase();
  const token = ++player.token;
  setPlayer({ songId: song.id, status: "loading", mode });
  try {
    const url = await previewLink(song);
    if (token !== player.token) return;
    const a = player.audio;
    a.src = url;
    a.volume = 0;
    await a.play();
    if (token !== player.token) return;
    setPlayer({ status: "playing" });
    fadeTo(1, 400);
  } catch (err) {
    if (token !== player.token) return;
    player.links.delete(song.id);   // the link may have expired; ask again next time
    setPlayer({ status: err.name === "NotAllowedError" ? "idle" : "error" });
    if (err.name !== "NotAllowedError") console.warn("Preview failed:", err);
  }
}

async function stopSong() {
  clearTimeout(player.timer);
  const token = ++player.token;
  const wasPlaying = player.status === "playing";
  setPlayer({ songId: null, status: "idle", mode: null });
  if (wasPlaying) await fadeTo(0, 250);
  if (token === player.token) player.audio.pause();
}

// Pointer or keyboard focus arrives on a song.
function hoverStart(song) {
  if (!player.soundOn) return;
  if (player.songId === song.id && player.status !== "error") return;   // already on it
  clearTimeout(player.timer);
  previewLink(song).catch(() => {});                                       // fetch the link meanwhile
  if (player.mode !== "pinned") {
    ++player.token;
    if (player.status === "playing") fadeTo(0, 250).then((done) => done && player.audio.pause());
    setPlayer({ songId: song.id, status: "pending", mode: "hover" });
  }
  player.timer = setTimeout(() => playSong(song, "hover"), HOVER_DELAY);
}
function hoverEnd(song) {
  clearTimeout(player.timer);
  if (player.mode === "hover" && player.songId === song.id) stopSong();
  else if (player.mode === "pinned") updateAudioUI();
}

// A click on a song: keep it playing after the pointer leaves (sound on only).
function pinSong(song) {
  if (!player.soundOn) return;
  if (player.songId === song.id && (player.status === "playing" || player.status === "loading")) {
    setPlayer({ mode: "pinned" });
  } else {
    playSong(song, "pinned");
  }
}

function toggleSound() {
  const on = !player.soundOn;
  player.soundOn = on;
  if (on) {
    // Unlock audio while we still have the click (needed on iOS).
    const a = player.audio;
    a.src = SILENT;
    a.play().catch(() => {});
  } else {
    stopSong();
  }
  updateAudioUI();
}

const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor"/>';
const SOUND_ON = SPEAKER + '<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const SOUND_OFF = SPEAKER + '<path d="m16 9 6 6M22 9l-6 6"/></svg>';

function audioStatusText(song) {
  if (!song.preview) return "No preview for this version";
  if (player.songId !== song.id) return player.soundOn ? "Rest here a moment to listen" : "Turn sound on to hear it";
  return {
    pending: "Listening in a moment…",
    loading: "Loading preview…",
    playing: player.mode === "pinned" ? "Playing · Esc to stop" : "Playing preview",
    error: "Couldn’t load the preview",
    idle: player.soundOn ? "Rest here a moment to listen" : "Turn sound on to hear it",
  }[player.status];
}

// Reflect the player in every place that shows it. Cheap enough to call on each change.
function updateAudioUI() {
  const btn = $("#sound-toggle");
  if (btn) {
    btn.setAttribute("aria-pressed", String(player.soundOn));
    btn.querySelector(".icon").innerHTML = player.soundOn ? SOUND_ON : SOUND_OFF;   // fixed markup
    btn.querySelector(".text").textContent = player.soundOn ? "Sound on" : "Sound off";
  }
  document.querySelectorAll(".map .charge, .map .ripple, .wall .eq").forEach((n) => n.remove());
  document.querySelectorAll("[data-id].pending, [data-id].playing").forEach((n) => n.classList.remove("pending", "playing"));
  if (player.songId) {
    const live = player.status === "playing" || player.status === "loading";
    document.querySelectorAll(`[data-id="${CSS.escape(player.songId)}"]`).forEach((n) => {
      if (player.status === "pending") n.classList.add("pending");
      if (live) n.classList.add("playing");
      if (n.classList.contains("point")) {
        const r = Number(n.dataset.r);
        if (player.status === "pending") n.append(el("svg:circle", { class: "charge", pathLength: 100, r: r * 2.6, style: `--dur:${HOVER_DELAY}ms` }));
        if (live) n.append(el("svg:circle", { class: "ripple", r: r * 2 }), el("svg:circle", { class: "ripple late", r: r * 2 }));
      } else if (live && n.closest(".wall")) {
        n.append(el("span", { class: "eq", "aria-hidden": "true" }, el("i"), el("i"), el("i")));
      }
    });
  }
  const tip = $("#tooltip");
  const tipStatus = tip.querySelector(".t-audio-text");
  if (!tip.hidden && tipStatus && state.tipSong) {
    tipStatus.textContent = audioStatusText(state.tipSong);
    tip.querySelector(".t-audio").dataset.state = player.songId === state.tipSong.id ? player.status : "idle";
  }
  const play = $("#d-play");
  if (play) {
    const mine = player.songId === state.selected;
    const busy = mine && (player.status === "playing" || player.status === "loading");
    play.setAttribute("aria-pressed", String(busy));
    play.querySelector(".text").textContent =
      !mine ? "Play preview" : { loading: "Loading…", playing: "Stop preview", error: "Try again" }[player.status] || "Play preview";
    play.querySelector(".icon").replaceChildren(busy ? stopIcon() : playIcon());
    $("#d-progress").hidden = !busy;
  }
  updateProgress();
}

function updateProgress() {
  const a = player.audio;
  const p = player.status === "playing" && a.duration ? (a.currentTime / a.duration) * 100 : 0;
  document.querySelectorAll(".progress > span").forEach((bar) => {
    const owner = bar.closest("[data-song]")?.dataset.song;
    bar.style.width = owner === player.songId ? `${p}%` : "0%";
  });
}

player.audio.addEventListener("timeupdate", updateProgress);
player.audio.addEventListener("ended", () => {
  if (player.audio.src.startsWith("data:")) return;   // the silent unlock clip
  setPlayer({ songId: null, status: "idle", mode: null });
});

function stopIcon() {
  return el("svg:svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, el("svg:rect", { x: 3.5, y: 3.5, width: 9, height: 9, fill: "currentColor" }));
}

/* ---------- Detail card ---------- */

function select(id) {
  const s = state.data.songs.find((x) => x.id === id);
  if (!s) return;
  state.selected = id;
  history.replaceState(null, "", `#${id}`);   // shareable link to this version
  const c = clusterById(s.cluster);
  const used = state.data.features_used;
  const bars = el("div", { class: "bars" });
  const maxZ = 3;
  for (const f of used) {
    const z = s.z[f];
    const w = Math.min(Math.abs(z), maxZ) / maxZ * 50;
    const raw = s.features[f];
    const rawText = f === "tempo" ? `${Math.round(raw)} bpm` : f === "loudness" ? `${raw.toFixed(1)} dB` : raw.toFixed(2);
    bars.append(
      el("span", { class: "b-name", text: FEATURE_NAMES[f] || f }),
      el("span", { class: "b-track", title: `${z >= 0 ? "+" : ""}${z.toFixed(1)} SD from the average version` },
        el("span", { class: "b-fill", style: `background:${clusterColor(s.cluster)};${z >= 0 ? `left:50%;width:${w}%` : `right:50%;width:${w}%`}` })),
      el("span", { class: "b-val", text: rawText }),
    );
  }
  $("#detail").style.setProperty("--accent", clusterColor(s.cluster));
  $("#detail").replaceChildren(...[
    el("div", { class: "d-head" },
      s.cover ? el("img", { class: "d-cover", src: coverAt(s.cover, 250), alt: `Cover of ${s.album || "the album"}`, width: 112, height: 112 }) : el("div", { class: "no-cover" }),
      el("div", {},
        el("div", { class: "d-name", text: performerLine(s) }),
        titleLine(s) && el("div", { class: "d-meta", text: titleLine(s) }),
        el("div", { class: "d-meta", text: [yearText(s), s.album].filter(Boolean).join(" · ") }),
        el("div", { class: "d-group" }, swatch(s, 5), `Group ${c.id}: ${c.label}`),
      ),
    ),
    bars,
    el("p", { class: "bars-caption", text: "Bars: below or above the average version (centre line)." }),
    s.notes && el("p", { class: "d-notes", text: s.notes }),
    el("div", { class: "d-actions", "data-song": s.id },
      s.preview && el("button", {
        type: "button", id: "d-play", class: "listen", "aria-pressed": "false",
        onclick: () => {
          const busy = player.songId === s.id && (player.status === "playing" || player.status === "loading");
          if (busy) stopSong(); else playSong(s, "pinned");
        },
      }, el("span", { class: "icon" }), el("span", { class: "text" })),
      el("a", { class: "listen ghost", href: s.spotify_url, target: "_blank", rel: "noopener" }, "Spotify ↗"),
      el("span", { id: "d-progress", class: "progress", hidden: true, "aria-hidden": "true" }, el("span"))),
  ].filter(Boolean));
  const refocus = document.activeElement?.classList?.contains("hit");
  drawMap();
  if (refocus) $(`.point[data-id="${CSS.escape(id)}"] .hit`)?.focus();
}

// A click (or Enter) on a song: open it, and with sound on, keep it playing.
// Whatever else was playing stops: with sound on the new song replaces it, with sound off
// (a preview started from the version card's button) it just stops.
function pick(song) {
  if (player.songId && player.songId !== song.id && !player.soundOn) stopSong();
  select(song.id);
  pinSong(song);
}

/* ---------- Legend, clusters, text, table ---------- */

function drawLegend() {
  const ul = $("#legend");
  ul.replaceChildren();
  if (state.colorBy === "cluster") {
    for (const c of state.data.clusters) ul.append(el("li", {}, swatch({ cluster: c.id, era: null }, 5), `Group ${c.id}`));
  } else {
    for (const era of ERAS) ul.append(el("li", {}, swatch({ cluster: 1, era }, 5), era));
    ul.append(el("li", {}, swatch({ cluster: 1, era: "unknown" }, 5), "year unknown"));
  }
}

function drawClusters() {
  const d = state.data;
  $("#cluster-note").textContent =
    `K-Means found ${d.clusters.length} groups. ` + d.clustering.note + " Click a group to highlight it.";
  const ol = $("#clusters");
  ol.replaceChildren();
  for (const c of d.clusters) {
    const [lit, trustName] = trustOf(c.verdict);
    const meter = el("span", { class: "trust-meter", "aria-hidden": "true" }, [0, 1, 2].map((i) => el("i", { class: i < lit ? "on" : null })));
    const typicalSongs = c.typical.map((id) => d.songs.find((s) => s.id === id)).filter(Boolean);
    const typical = typicalSongs.slice(0, 3).map((s) => s.performer).join(", ");
    const btn = el("button", {
      type: "button", class: "cluster", "aria-pressed": String(state.highlight === c.id),
      style: `--accent:${clusterColor(c.id)}`,
      onclick: () => { state.highlight = state.highlight === c.id ? null : c.id; drawClusters(); drawMap(); },
    },
      el("div", { class: "c-top" },
        swatch({ cluster: c.id, era: null }, 6),
        el("span", { class: "c-name", text: `Group ${c.id}` }),
        el("span", { class: "c-size", text: `${c.size} versions` })),
      el("p", { class: "c-label", text: c.label }),
      el("p", { class: "c-meta" },
        el("span", { class: "trust", title: c.verdict }, meter, trustName),
      ),
      el("p", { class: "typical" },
        el("span", { class: "thumbs", "aria-hidden": "true" },
          typicalSongs.filter((s) => s.cover).map((s) => el("img", { src: coverAt(s.cover, 120), alt: "", loading: "lazy" }))),
        el("span", { text: `Most typical: ${typical}` })),
    );
    ol.append(el("li", {}, btn));
  }
}

function drawHow() {
  const d = state.data;
  const [ax, ay] = d.map.axes;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const era = d.clustering.era_test;
  const sections = [
    ["What’s measured",
      `For each version, a 30-second preview is analysed for ${d.features_used.join(", ")}. ` +
      "These are estimates from a short clip, so a preview that catches an intro or a solo can misrepresent the whole performance."],
    ["The map",
      `PCA squeezes those features into two directions. Left–right (${pct(ax.share_of_variation)} of the differences between versions) runs from ` +
      `${sideWords(ax.loadings, -1).join(", ")} to ${sideWords(ax.loadings, 1).join(", ")}. Up–down (${pct(ay.share_of_variation)}) is mostly tempo, ` +
      "which is the least reliable measurement from a short clip."],
    ["The groups",
      `K-Means grouped the versions without being told anything about them. The number of groups was chosen by checking which groupings beat random, group-free data and survive leaving songs out. ${d.clustering.note}`],
    ["Do groups follow era?",
      era.follows_era
        ? `Yes: among the ${era.songs_with_year} versions with a known year, the groups line up with era (p = ${era.p_value.toFixed(2)}).`
        : `No: among the ${era.songs_with_year} versions with a known year, there’s no evidence the groups follow era (p = ${era.p_value.toFixed(2)}). Each way of playing the song spans the decades.`],
  ];
  $("#how").replaceChildren(...sections.map(([h, p]) => el("div", {}, el("h3", { text: h }), el("p", { text: p }))));
  $("#map-foot").textContent = "Distances reflect only the measured features. Years marked “unverified” are drafts.";
}

function drawTable() {
  const tbody = $("#song-table tbody");
  tbody.replaceChildren();
  const rows = [...state.data.songs].sort((a, b) => a.cluster - b.cluster || a.x - b.x);
  for (const s of rows) {
    tbody.append(el("tr", { onclick: () => { pick(s); $("#detail").scrollIntoView({ behavior: "smooth", block: "nearest" }); } },
      el("td", { text: performerLine(s) }),
      el("td", { class: "title-cell", text: s.title, title: s.title }),
      el("td", { text: s.year == null ? "–" : yearText(s) }),
      el("td", { class: "group-cell" }, swatch({ cluster: s.cluster, era: null }, 4), `${s.cluster}`),
      el("td", { class: "num", text: s.features.energy.toFixed(2) }),
      el("td", { class: "num", text: s.features.loudness.toFixed(1) }),
      el("td", { class: "num", text: s.features.valence.toFixed(2) }),
      el("td", { class: "num", text: s.features.danceability.toFixed(2) }),
      el("td", { class: "num", text: Math.round(s.features.tempo) }),
      el("td", { class: "num", text: s.features.acousticness.toFixed(2) }),
    ));
  }
}

/* ---------- Hero: the melody motif ---------- */

// The opening phrase, engraved on a treble staff and playable. Pitch is given as a diatonic
// step above E4 (the bottom staff line), so the lines sit on steps 0, 2, 4, 6 and 8.
// Notes are from memory (A minor); the rhythm is approximate.
const PHRASE = [
  // [step, beats, frequency in Hz, syllable]
  [7, 1, 659.25, "sum"], [5, 1, 523.25, "mer"], [7, 4, 659.25, "time"],
  [6, 0.5, 587.33], [5, 0.5, 523.25], [6, 1, 587.33], [7, 0.5, 659.25], [5, 0.5, 523.25],
  [3, 1, 440.0], [0, 3, 329.63],
];
const BEAMED = [[3, 4], [6, 7]];   // pairs of eighth notes joined by a beam
const BEAT_SECONDS = 0.6;

function drawMotif() {
  const sp = 12, half = sp / 2, top = 20, clefW = 46;
  const bottom = top + 4 * sp;                       // y of the bottom line (E4)
  const y = (st) => bottom - st * half;
  const stemLen = 3.5 * sp;
  // Space each note by a mild function of its length, as engravers do.
  const xs = [];
  let x = clefW + 14;
  for (const [, beats] of PHRASE) { xs.push(x); x += 26 + 30 * Math.sqrt(beats); }
  const width = x, height = bottom + 52;

  const svg = el("svg:svg", { viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" });
  for (const st of [0, 2, 4, 6, 8]) svg.append(el("svg:line", { class: "staff", x1: 0, x2: width, y1: y(st), y2: y(st) }));
  svg.append(el("svg:text", { class: "clef", x: 0, y: y(0) + 20, text: "\u{1D11E}" }));

  // Stems point down from the middle line (B4) up, and up below it.
  const stemDown = (st) => st >= 4;
  const stemEnd = PHRASE.map(([st, beats]) => (beats >= 4 ? null : stemDown(st) ? y(st) + stemLen : y(st) - stemLen));
  for (const [i, j] of BEAMED) {           // beamed notes share one (flat) stem end
    const end = stemDown(PHRASE[i][0]) ? Math.max(stemEnd[i], stemEnd[j]) : Math.min(stemEnd[i], stemEnd[j]);
    stemEnd[i] = stemEnd[j] = end;
  }
  const stemX = (i) => xs[i] + (stemDown(PHRASE[i][0]) ? -6.2 : 6.2);

  let t = 0;
  PHRASE.forEach(([st, beats, , label], i) => {
    const g = el("svg:g", { class: "note", "data-i": i, style: `--t:${t}` });
    const hollow = beats >= 2;
    g.append(el("svg:ellipse", {
      class: hollow ? "head hollow" : "head", cx: xs[i], cy: y(st), rx: 6.6, ry: 4.6,   // tilt is in CSS
    }));
    if (stemEnd[i] != null) g.append(el("svg:line", { class: "stem", x1: stemX(i), x2: stemX(i), y1: y(st), y2: stemEnd[i] }));
    if (beats === 3) g.append(el("svg:circle", { class: "dot", cx: xs[i] + 13, cy: y(st % 2 ? st : st + 1), r: 2 }));
    if (label) g.append(el("svg:text", { class: "syllable", x: xs[i], y: height - 6, "text-anchor": "middle", text: label }));
    svg.append(g);
    t += beats;
  });
  for (const [i, j] of BEAMED) {
    const down = stemDown(PHRASE[i][0]), e = stemEnd[i], th = 5 * (down ? -1 : 1);
    svg.append(el("svg:polygon", { class: "beam", points: `${stemX(i) - 0.7},${e} ${stemX(j) + 0.7},${e} ${stemX(j) + 0.7},${e + th} ${stemX(i) - 0.7},${e + th}` }));
  }
  $("#motif").replaceChildren(svg);
}

// A soft, slightly electric-piano voice: a sine with a quiet octave above, quick attack, long decay.
const phrase = { ctx: null, master: null, timers: [], playing: false };

function phraseVoice(ctx, out, freq, at, seconds) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(1, at + 0.015);
  env.gain.exponentialRampToValueAtTime(0.35, at + 0.35);
  env.gain.setValueAtTime(0.35, at + Math.max(0.36, seconds - 0.05));
  env.gain.exponentialRampToValueAtTime(0.0001, at + seconds + 0.45);
  env.connect(out);
  const partials = [[1, "sine", 1], [2, "triangle", 0.12], [3, "sine", 0.04]];
  for (const [mult, type, level] of partials) {
    const o = ctx.createOscillator(), lv = ctx.createGain();
    o.type = type; o.frequency.value = freq * mult; lv.gain.value = level;
    o.connect(lv).connect(env);
    o.start(at); o.stop(at + seconds + 0.5);
  }
}

function lightNote(i) {
  document.querySelectorAll("#motif .note").forEach((n) => n.classList.toggle("on", Number(n.dataset.i) === i));
}

function playPhrase() {
  if (phrase.playing) { stopPhrase(); return; }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (player.songId) stopSong();                   // one sound at a time
  phrase.ctx ||= new Ctx();
  const ctx = phrase.ctx;
  ctx.resume();
  const master = ctx.createGain();
  master.gain.value = 0.2;
  master.connect(ctx.destination);
  phrase.master = master;
  const start = ctx.currentTime + 0.06;
  let at = start;
  PHRASE.forEach(([, beats, freq], i) => {
    const seconds = beats * BEAT_SECONDS;
    phraseVoice(ctx, master, freq, at, seconds);
    phrase.timers.push(setTimeout(() => lightNote(i), (at - ctx.currentTime) * 1000));
    at += seconds;
  });
  phrase.timers.push(setTimeout(() => stopPhrase(true), (at - ctx.currentTime + 0.6) * 1000));
  phrase.playing = true;
  $("#motif").setAttribute("aria-pressed", "true");
}

function stopPhrase(finished = false) {
  phrase.timers.forEach(clearTimeout);
  phrase.timers = [];
  if (phrase.master && !finished) {
    const m = phrase.master, now = phrase.ctx.currentTime;
    m.gain.setValueAtTime(m.gain.value, now);
    m.gain.linearRampToValueAtTime(0, now + 0.12);
    setTimeout(() => m.disconnect(), 200);
  }
  phrase.master = null;
  phrase.playing = false;
  lightNote(-1);
  $("#motif").setAttribute("aria-pressed", "false");
}

/* ---------- Hero: stats and cover wall ---------- */

function playIcon() {
  return el("svg:svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, el("svg:path", { d: "M4 2.5v11l9-5.5z", fill: "currentColor" }));
}

function drawStats() {
  const d = state.data;
  const years = d.songs.map((s) => s.year).filter((y) => y != null);
  const items = [
    [d.song_count, "versions"],
    [d.clusters.length, d.clusters.length === 1 ? "group" : "groups"],
    years.length ? [`${Math.min(...years)}–${Math.max(...years)}`, `years spanned (${years.length} dated)`] : null,
    [d.features_used.length, "audio features"],
  ].filter(Boolean);
  $("#stats").replaceChildren(...items.map(([v, k]) => el("div", {}, el("dt", { text: k }), el("dd", { text: String(v) }))));
}

// Duotone inks per group: [shadow, mid, highlight]. Built into SVG filters so the covers are
// printed in the group's colour; hovering one shows its true colours.
const DUOTONES = { 1: ["#3b0a22", "#a3245c", "#fdeaf1"], 2: ["#5c3d00", "#f0b429", "#fff8e6"] };

function duotoneFilters() {
  const hex = (h) => [1, 3, 5].map((k) => (parseInt(h.slice(k, k + 2), 16) / 255).toFixed(3));
  const svg = el("svg:svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" });
  for (const [id, stops] of Object.entries(DUOTONES)) {
    const ch = stops.map(hex);
    svg.append(el("svg:filter", { id: `duo-${id}`, "color-interpolation-filters": "sRGB" },
      el("svg:feColorMatrix", { type: "matrix", values: "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0" }),
      el("svg:feComponentTransfer", {},
        ["R", "G", "B"].map((c, k) => el(`svg:feFunc${c}`, { type: "table", tableValues: ch.map((v) => v[k]).join(" ") })))));
  }
  document.body.append(svg);
}

function drawWall() {
  // Every cover, grouped (subdued first) and ordered along the map's left–right axis within each group.
  const songs = [...state.data.songs].filter((s) => s.cover).sort((a, b) => a.cluster - b.cluster || a.x - b.x);
  $("#wall").replaceChildren(...songs.map((s) => el("button", {
    type: "button", "data-id": s.id,
    style: `--accent:${clusterColor(s.cluster)};${DUOTONES[s.cluster] ? `--duo:url(#duo-${s.cluster})` : ""}`,
    title: `${performerLine(s)} · ${yearText(s)}`,
    "aria-label": `Open ${performerLine(s)}, ${yearText(s)}, group ${s.cluster}`,
    onmouseenter: () => hoverStart(s), onmouseleave: () => hoverEnd(s),
    onfocus: () => hoverStart(s), onblur: () => hoverEnd(s),
    onclick: () => { pick(s); $(".map-card").scrollIntoView({ behavior: "smooth", block: "start" }); },
  }, el("img", { src: coverAt(s.cover, 120), alt: "", loading: "lazy", width: 60, height: 60 }))));
  const [g1, g2] = state.data.clusters;
  $("#wall-caption").textContent = g2
    ? `Every cover, printed in its group’s colour: raspberry for group 1 (${g1.size}, ${g1.label}), lemon for group 2 (${g2.size}, ${g2.label}). Hover one for its true colours; with the sound on, rest on it to hear it.`
    : "Every cover. Hover one for its true colours; with the sound on, rest on it to hear it.";
}

/* ---------- Wiring ---------- */

function redraw() { drawLegend(); drawClusters(); drawMap(); }

async function main() {
  const res = await fetch("data.json", { cache: "no-cache" });   // always pick up a fresh export
  state.data = await res.json();
  $("#song-count").textContent = state.data.song_count;
  drawStats();
  drawMotif();
  $("#motif").addEventListener("click", playPhrase);
  duotoneFilters();
  drawWall();
  $("#sound-toggle").addEventListener("click", toggleSound);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && player.songId) stopSong(); });
  document.querySelectorAll("[data-color-by]").forEach((b) =>
    b.addEventListener("click", () => {
      state.colorBy = b.dataset.colorBy;
      document.querySelectorAll("[data-color-by]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      redraw();
    }));
  drawHow();
  drawTable();
  redraw();
  if (location.hash.length > 1) select(location.hash.slice(1));
  // Redraw only when the map's size really changes (the observer also fires once on start,
  // which would cut the opening animation short).
  let t, lastSize = `${$("#map").clientWidth}x${$("#map").clientHeight}`;
  new ResizeObserver(() => {
    const size = `${$("#map").clientWidth}x${$("#map").clientHeight}`;
    if (size === lastSize) return;
    lastSize = size;
    clearTimeout(t); t = setTimeout(drawMap, 80);
  }).observe($("#map"));
}

main().catch((err) => {
  $("#map").textContent = "Couldn’t load data.json. Serve this folder over http (e.g. python -m http.server) rather than opening the file directly.";
  console.error(err);
});
