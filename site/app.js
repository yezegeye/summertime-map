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

  // Axis captions in plain words, from the PCA loadings.
  const [ax, ay] = state.data.map.axes;
  const cap = (x, y, anchor, text) => el("svg:text", { class: "axis-caption", x, y, "text-anchor": anchor, text });
  svg.append(cap(m.left, height - 8, "start", "← " + sideWords(ax.loadings, -1).join(", ")));
  svg.append(cap(width - m.right, height - 8, "end", sideWords(ax.loadings, 1).join(", ") + " →"));
  svg.append(cap(m.left, 14, "start", "↑ " + sideWords(ay.loadings, 1, 2).join(", ")));
  svg.append(cap(m.left, height - m.bottom - 8, "start", "↓ " + sideWords(ay.loadings, -1, 2).join(", ")));

  // Points (unknown-era hollow circles first, so coloured marks sit on top).
  const order = [...songs].sort((a, b) => (eraColor(a.era) ? 1 : 0) - (eraColor(b.era) ? 1 : 0));
  const points = el("svg:g");
  for (const s of order) {
    const dim = state.highlight && s.cluster !== state.highlight;
    const g = el("svg:g", {
      class: ["point", dim && "dim", state.colorBy === "era" && !eraColor(s.era) && "unknown", state.selected === s.id && "selected"].filter(Boolean).join(" "),
      transform: `translate(${X(s.x)},${Y(s.y)})`,
      "data-id": s.id,
    });
    g.append(markFor(s, r));
    g.append(el("svg:circle", {
      class: "hit", r: Math.max(12, r * 2), tabindex: "0", role: "button",
      "aria-label": `${performerLine(s)}, ${yearText(s)}, ${clusterById(s.cluster).label}`,
      onmouseenter: (e) => showTooltip(s, e.currentTarget),
      onmouseleave: hideTooltip,
      onfocus: (e) => showTooltip(s, e.currentTarget),
      onblur: hideTooltip,
      onclick: () => select(s.id),
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(s.id); } },
    }));
    points.append(g);
  }
  svg.append(points);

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
}

/* ---------- Tooltip ---------- */

function coverEl(song) {
  if (!song.cover) return el("div", { class: "no-cover", "aria-hidden": "true" });
  return el("img", { src: song.cover, alt: "", loading: "lazy", width: 72, height: 72 });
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
    ),
  );
  tip.hidden = false;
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
function hideTooltip() { $("#tooltip").hidden = true; }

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
  $("#detail").replaceChildren(...[
    el("div", { class: "d-head" },
      s.cover ? el("img", { src: s.cover, alt: `Cover of ${s.album || "the album"}`, width: 96, height: 96 }) : el("div", { class: "no-cover" }),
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
    el("div", { class: "d-actions" }, el("a", { href: s.spotify_url, target: "_blank", rel: "noopener", text: "Listen on Spotify ↗" })),
  ].filter(Boolean));
  drawMap();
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
    const typical = c.typical.map((id) => d.songs.find((s) => s.id === id).performer).slice(0, 3).join(", ");
    const btn = el("button", {
      type: "button", class: "cluster", "aria-pressed": String(state.highlight === c.id),
      onclick: () => { state.highlight = state.highlight === c.id ? null : c.id; drawClusters(); drawMap(); },
    },
      el("div", { class: "c-top" }, swatch({ cluster: c.id, era: null }, 6), el("span", { class: "c-name", text: `Group ${c.id}` })),
      el("p", { class: "c-label", text: c.label + (c.label_is_draft ? "" : "") }),
      el("p", { class: "c-meta" },
        el("span", { text: `${c.size} versions` }),
        el("span", { class: "trust", title: c.verdict }, meter, trustName),
      ),
      el("p", { class: "typical", text: `Most typical: ${typical}` }),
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
    tbody.append(el("tr", { onclick: () => { select(s.id); $("#detail").scrollIntoView({ behavior: "smooth", block: "nearest" }); } },
      el("td", { text: performerLine(s) }),
      el("td", { class: "title-cell", text: s.title, title: s.title }),
      el("td", { text: s.year == null ? "–" : yearText(s) }),
      el("td", { text: `${s.cluster}` }),
      el("td", { class: "num", text: s.features.energy.toFixed(2) }),
      el("td", { class: "num", text: s.features.loudness.toFixed(1) }),
      el("td", { class: "num", text: s.features.valence.toFixed(2) }),
      el("td", { class: "num", text: s.features.danceability.toFixed(2) }),
      el("td", { class: "num", text: Math.round(s.features.tempo) }),
      el("td", { class: "num", text: s.features.acousticness.toFixed(2) }),
    ));
  }
}

/* ---------- Wiring ---------- */

function redraw() { drawLegend(); drawClusters(); drawMap(); }

async function main() {
  const theme = new URLSearchParams(location.search).get("theme");   // ?theme=light|dark
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  const res = await fetch("data.json", { cache: "no-cache" });   // always pick up a fresh export
  state.data = await res.json();
  $("#song-count").textContent = state.data.song_count;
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
  let t;
  new ResizeObserver(() => { clearTimeout(t); t = setTimeout(drawMap, 80); }).observe($("#map"));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);
}

main().catch((err) => {
  $("#map").textContent = "Couldn’t load data.json. Serve this folder over http (e.g. python -m http.server) rather than opening the file directly.";
  console.error(err);
});
