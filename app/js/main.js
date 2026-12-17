import { loadManifest, loadSummary, loadSubject, erdAt, psdAt } from "./data.js";
import { drawTopo, headOutlinePath, divCss } from "./topo.js";
import { el, scale, lineChart } from "./charts.js";

const $ = (s) => document.querySelector(s);
const TASKS = {
  lr: { name: "Left vs right hand", a: "Left hand", b: "Right hand", contrast: "right-hand minus left-hand imagery" },
  hf: { name: "Hands vs feet", a: "Both fists", b: "Both feet", contrast: "feet minus fists imagery" },
};
const MOTOR = /^(FC|C|CP)[0-9z]+$/;
const VISUAL = /^(O|PO|Iz)/;
const pct = (v, d = 0) => (100 * v).toFixed(d);

const S = {
  subj: null, task: "lr", chans: new Set(), layer: "erd", band: 0, tbin: 10, popTask: "lr",
  label: "Full 64-channel cap", full: {}, evalId: 0, last: null, traceCh: null,
};
let M, SUM, worker;

// ---------- cap drawing ----------
function drawHeadOutline(svg, { stroke = "var(--ink)", w = 0.012 } = {}) {
  const g = el("g", { fill: "none", stroke, "stroke-width": w, "stroke-linejoin": "round" }, svg);
  el("circle", { cx: 0, cy: 0, r: 1.0 }, g);
  const o = headOutlinePath();
  el("path", { d: o.nose }, g); el("path", { d: o.earL }, g); el("path", { d: o.earR }, g);
  return g;
}

function buildCap(svg, { interactive = false, r = 0.045, labels = true, onClick, onHover } = {}) {
  svg.innerHTML = "";
  drawHeadOutline(svg);
  const nodes = [];
  M.channels.forEach((name, i) => {
    const [x, y] = M.xy[i];
    const g = el("g", { class: "el", transform: `translate(${x},${-y})`, "data-i": i }, svg);
    if (interactive) el("circle", { class: "hit", r: r * 1.8 }, g);
    el("circle", { class: "dot", r: interactive ? r * 0.78 : r }, g);
    if (labels) el("text", { y: -r - 0.018 }, g).textContent = name;
    if (interactive) {
      g.setAttribute("tabindex", 0);
      g.setAttribute("role", "checkbox");
      g.setAttribute("aria-label", name);
      g.addEventListener("click", () => onClick(i));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(i); } });
      g.addEventListener("pointerenter", () => onHover?.(i, g));
      g.addEventListener("pointerleave", () => onHover?.(null));
    }
    nodes.push(g);
  });
  return nodes;
}

// ---------- workbench ----------
let capNodes = [];
function syncCapSelection() {
  capNodes.forEach((g, i) => {
    const on = S.chans.has(i);
    g.classList.toggle("on", on);
    g.setAttribute("aria-checked", on);
  });
}

function setChans(list, label) {
  S.chans = new Set(list);
  S.label = label;
  document.querySelectorAll(".preset").forEach((b) => b.classList.toggle("active", b.dataset.label === label));
  syncCapSelection();
  requestEval();
}

function toggleChan(i) {
  const next = new Set(S.chans);
  next.has(i) ? next.delete(i) : next.add(i);
  S.chans = next;
  S.label = `Custom (${next.size} electrodes)`;
  document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
  syncCapSelection();
  requestEval();
}

function requestEval() {
  const id = ++S.evalId;
  $(".cap-stage").classList.add("busy");
  worker.postMessage({ type: "eval", id, subj: S.subj, task: S.task, chans: [...S.chans].sort((a, b) => a - b) });
}

function erdContrast(task, band) {
  // mean over 0.5-3.0 s bins (indices 6..11), class B minus class A
  const vals = [];
  for (let ch = 0; ch < 64; ch++) {
    let s = 0;
    for (let t = 6; t < 12; t++) s += erdAt(task, 1, band, ch, t) - erdAt(task, 0, band, ch, t);
    vals.push(s / 6);
  }
  return vals;
}

function rampLegend(host, lo, hi, text) {
  host.innerHTML = "";
  const stops = Array.from({ length: 11 }, (_, i) => divCss(-1 + i / 5)).join(",");
  const span = (t) => Object.assign(document.createElement("span"), { textContent: t });
  host.append(span(lo));
  const r = document.createElement("span");
  r.className = "ramp";
  r.style.background = `linear-gradient(90deg, ${stops})`;
  host.append(r, span(hi));
  if (text) host.append(span(text));
}

async function drawCapLayer() {
  const cv = $("#cap-canvas"), leg = $("#cap-legend");
  const ctx = cv.getContext("2d");
  if (S.layer === "none") { ctx.clearRect(0, 0, cv.width, cv.height); leg.textContent = ""; return; }
  if (S.layer === "erd") {
    const sub = await loadSubject(S.subj);
    const raw = erdContrast(sub[S.task], 0);
    const avg = raw.reduce((a, b) => a + b, 0) / raw.length;
    const vals = raw.map((v) => v - avg); // scalp-mean removed: shows where, not how much overall
    const mx = Math.max(...vals.map(Math.abs));
    drawTopo(cv, M.xy, vals, { range: mx });
    rampLegend(leg, `${(-mx).toFixed(0)}%`, `+${mx.toFixed(0)}%`, `mu power, ${TASKS[S.task].contrast}, relative to the scalp average (points)`);
  } else if (S.layer === "pattern") {
    const r = S.last;
    if (!r || !r.patterns) {
      ctx.clearRect(0, 0, cv.width, cv.height);
      leg.textContent = "Select at least 2 electrodes to see the decoder's spatial pattern.";
      return;
    }
    const { first, last, vals } = r.patterns;
    const usePat = Math.abs(vals[0] - 0.5) > Math.abs(vals[1] - 0.5) ? first : last;
    const mxi = usePat.reduce((b, v, i) => (Math.abs(v) > Math.abs(usePat[b]) ? i : b), 0);
    const sgn = Math.sign(usePat[mxi]) || 1;
    const vals2 = usePat.map((v) => v * sgn);
    const xy = r.chans.map((c) => M.xy[c]);
    const mx = Math.max(...vals2.map(Math.abs));
    drawTopo(cv, xy, vals2, { range: mx, maskDist: 0.36 });
    rampLegend(leg, "−", "+", "strongest mu-band CSP pattern, drawn only near the selected sites (sign arbitrary)");
  }
}

function renderReadout(r) {
  const accEl = $("#acc"), meta = $("#acc-meta"), bar = $("#acc-bar");
  if (r.empty) {
    accEl.textContent = "–";
    meta.textContent = "No electrodes selected. Click the cap or pick a layout.";
    bar.innerHTML = ""; $("#trial-svg").innerHTML = "";
    return;
  }
  const full = S.full[S.subj]?.[S.task];
  accEl.textContent = pct(r.acc);
  accEl.parentElement.style.color = r.acc >= r.threshold ? "var(--ink)" : "var(--ink-3)";
  const sig = r.acc >= r.threshold
    ? `Above chance (needs ${pct(r.threshold)}% with ${r.n} trials, p&lt;.05).`
    : `Not distinguishable from guessing (needs ${pct(r.threshold)}% with ${r.n} trials).`;
  meta.innerHTML = `<b>${S.chans.size}</b> electrode${S.chans.size === 1 ? "" : "s"} &middot; ${S.label}<br>${sig}` +
    (full !== undefined ? ` Full cap: <b>${pct(full)}%</b>.` : "");
  // accuracy scale bar
  bar.innerHTML = "";
  const svg = el("svg", { viewBox: "0 0 360 46" }, bar);
  const sx = scale(0.3, 1, 6, 354);
  el("line", { x1: sx(0.3), x2: sx(1), y1: 22, y2: 22, stroke: "var(--rule)", "stroke-width": 6, "stroke-linecap": "round" }, svg);
  el("rect", { x: sx(0.3), y: 19, width: sx(r.threshold) - sx(0.3), height: 6, fill: "var(--paper-2)" }, svg);
  for (const v of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) el("text", { x: sx(v), y: 44, "text-anchor": "middle", style: "font:10px var(--mono);fill:var(--ink-3)" }, svg).textContent = pct(v);
  const mark = (v, label, color, up) => {
    el("line", { x1: sx(v), x2: sx(v), y1: 14, y2: 30, stroke: color, "stroke-width": 2 }, svg);
    if (label) el("text", { x: sx(v), y: up ? 10 : 10, "text-anchor": "middle", style: `font:10px var(--mono);fill:var(--ink-2)` }, svg).textContent = label;
  };
  mark(0.5, "chance", "var(--ink-3)");
  if (full !== undefined) mark(full, "64 ch", "var(--ink-2)");
  el("circle", { cx: sx(r.acc), cy: 22, r: 7, fill: "var(--ink)", stroke: "var(--paper)", "stroke-width": 2 }, svg);
  renderTrials(r);
  // notebook
  const li = document.createElement("li");
  li.innerHTML = `<span>S${String(S.subj).padStart(3, "0")} ${S.task.toUpperCase()} &middot; ${S.label}</span><span>${pct(r.acc)}%</span>`;
  const nb = $("#notebook");
  nb.prepend(li);
  while (nb.children.length > 30) nb.lastChild.remove();
}

function renderTrials(r) {
  const svg = $("#trial-svg");
  svg.innerHTML = "";
  const W = 360, H = 150, m = { l: 8, r: 8, t: 18, b: 22 };
  const d = r.dec;
  const mx = Math.max(...d.filter(Number.isFinite).map(Math.abs), 1e-6);
  const sx = scale(-mx * 1.05, mx * 1.05, m.l, W - m.r);
  const rows = [m.t + 28, m.t + 80];
  el("line", { x1: sx(0), x2: sx(0), y1: m.t - 6, y2: H - m.b + 4, stroke: "var(--ink)", "stroke-width": 1 }, svg);
  el("text", { x: sx(0) - 6, y: m.t - 8, "text-anchor": "end", class: "lab" }, svg).textContent = `← decoder says ${TASKS[S.task].a.toLowerCase()}`;
  el("text", { x: sx(0) + 6, y: m.t - 8, class: "lab" }, svg).textContent = `${TASKS[S.task].b.toLowerCase()} →`;
  const seed = (i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
  d.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const c = r.labels[i], ok = (v > 0) === (c === 1);
    const color = c ? "var(--b)" : "var(--a)";
    el("circle", {
      cx: sx(v), cy: rows[c] + (seed(i) - 0.5) * 30, r: 4.5,
      fill: ok ? color : "var(--paper)", stroke: color, "stroke-width": 1.6,
    }, svg).appendChild(el("title")).textContent = `trial ${i + 1}: ${c ? TASKS[S.task].b : TASKS[S.task].a}, ${ok ? "correct" : "wrong"}`;
  });
  el("text", { x: W - m.r, y: H - 4, "text-anchor": "end", style: "font:10px var(--mono);fill:var(--ink-3)" }, svg).textContent = "LDA output (out-of-fold)";
  $("#trial-legend").innerHTML =
    `<span><i class="sw" style="background:var(--a)"></i>${TASKS[S.task].a} imagery</span>` +
    `<span><i class="sw" style="background:var(--b)"></i>${TASKS[S.task].b} imagery</span>` +
    `<span><i class="sw" style="border:1.5px solid var(--ink-3)"></i>hollow = misclassified</span>`;
}

function renderPresets() {
  const host = $("#presets");
  host.innerHTML = "";
  const T = SUM.tasks[S.task];
  const idx = (names) => names.map((n) => M.channels.indexOf(n));
  const list = [
    ["Full 64-channel cap", [...Array(64).keys()]],
    ...T.layouts.map((l) => [l.label, idx(l.channels)]),
    ["Best 4 across people", idx(T.greedy_order.slice(0, 4))],
    ["Best 8 across people", idx(T.greedy_order.slice(0, 8))],
  ];
  if (T.motor_order) list.push(["Best 8, sensorimotor only", idx(T.motor_order.slice(0, 8))]);
  list.push(["Clear", []]);
  for (const [label, ch] of list) {
    const b = document.createElement("button");
    b.className = "preset";
    b.dataset.label = label;
    b.innerHTML = `<span>${label}</span><small>${ch.length || "0"} ch</small>`;
    b.addEventListener("click", () => setChans(ch, label));
    host.append(b);
  }
}

function setTask(t) {
  S.task = t;
  document.querySelectorAll("#task-seg button").forEach((b) => b.setAttribute("aria-checked", b.dataset.task === t));
  renderPresets();
  document.querySelectorAll(".preset").forEach((b) => b.classList.toggle("active", b.dataset.label === S.label));
  requestEval();
  drawCapLayer();
  renderSignal();
}

async function setSubject(id) {
  S.subj = id;
  if (S.label.startsWith("Fitted")) S.label = `Montage fitted to another person (${S.chans.size})`;
  $("#subj").value = id;
  $(".cap-stage").classList.add("busy");
  await loadSubject(id);
  if (!S.full[id]) worker.postMessage({ type: "full", id: 0, subj: id });
  requestEval();
  drawCapLayer();
  renderSignal();
  $("#fit-log").innerHTML = "";
}

// ---------- personal fitting ----------
let searchId = 0;
function runFit() {
  const k = +$("#fit-k").value;
  const pool = $("#fit-motor").checked
    ? M.channels.map((n, i) => (MOTOR.test(n) ? i : -1)).filter((i) => i >= 0)
    : undefined;
  const id = ++searchId;
  $("#fit-run").disabled = true;
  $("#fit-run").textContent = "Searching…";
  $("#fit-log").innerHTML = "";
  setChans([], "Electrode fitting");
  worker.postMessage({ type: "search", id, subj: S.subj, task: S.task, k, pool });
}

// ---------- signal section ----------
let playing = null;
function renderSignal() {
  loadSubject(S.subj).then((sub) => {
    const task = sub[S.task];
    const b = S.band, t = S.tbin;
    let mx = 0;
    for (let c = 0; c < 2; c++) for (let ch = 0; ch < 64; ch++) for (let k = 4; k < 20; k++) mx = Math.max(mx, Math.abs(erdAt(task, c, b, ch, k)));
    mx = Math.min(mx, 80);
    for (const [c, id] of [[0, "erd-a"], [1, "erd-b"]]) {
      const vals = M.channels.map((_, ch) => erdAt(task, c, b, ch, t));
      drawTopo($("#" + id), M.xy, vals, { range: mx, contours: 5 });
      $(`#${id}-cap`).innerHTML = `<i class="sw" style="background:var(--${c ? "b" : "a"})"></i>${c ? TASKS[S.task].b : TASKS[S.task].a}`;
    }
    const t0 = M.erd_t[t];
    $("#tbin-out").textContent = `${t0 >= 0 ? "+" : ""}${t0.toFixed(2)} s`;
    rampLegend($("#erd-legend"), `−${mx.toFixed(0)}%`, `+${mx.toFixed(0)}%`, "band power vs. 1 s before cue (blue = desynchronization)");
    // traces
    const ch = S.traceCh;
    const x = M.erd_t.map((v) => v + 0.125);
    lineChart($("#erd-trace"), {
      x, xLabel: "seconds from cue", yLabel: `${b ? "beta" : "mu"} power change, %`,
      xFmt: (v) => `${(+v).toFixed(1)}s`, yFmt: (v) => `${(+v).toFixed(0)}%`, zero: true, vline: 0, shade: [0.5, 3, "decoder window"],
      series: [0, 1].map((c) => ({ name: c ? TASKS[S.task].b : TASKS[S.task].a, color: c ? "var(--b)" : "var(--a)", values: x.map((_, k) => erdAt(task, c, b, ch, k)) })),
    });
    lineChart($("#psd-trace"), {
      x: M.psd_f, xLabel: "Hz", yLabel: "power, dB", xFmt: (v) => `${v}`, yFmt: (v) => `${(+v).toFixed(1)}`,
      shade: [8, 13, "mu"],
      series: [0, 1].map((c) => ({ name: c ? TASKS[S.task].b : TASKS[S.task].a, color: c ? "var(--b)" : "var(--a)", values: M.psd_f.map((_, f) => psdAt(task, c, ch, f)) })),
    });
    for (const id of ["erd-a-svg", "erd-b-svg"]) {
      const svg = $("#" + id);
      svg.innerHTML = "";
      drawHeadOutline(svg, { w: 0.014 });
      M.xy.forEach(([x0, y0], i) => el("circle", { cx: x0, cy: -y0, r: i === ch ? 0.04 : 0.014, fill: i === ch ? "none" : "rgba(21,25,29,.45)", stroke: i === ch ? "var(--ink)" : "none", "stroke-width": 0.014 }, svg));
    }
  });
}

// ---------- population section ----------
function renderPopulation() {
  const T = SUM.tasks[S.popTask];
  const svg = $("#pop-svg");
  svg.innerHTML = "";
  const W = 760, H = 440, m = { l: 52, r: 150, t: 20, b: 44 };
  const KM = 14;
  const sx = scale(1, KM, m.l, W - m.r - 40), xFull = W - m.r;
  const accs = [T.full64, ...T.heldout_curve, ...T.random.map((r) => r.p10), ...T.layouts.map((l) => l.mean)];
  const ylo = Math.floor(Math.min(...accs, 0.5) * 20) / 20, yhi = Math.ceil(Math.max(...accs) * 20 + 0.3) / 20;
  const sy = scale(ylo, yhi, H - m.b, m.t);
  const g = el("g", { class: "axis" }, svg);
  for (let v = ylo; v <= yhi + 1e-9; v += 0.05) {
    el("line", { x1: m.l, x2: xFull, y1: sy(v), y2: sy(v), class: "gridline" }, g);
    el("text", { x: m.l - 8, y: sy(v) + 4, "text-anchor": "end" }, g).textContent = `${pct(v)}%`;
  }
  for (let k = 1; k <= KM; k++) el("text", { x: sx(k), y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = k;
  el("text", { x: xFull, y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = "64";
  el("text", { x: sx(1), y: H - 6 }, g).textContent = "number of electrodes";
  el("text", { x: m.l - 46, y: m.t - 6 }, g).textContent = "mean accuracy, 106 people";
  el("line", { x1: sx(KM) + 14, x2: sx(KM) + 26, y1: H - m.b + 4, y2: H - m.b - 4, stroke: "var(--ink-3)" }, svg);
  // chance
  if (ylo <= 0.5) {
    el("line", { x1: m.l, x2: xFull, y1: sy(0.5), y2: sy(0.5), class: "zero" }, svg);
    el("text", { x: sx(KM), y: sy(0.5) - 5, class: "lab", "text-anchor": "end" }, svg).textContent = "chance (50%)";
  }
  // random band
  const R = T.random;
  const band = R.map((r) => `${sx(r.k)},${sy(r.p90)}`).join(" ") + " " + [...R].reverse().map((r) => `${sx(r.k)},${sy(r.p10)}`).join(" ");
  el("polygon", { points: band, fill: "rgba(124,128,134,0.16)" }, svg);
  el("path", { d: R.map((r, i) => `${i ? "L" : "M"}${sx(r.k)},${sy(r.mean)}`).join(""), fill: "none", stroke: "var(--ink-3)", "stroke-width": 1.5, "stroke-dasharray": "4 3" }, svg);
  const lastR = R[R.length - 1];
  el("text", { x: sx(lastR.k) + 8, y: sy(lastR.mean) + 4, class: "lab" }, svg).textContent = "random sites";
  // full 64
  el("line", { x1: m.l, x2: xFull, y1: sy(T.full64), y2: sy(T.full64), stroke: "var(--ink)", "stroke-width": 1, "stroke-dasharray": "2 4" }, svg);
  el("circle", { cx: xFull, cy: sy(T.full64), r: 5, fill: "var(--ink)" }, svg);
  el("text", { x: xFull + 10, y: sy(T.full64) + 4, class: "lab strong" }, svg).textContent = `full cap ${pct(T.full64)}%`;
  // greedy curves
  const curve = (vals, color, label, dash) => {
    el("path", { d: vals.map((v, i) => `${i ? "L" : "M"}${sx(i + 1)},${sy(v)}`).join(""), fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": dash }, svg);
    vals.forEach((v, i) => el("circle", { cx: sx(i + 1), cy: sy(v), r: 3.5, fill: color, stroke: "var(--paper)", "stroke-width": 1.5 }, svg));
    el("text", { x: sx(vals.length) + 8, y: sy(vals[vals.length - 1]) + 4, class: "lab strong" }, svg).textContent = label;
  };
  if (T.motor_heldout_curve) curve(T.motor_heldout_curve, "var(--a)", "best, motor sites only", "6 3");
  curve(T.heldout_curve, "var(--ink)", "best sites (held-out)");
  // layouts
  const tip = $("#pop-tip");
  const placed = [];
  for (const l of T.layouts) {
    const k = l.channels.length, x = sx(k), y = sy(l.mean);
    const gg = el("g", { style: "cursor:default" }, svg);
    el("rect", { x: x - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${x} ${y})`, fill: "var(--b)", stroke: "var(--paper)", "stroke-width": 1.5 }, gg);
    el("circle", { cx: x, cy: y, r: 14, fill: "transparent" }, gg);
    let ly = l.key === "cyton8" ? y + 20 : y + 4;
    for (const p of placed) if (Math.abs(p.x - x) < 70 && Math.abs(p.y - ly) < 13) ly = p.y + 13;
    placed.push({ x, y: ly });
    const short = l.label.replace(/ \(.*\)/, "").replace("OpenBCI Cyton default 8", "Cyton default").replace("Emotiv EPOC-style 14", "EPOC-style");
    el("text", { x: l.key === "cyton8" ? x : x - 9, y: ly, "text-anchor": l.key === "cyton8" ? "middle" : "end", class: "lab", style: "font-size:11px" }, gg).textContent = short;
    gg.addEventListener("pointerenter", () => {
      tip.hidden = false;
      tip.innerHTML = `${l.label}<br>${l.channels.join(", ")}<br>${pct(l.mean, 1)}% mean accuracy`;
      const box = svg.getBoundingClientRect(), s = box.width / W;
      tip.style.left = `${x * s}px`; tip.style.top = `${y * s}px`;
    });
    gg.addEventListener("pointerleave", () => (tip.hidden = true));
  }
  // caption + table
  const best8 = T.heldout_curve[7], cy = T.layouts.find((l) => l.key === "cyton8");
  $("#pop-cap").textContent = `Diamonds: common consumer and hobby layouts placed on the same cap. Grey band: 10th to 90th percentile of 20 random montages per size. With 8 electrodes, the held-out best sites reach ${pct(best8, 1)}% against ${pct(cy.mean, 1)}% for the Cyton default layout and ${pct(T.full64, 1)}% for all 64.`;
  const rows = [["Electrodes", "Best (held-out)", T.motor_heldout_curve ? "Best motor-only" : null, "Random mean"].filter(Boolean)];
  for (let k = 1; k <= T.heldout_curve.length; k++)
    rows.push([k, pct(T.heldout_curve[k - 1], 1), T.motor_heldout_curve ? pct(T.motor_heldout_curve[k - 1], 1) : null, pct(R[k - 1].mean, 1)].filter((v) => v !== null));
  for (const l of T.layouts) rows.push([`${l.label} (${l.channels.length})`, pct(l.mean, 1), ...(T.motor_heldout_curve ? [""] : []), ""]);
  rows.push(["Full 64", pct(T.full64, 1), ...(T.motor_heldout_curve ? [""] : []), ""]);
  $("#pop-table").innerHTML = `<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join("")}</tr>`).join("")}</table>`;
  // order chips
  $("#pop-order").innerHTML = T.greedy_order.map((n) => `<li class="${VISUAL.test(n) ? "visual" : ""}" title="${VISUAL.test(n) ? "occipital / visual site" : ""}">${n}</li>`).join("");
  // pick frequency map
  const counts = T.personal8.pick_counts;
  const mx = Math.max(...counts), mn = Math.min(...counts);
  drawTopo($("#pick-canvas"), M.xy, counts.map((c) => (c - mn) / (mx - mn)), { range: 1, contours: 4, seq: true });
  const ps = $("#pick-svg");
  ps.innerHTML = "";
  drawHeadOutline(ps, { w: 0.014 });
  const top = counts.map((c, i) => [c, i]).sort((a, b) => b[0] - a[0]).slice(0, 6).map((p) => p[1]);
  M.xy.forEach(([x, y], i) => {
    el("circle", { cx: x, cy: -y, r: 0.016, fill: "rgba(21,25,29,.5)" }, ps);
    if (top.includes(i)) el("text", { x, y: -y - 0.04, "text-anchor": "middle", style: "font:600 .07px var(--mono);fill:var(--ink)" }, ps).textContent = M.channels[i];
  });
  const P = T.personal8;
  $("#personal").innerHTML =
    `<div class="stat"><b>${pct(P.personal_mean, 1)}%</b><span>8 sites fitted to each person (picked on runs 1&ndash;2)</span></div>` +
    `<div class="stat"><b>${pct(P.population_mean, 1)}%</b><span>same best-8 for everyone</span></div>` +
    `<div class="stat"><b>${pct(P.full64_mean, 1)}%</b><span>all 64 sites</span></div>` +
    `<p class="ctl-note" style="grid-column:1/-1;margin-top:8px">All three tested on each person's held-out third run.` +
    (P.personal_mean < P.population_mean ? ` Fitting sites to one person from about 30 calibration trials overfits: the shared montage wins. A clinic would do better starting from the population montage than searching per patient.` : "") + `</p>`;
  renderFinding();
}

function renderFinding() {
  const L = SUM.tasks.lr, Hf = SUM.tasks.hf;
  const vis = L.greedy_order.slice(0, 8).filter((n) => VISUAL.test(n));
  const parts = [];
  if (vis.length) {
    parts.push(`<p>For left vs right hand, ${vis.length} of the first 8 electrodes the search picks are over the <em>visual</em> cortex (${vis.join(", ")}), not the motor strip. In this dataset the cue appears on the left or right side of the screen, so the eyes and spatial attention move with the target. A decoder will use any signal that separates the classes, and here the visual one is free accuracy.</p>`);
    if (L.motor_heldout_curve)
      parts.push(`<p>Restricting the search to sensorimotor sites gives ${pct(L.motor_heldout_curve[7], 1)}% at 8 electrodes instead of ${pct(L.heldout_curve[7], 1)}%. That gap is roughly what a headset tested this way would lose in a real rehab setting, where nothing on screen tells the decoder which hand the patient is thinking about. For hands vs feet the motor-only montage reaches ${pct(Hf.motor_heldout_curve[7], 1)}% against ${pct(Hf.heldout_curve[7], 1)}% unrestricted.</p>`);
  }
  const P = L.personal8;
  const f1 = `<span class="tag">Finding 1</span><div><h3>Where the electrodes go matters about as much as how many.</h3><p>Eight well-placed sites score ${pct(L.heldout_curve[7], 1)}% on people the search never saw, within ${(100 * (L.full64 - L.heldout_curve[7])).toFixed(1)} points of the full 64-channel cap (${pct(L.full64, 1)}%). Eight random sites score ${pct(L.random[7].mean, 1)}%. The best 3 sites (${pct(L.heldout_curve[2], 1)}%) match about 9 random ones. A four-site forehead-and-ear headband sits at ${pct(L.layouts.find((l) => l.key === "muse").mean, 1)}%, barely above a coin flip, because it has no electrode over the motor cortex at all.</p>` +
    `<p>When decoders are trained on runs 1&ndash;2 and tested on run 3, the shared 8-site montage (${pct(P.population_mean, 1)}%) even edges out all 64 channels (${pct(P.full64_mean, 1)}%): with only ~30 training trials, fewer channels means fewer parameters to overfit.</p></div>`;
  const f2 = parts.length ? `<span class="tag">Finding 2</span><div><h3>The best montage partly cheats, and the decoder can't tell you.</h3>${parts.join("")}<p>Use <b>Only sensorimotor sites</b> in the workbench to fit electrodes the honest way.</p></div>` : "";
  $("#finding").innerHTML = f1 + f2;
}

// ---------- hero ----------
function renderHero() {
  const L = SUM.tasks.lr, Hf = SUM.tasks.hf;
  const svg = $("#hero-svg");
  buildCap(svg, { r: 0.05, labels: true });
  const best = new Set(L.greedy_order.slice(0, 8).map((n) => M.channels.indexOf(n)));
  svg.querySelectorAll(".el").forEach((g, i) => {
    if (best.has(+g.dataset.i)) {
      g.classList.add("on");
      g.style.animation = `rise .5s ${0.15 * [...best].indexOf(+g.dataset.i)}s both`;
    }
  });
  const mu = L.layouts.find((l) => l.key === "muse");
  const stat = (v, t) => `<div class="stat"><b>${v}</b><span>${t}</span></div>`;
  $("#hero-stats").innerHTML =
    stat(`${pct(L.full64)}%`, "all 64 electrodes, left vs right hand, mean of 106 people") +
    stat(`${pct(L.heldout_curve[7])}%`, "8 electrodes in the right places (scored on unseen people)") +
    stat(`${pct(L.random[7].mean)}%`, "8 electrodes in random places") +
    stat(`${pct(mu.mean)}%`, "4 headband sites, Muse-style. Chance is 50%");
}

// ---------- boot ----------
async function boot() {
  [M, SUM] = await Promise.all([loadManifest(), loadSummary()]);
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (ev) => {
    const r = ev.data;
    if (r.type === "eval") {
      if (r.id !== S.evalId) return;
      $(".cap-stage").classList.remove("busy");
      S.last = r.empty ? null : r;
      renderReadout(r);
      if (S.layer === "pattern") drawCapLayer();
    } else if (r.type === "full") {
      S.full[r.subj] = r.acc;
      if (r.subj === S.subj && S.last) renderReadout(S.last);
    } else if (r.type === "search-step") {
      if (r.id !== searchId) return;
      const added = r.chans[r.chans.length - 1];
      setChans(r.chans, `Fitted to S${String(S.subj).padStart(3, "0")} (${r.chans.length})`);
      const li = document.createElement("li");
      li.innerHTML = `<span>${r.chans.length}</span><b>+${M.channels[added]}</b><span class="tst">run 3: ${pct(r.testAcc)}%</span>`;
      $("#fit-log").append(li);
      li.scrollIntoView({ block: "nearest" });
    } else if (r.type === "search-done") {
      if (r.id !== searchId) return;
      $("#fit-run").disabled = false;
      $("#fit-run").textContent = "Run electrode fitting";
      const li = document.createElement("li");
      li.className = "final";
      li.textContent = `Fitted montage: ${r.chans.map((c) => M.channels[c]).join(", ")}`;
      $("#fit-log").append(li);
    } else if (r.type === "error") {
      console.error(r.message);
      $(".cap-stage").classList.remove("busy");
    }
  };

  // subjects ranked for the picker
  const lrAcc = SUM.tasks.lr.full64_per_subject, hfAcc = SUM.tasks.hf.full64_per_subject;
  const sel = $("#subj");
  SUM.subjects.forEach((id, i) => {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = `S${String(id).padStart(3, "0")}  ·  64-ch L/R ${pct(lrAcc[i])}%  ·  H/F ${pct(hfAcc[i])}%`;
    sel.append(o);
  });
  sel.addEventListener("change", () => setSubject(+sel.value));
  const step = (d) => {
    const i = SUM.subjects.indexOf(S.subj);
    setSubject(SUM.subjects[(i + d + SUM.subjects.length) % SUM.subjects.length]);
  };
  $("#subj-prev").onclick = () => step(-1);
  $("#subj-next").onclick = () => step(1);
  const order = SUM.subjects.map((id, i) => [lrAcc[i] + hfAcc[i], id]).sort((a, b) => b[0] - a[0]);
  const featured = [["strong decoder", order[2][1]], ["typical", order[Math.floor(order.length / 2)][1]], ["hard case", order[order.length - 3][1]]];
  $("#featured").innerHTML = featured.map(([t, id]) => `<button class="chip" data-id="${id}">S${String(id).padStart(3, "0")} ${t}</button>`).join("");
  $("#featured").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) setSubject(+b.dataset.id); });

  document.querySelectorAll("#task-seg button").forEach((b) => b.addEventListener("click", () => setTask(b.dataset.task)));
  document.querySelectorAll("#layer-tabs button").forEach((b) =>
    b.addEventListener("click", () => {
      S.layer = b.dataset.layer;
      document.querySelectorAll("#layer-tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
      drawCapLayer();
    }));
  document.querySelector('#layer-tabs [data-layer="erd"]').setAttribute("aria-selected", true);
  document.querySelectorAll("#band-seg button").forEach((b) =>
    b.addEventListener("click", () => {
      S.band = +b.dataset.band;
      document.querySelectorAll("#band-seg button").forEach((x) => x.setAttribute("aria-checked", x === b));
      renderSignal();
    }));
  document.querySelector('#band-seg [data-band="0"]').setAttribute("aria-checked", true);
  $("#tbin").addEventListener("input", (e) => { S.tbin = +e.target.value; renderSignal(); });
  $("#play").addEventListener("click", () => {
    if (playing) { clearInterval(playing); playing = null; $("#play").innerHTML = "&#9654;"; return; }
    $("#play").innerHTML = "&#10074;&#10074;";
    playing = setInterval(() => { S.tbin = (S.tbin + 1) % 20; $("#tbin").value = S.tbin; renderSignal(); }, 420);
  });
  const tc = $("#trace-ch");
  M.channels.forEach((n, i) => tc.append(Object.assign(document.createElement("option"), { value: i, textContent: n })));
  S.traceCh = M.channels.indexOf("C3");
  tc.value = S.traceCh;
  tc.addEventListener("change", () => { S.traceCh = +tc.value; renderSignal(); });
  $("#fit-k").addEventListener("input", (e) => ($("#fit-k-out").textContent = e.target.value));
  $("#fit-run").addEventListener("click", runFit);
  document.querySelectorAll("#pop-task-seg button").forEach((b) =>
    b.addEventListener("click", () => {
      S.popTask = b.dataset.task;
      document.querySelectorAll("#pop-task-seg button").forEach((x) => x.setAttribute("aria-checked", x === b));
      renderPopulation();
    }));
  document.querySelector('#pop-task-seg [data-task="lr"]').setAttribute("aria-checked", true);

  // cap
  const tipEl = $("#cap-tip");
  capNodes = buildCap($("#cap-svg"), {
    interactive: true,
    onClick: toggleChan,
    onHover: (i, g) => {
      if (i === null) { tipEl.hidden = true; return; }
      const box = $(".cap-stage").getBoundingClientRect(), gb = g.getBoundingClientRect();
      tipEl.hidden = false;
      tipEl.style.left = `${gb.left + gb.width / 2 - box.left}px`;
      tipEl.style.top = `${gb.top - box.top}px`;
      tipEl.textContent = `${M.channels[i]} · ${S.chans.has(i) ? "click to remove" : "click to add"}`;
      S.traceCh = i; tc.value = i;
    },
  });

  renderHero();
  renderPopulation();
  const params = new URLSearchParams(location.search);
  const start = +(params.get("s") ?? featured[0][1]);
  S.subj = start;
  S.chans = new Set([...Array(64).keys()]);
  syncCapSelection();
  setTask(params.get("task") === "hf" ? "hf" : "lr");
  await setSubject(start);
}

boot();
