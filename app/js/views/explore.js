// Atlas workbench: one person at a time, add/remove electrodes, decoder retrains in the worker.
import { loadManifest, loadSummary, loadSubject, erdAt, psdAt, ERD_T, PSD_F } from "../data.js";
import { drawTopo } from "../topo.js";
import { el, scale, lineChart } from "../charts.js";
import { buildCap, markSelection, rampLegend, overlayDots, VIEWBOX } from "../cap.js";
import { call, $, $$, pct, esc, setParams, copyText, toast, go } from "../app.js";
import { getProject, getBlob } from "../store.js";
import { taskFromJSON } from "../store.js";

export const title = "Atlas";
const MOTOR = /^(FC|C|CP)[0-9z]+$/;

export async function mount(root, { params }) {
  const S = {
    ds: params.get("ds") || "eegmmidb", subj: +params.get("s") || null, task: params.get("task") || "lr",
    chans: null, label: "Full cap", layer: params.get("layer") || "erd", band: 0, tbin: 12, traceCh: 0,
    evalId: 0, last: null, full: {}, alive: true, user: null,
  };
  let M, SUM, names, xy, taskNames, subjects;

  // ---------- source ----------
  const aid = params.get("a");
  if (aid) {
    const proj = await getProject(aid);
    const blob = proj && (await getBlob(aid));
    if (!proj || !blob) {
      root.innerHTML = `<section class="empty-state"><h1>That saved analysis isn't in this browser.</h1><p>Projects are stored locally. <a href="#/projects">See your projects</a> or <a href="#/analyze">analyze a recording</a>.</p></section>`;
      return {};
    }
    const task = taskFromJSON(blob.task);
    await call("register", { key: aid, task }, { final: ["registered"] });
    S.user = { id: aid, proj, task };
    S.ds = "user"; S.task = "lr";
    names = proj.data.names; xy = proj.data.xy; taskNames = { lr: proj.data.classNames };
    subjects = [aid];
    S.subj = aid;
  } else {
    // Only EEGMMIDB per-person data ships with the app; BCI IV 2a is an offline cross-dataset check.
    if (S.ds !== "eegmmidb") { if (S.ds === "bnci2a") toast("BCI IV 2a people aren't browsable here: that dataset is used as an offline check. See Findings."); S.ds = "eegmmidb"; }
    [M, SUM] = await Promise.all([loadManifest(S.ds), loadSummary(S.ds)]);
    names = M.channels; xy = M.xy; taskNames = M.tasks; subjects = M.subjects;
    if (!subjects.includes(S.subj)) {
      const lr = SUM.tasks.lr.full64_per_subject, hf = SUM.tasks.hf.full64_per_subject;
      const order = subjects.map((id, i) => [lr[i] + hf[i], id]).sort((a, b) => b[0] - a[0]);
      S.subj = order[Math.min(2, order.length - 1)][1];
    }
    if (!taskNames[S.task]) S.task = "lr";
  }
  const nch = names.length;
  const src = () => (S.user ? { key: S.user.id } : { ds: S.ds, subj: S.subj });
  const getTask = async () => (S.user ? S.user.task : (await loadSubject(S.ds, S.subj))[S.task]);
  const fromParam = (params.get("ch") || "").split(",").map((n) => names.indexOf(n)).filter((i) => i >= 0);
  S.chans = new Set(fromParam.length ? fromParam : names.map((_, i) => i));
  if (fromParam.length) S.label = `Shared montage (${fromParam.length})`;
  S.traceCh = Math.max(0, names.indexOf("C3"));
  let [A, B] = taskNames[S.task];

  root.innerHTML = `
  <section class="page-head">
    <p class="kicker">${S.user ? "Your recording" : "Atlas"} &middot; ${S.user ? esc(S.user.proj.name) : esc(M.title)}</p>
    <h1>${S.user ? "Your recording on the workbench" : "Workbench"}</h1>
    <p class="lede">Click electrodes to add or remove them. Every change retrains a filter-bank CSP + LDA decoder from scratch on this person's trials and scores it with 5-fold cross-validation.</p>
  </section>
  <section class="bench">
    <div class="bench-grid">
      <aside class="controls">
        ${S.user ? `<div class="ctl"><span class="ctl-label">Recording</span><p class="ctl-note">${esc(S.user.proj.data.fileNames.join(", "))}<br>${S.user.task.n} trials &middot; ${nch} channels</p><a class="text-link" href="#/report/${S.user.id}">Back to the report</a></div>` : `
        <div class="ctl">
          <span class="ctl-label">Dataset</span>
          <p class="ctl-note">PhysioNet EEGMMIDB, 106 people, 64 channels. <a class="text-link" href="#/findings">BCI IV 2a results</a> are an offline check.</p>
        </div>
        <div class="ctl">
          <label class="ctl-label" for="subj">Person</label>
          <div class="subj-row">
            <button class="icon-btn" id="subj-prev" aria-label="Previous person">&larr;</button>
            <select id="subj"></select>
            <button class="icon-btn" id="subj-next" aria-label="Next person">&rarr;</button>
          </div>
          <div class="chips" id="featured"></div>
        </div>
        <div class="ctl">
          <span class="ctl-label">Imagined movement</span>
          <div class="seg" id="task-seg" role="radiogroup">
            ${Object.entries(taskNames).map(([k, v]) => `<button data-task="${k}" role="radio">${esc(v[0])} vs ${esc(v[1].toLowerCase())}</button>`).join("")}
          </div>
        </div>`}
        <div class="ctl">
          <span class="ctl-label">Start from a layout</span>
          <div class="presets" id="presets"></div>
        </div>
        <div class="ctl fit">
          <span class="ctl-label">Fit electrodes to this person</span>
          <p class="ctl-note">Greedy search adds one electrode at a time, scored only on the training part (${S.user ? "earlier runs" : M.dataset === "bnci2a" ? "session T" : "runs 1&ndash;2"}), then tested on data it never saw.</p>
          <div class="fit-row"><label for="fit-k">Budget</label><input type="range" id="fit-k" min="2" max="${Math.min(12, nch)}" value="${Math.min(6, nch)}"><output id="fit-k-out">${Math.min(6, nch)}</output></div>
          <label class="check"><input type="checkbox" id="fit-motor"> Only sensorimotor sites (FC/C/CP rows)</label>
          <button class="primary" id="fit-run">Run electrode fitting</button>
          <ol class="fit-log" id="fit-log"></ol>
        </div>
      </aside>
      <div class="cap">
        <div class="layer-tabs" id="layer-tabs" role="tablist">
          <button data-layer="erd" role="tab">Mu-rhythm change</button>
          <button data-layer="pattern" role="tab">What the decoder uses</button>
          <button data-layer="none" role="tab">Plain cap</button>
        </div>
        <div class="cap-stage scalp-main">
          <canvas id="cap-canvas" width="1040" height="1040"></canvas>
          <svg id="cap-svg" viewBox="${VIEWBOX}"></svg>
          <div class="cap-tip" id="cap-tip" hidden></div>
        </div>
        <div class="cap-legend" id="cap-legend"></div>
        <div class="cap-actions">
          <button class="ghost" id="share">Copy share link</button>
          <button class="ghost" id="to-design">Open this montage in the designer</button>
        </div>
      </div>
      <div class="readout">
        <div class="acc-block">
          <span class="ctl-label">Cross-validated accuracy</span>
          <div class="acc-num" aria-live="polite"><span id="acc">&ndash;</span><span class="pct">%</span></div>
          <div class="acc-meta" id="acc-meta"></div>
          <div class="acc-bar" id="acc-bar"></div>
        </div>
        <div class="trials">
          <span class="ctl-label">Every trial, out-of-fold decoder output</span>
          <svg id="trial-svg" viewBox="0 0 360 150"></svg>
          <div class="trial-legend" id="trial-legend"></div>
        </div>
        <div class="notebook"><span class="ctl-label">Lab notebook</span><ol id="notebook"></ol></div>
      </div>
    </div>
  </section>
  <section class="signal">
    <div class="section-head">
      <span class="sec-no">02</span>
      <h2>The signal the decoder is chasing</h2>
      <p>Over the motor cortex the 8&ndash;13 Hz mu rhythm idles at rest. Imagining a movement suppresses it, most strongly on the side opposite the imagined hand (event-related desynchronization, ERD). This is this person's average band power relative to the second before the cue.</p>
    </div>
    <div class="signal-grid">
      <div class="movie">
        <div class="movie-maps">
          <figure><canvas id="erd-a" width="520" height="520"></canvas><svg class="overlay" id="erd-a-svg"></svg><figcaption id="erd-a-cap"></figcaption></figure>
          <figure><canvas id="erd-b" width="520" height="520"></canvas><svg class="overlay" id="erd-b-svg"></svg><figcaption id="erd-b-cap"></figcaption></figure>
        </div>
        <div class="scrub">
          <button class="icon-btn" id="play" aria-label="Play">&#9654;</button>
          <input type="range" id="tbin" min="0" max="19" value="${S.tbin}" aria-label="Time after cue">
          <output id="tbin-out"></output>
          <div class="seg small" id="band-seg"><button data-band="0">Mu 8&ndash;13 Hz</button><button data-band="1">Beta 13&ndash;30 Hz</button></div>
        </div>
        <div class="div-legend" id="erd-legend"></div>
      </div>
      <div class="traces">
        <div class="trace-head"><span class="ctl-label">Time course at</span> <select id="trace-ch" aria-label="Electrode"></select></div>
        <svg id="erd-trace" viewBox="0 0 520 220"></svg>
        <div class="trace-head"><span class="ctl-label">Power spectrum at the same site, 0.5&ndash;3 s after cue</span></div>
        <svg id="psd-trace" viewBox="0 0 520 220"></svg>
      </div>
    </div>
  </section>`;

  // ---------- cap ----------
  const tipEl = $("#cap-tip", root);
  const capNodes = buildCap($("#cap-svg", root), names, xy.map((p) => p || null), {
    interactive: true,
    onClick: toggleChan,
    onHover: (i, g) => {
      if (i === null) { tipEl.hidden = true; return; }
      const box = $(".cap-stage", root).getBoundingClientRect(), gb = g.getBoundingClientRect();
      tipEl.hidden = false;
      tipEl.style.left = `${gb.left + gb.width / 2 - box.left}px`;
      tipEl.style.top = `${gb.top - box.top}px`;
      tipEl.textContent = `${names[i]} · ${S.chans.has(i) ? "click to remove" : "click to add"}`;
      S.traceCh = i; $("#trace-ch", root).value = i; renderSignal();
    },
  });
  const unplaced = names.filter((_, i) => !xy[i]);
  if (unplaced.length) $("#cap-legend", root).insertAdjacentHTML("afterend", `<p class="ctl-note center">Not on the map (unknown position): ${esc(unplaced.join(", "))}. They are still used by the decoder.</p>`);
  const sync = () => {
    markSelection(capNodes, S.chans);
    $$(".preset", root).forEach((b) => b.classList.toggle("active", b.dataset.label === S.label));
    if (!S.user) setParams({ ds: S.ds, s: S.subj, task: S.task, ...(S.chans.size < nch ? { ch: [...S.chans].map((i) => names[i]).join(",") } : {}) });
  };
  function setChans(list, label) { S.chans = new Set(list); S.label = label; sync(); requestEval(); }
  function toggleChan(i) {
    const next = new Set(S.chans);
    next.has(i) ? next.delete(i) : next.add(i);
    S.chans = next; S.label = `Custom (${next.size} electrodes)`;
    sync(); requestEval();
  }

  async function requestEval() {
    const id = ++S.evalId;
    $(".cap-stage", root).classList.add("busy");
    try {
      const r = await call("eval", { src: src(), task: S.task, chans: [...S.chans].sort((a, b) => a - b) });
      if (!S.alive || id !== S.evalId) return;
      S.last = r.empty ? null : r;
      renderReadout(r);
      if (S.layer === "pattern") drawCapLayer();
    } catch (e) { if (id === S.evalId) toast(e.message, "error"); }
    finally { if (id === S.evalId) $(".cap-stage", root)?.classList.remove("busy"); }
  }

  function erdContrast(task, band) {
    const vals = [];
    for (let ch = 0; ch < nch; ch++) {
      let s = 0;
      for (let t = 6; t < 12; t++) s += erdAt(task, 1, band, ch, t) - erdAt(task, 0, band, ch, t);
      vals.push(s / 6);
    }
    return vals;
  }
  const placed = (vals) => {
    const P = [], V = [];
    vals.forEach((v, i) => { if (xy[i] && Number.isFinite(v)) { P.push(xy[i]); V.push(v); } });
    return [P, V];
  };

  async function drawCapLayer() {
    const cv = $("#cap-canvas", root), leg = $("#cap-legend", root);
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (S.layer === "none") { ctx.clearRect(0, 0, cv.width, cv.height); leg.textContent = ""; return; }
    if (S.layer === "erd") {
      const raw = erdContrast(await getTask(), 0);
      const avg = raw.reduce((a, b) => a + b, 0) / raw.length;
      const [P, V] = placed(raw.map((v) => v - avg));
      const mx = Math.max(...V.map(Math.abs), 1e-6);
      drawTopo(cv, P, V, { range: mx });
      rampLegend(leg, `${(-mx).toFixed(0)}`, `+${mx.toFixed(0)}`, `mu power change (points), ${B.toLowerCase()} minus ${A.toLowerCase()}, relative to the scalp average`);
    } else {
      const r = S.last;
      if (!r || !r.patterns) { ctx.clearRect(0, 0, cv.width, cv.height); leg.textContent = "Select at least 2 electrodes to see the decoder's spatial pattern."; return; }
      const { first, last, vals } = r.patterns;
      const pat = Math.abs(vals[0] - 0.5) > Math.abs(vals[1] - 0.5) ? first : last;
      const mi = pat.reduce((b, v, i) => (Math.abs(v) > Math.abs(pat[b]) ? i : b), 0);
      const sg = Math.sign(pat[mi]) || 1;
      const full = new Array(nch).fill(NaN);
      r.chans.forEach((c, j) => (full[c] = pat[j] * sg));
      const [P, V] = placed(full);
      drawTopo(cv, P, V, { range: Math.max(...V.map(Math.abs), 1e-9), maskDist: 0.36 });
      rampLegend(leg, "\u2212", "+", "strongest mu-band CSP pattern, drawn only near the selected sites (sign arbitrary)");
    }
  }

  function renderReadout(r) {
    const accEl = $("#acc", root), meta = $("#acc-meta", root), bar = $("#acc-bar", root);
    if (!accEl) return;
    if (r.empty) {
      accEl.textContent = "\u2013";
      meta.textContent = "No electrodes selected. Click the cap or pick a layout.";
      bar.innerHTML = ""; $("#trial-svg", root).innerHTML = "";
      return;
    }
    const full = S.full[S.task];
    accEl.textContent = pct(r.acc);
    accEl.parentElement.classList.toggle("dim", r.acc < r.threshold);
    const sig = r.acc >= r.threshold
      ? `Above chance (needs ${pct(r.threshold)}% with ${r.n} trials, p&lt;.05).`
      : `Not distinguishable from guessing (needs ${pct(r.threshold)}% with ${r.n} trials).`;
    meta.innerHTML = `<b>${S.chans.size}</b> electrode${S.chans.size === 1 ? "" : "s"} &middot; ${esc(S.label)}<br>${sig}` + (full !== undefined ? ` Full cap: <b>${pct(full)}%</b>.` : "");
    bar.innerHTML = "";
    const svg = el("svg", { viewBox: "0 0 360 46" }, bar);
    const sx = scale(0.3, 1, 6, 354);
    el("line", { x1: sx(0.3), x2: sx(1), y1: 22, y2: 22, stroke: "var(--rule)", "stroke-width": 6, "stroke-linecap": "round" }, svg);
    el("rect", { x: sx(0.3), y: 19, width: sx(r.threshold) - sx(0.3), height: 6, fill: "var(--paper-2)" }, svg);
    for (const v of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) el("text", { x: sx(v), y: 44, "text-anchor": "middle", class: "tick" }, svg).textContent = pct(v);
    const mark = (v, label, color) => {
      el("line", { x1: sx(v), x2: sx(v), y1: 14, y2: 30, stroke: color, "stroke-width": 2 }, svg);
      el("text", { x: sx(v), y: 10, "text-anchor": "middle", class: "tick" }, svg).textContent = label;
    };
    mark(0.5, "chance", "var(--ink-3)");
    if (full !== undefined) mark(full, "full cap", "var(--ink-2)");
    el("circle", { cx: sx(r.acc), cy: 22, r: 7, fill: "var(--ink)", stroke: "var(--paper)", "stroke-width": 2 }, svg);
    renderTrials(r);
    const li = document.createElement("li");
    li.innerHTML = `<span>${S.user ? "Own" : `S${String(S.subj).padStart(3, "0")} ${S.task.toUpperCase()}`} &middot; ${esc(S.label)}</span><span>${pct(r.acc)}%</span>`;
    const nb = $("#notebook", root);
    if (nb.firstElementChild?.innerHTML === li.innerHTML) return;
    nb.prepend(li);
    while (nb.children.length > 30) nb.lastChild.remove();
  }

  function renderTrials(r) {
    const svg = $("#trial-svg", root);
    svg.innerHTML = "";
    const W = 360, H = 150, m = { l: 8, r: 8, t: 18, b: 22 };
    const d = r.dec, mx = Math.max(...d.filter(Number.isFinite).map(Math.abs), 1e-6);
    const sx = scale(-mx * 1.05, mx * 1.05, m.l, W - m.r);
    const rows = [m.t + 28, m.t + 80];
    el("line", { x1: sx(0), x2: sx(0), y1: m.t - 6, y2: H - m.b + 4, stroke: "var(--ink)", "stroke-width": 1 }, svg);
    el("text", { x: sx(0) - 6, y: m.t - 8, "text-anchor": "end", class: "lab" }, svg).textContent = `\u2190 says ${A.toLowerCase()}`;
    el("text", { x: sx(0) + 6, y: m.t - 8, class: "lab" }, svg).textContent = `${B.toLowerCase()} \u2192`;
    const seed = (i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const rad = r.n > 120 ? 2.6 : 4.5;
    d.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      const c = r.labels[i], ok = (v > 0) === (c === 1), color = c ? "var(--b)" : "var(--a)";
      el("circle", { cx: sx(v), cy: rows[c] + (seed(i) - 0.5) * 30, r: rad, fill: ok ? color : "var(--paper)", stroke: color, "stroke-width": 1.4 }, svg)
        .appendChild(el("title")).textContent = `trial ${i + 1}: ${c ? B : A}, ${ok ? "correct" : "wrong"}`;
    });
    el("text", { x: W - m.r, y: H - 4, "text-anchor": "end", class: "tick" }, svg).textContent = "LDA output (out-of-fold)";
    $("#trial-legend", root).innerHTML =
      `<span><i class="sw" style="background:var(--a)"></i>${esc(A)}</span><span><i class="sw" style="background:var(--b)"></i>${esc(B)}</span><span><i class="sw" style="border:1.5px solid var(--ink-3)"></i>hollow = misclassified</span>`;
  }

  function renderPresets() {
    const host = $("#presets", root);
    host.innerHTML = "";
    const idx = (list) => list.map((n) => names.indexOf(n)).filter((i) => i >= 0);
    const list = [["Full cap", names.map((_, i) => i)]];
    if (S.user) {
      const res = S.user.proj.data.results;
      list.push([`Recommended (${res.recommendation.k})`, res.recommendation.chans]);
      if (res.steps.length) list.push([`Personal best ${Math.min(8, res.steps.length)}`, res.steps[Math.min(8, res.steps.length) - 1].chans]);
      for (const [k, curve] of Object.entries(res.refs)) { const c = curve[Math.min(8, curve.length) - 1]; list.push([`${refName(k)} (${c.k})`, c.chans]); }
    } else {
      const T = SUM.tasks[S.task];
      T.layouts.forEach((l) => list.push([l.label, idx(l.channels)]));
      list.push(["Best 4 across people", idx(T.greedy_order.slice(0, 4))], ["Best 8 across people", idx(T.greedy_order.slice(0, 8))]);
      if (T.motor_order) list.push(["Best 8, sensorimotor only", idx(T.motor_order.slice(0, 8))]);
    }
    list.push(["Clear", []]);
    for (const [label, ch] of list) {
      const b = document.createElement("button");
      b.className = "preset"; b.dataset.label = label;
      b.innerHTML = `<span>${esc(label)}</span><small>${ch.length} ch</small>`;
      b.addEventListener("click", () => setChans(ch, label));
      host.append(b);
    }
  }

  let playing = null;
  async function renderSignal() {
    const task = await getTask();
    if (!S.alive) return;
    const b = S.band, t = S.tbin, ch = S.traceCh;
    let mx = 0;
    for (let c = 0; c < 2; c++) for (let k = 0; k < nch; k++) for (let j = 4; j < 20; j++) mx = Math.max(mx, Math.abs(erdAt(task, c, b, k, j)));
    mx = Math.min(Math.max(mx, 5), 80);
    for (const [c, id] of [[0, "erd-a"], [1, "erd-b"]]) {
      const [P, V] = placed(names.map((_, k) => erdAt(task, c, b, k, t)));
      drawTopo($("#" + id, root), P, V, { range: mx, contours: 5 });
      $(`#${id}-cap`, root).innerHTML = `<i class="sw" style="background:var(--${c ? "b" : "a"})"></i>${esc(c ? B : A)}`;
      overlayDots($(`#${id}-svg`, root), xy.filter(Boolean), { mark: xy.filter(Boolean).indexOf(xy[ch]) });
    }
    const t0 = ERD_T[t];
    $("#tbin-out", root).textContent = `${t0 >= 0 ? "+" : ""}${t0.toFixed(2)} s`;
    rampLegend($("#erd-legend", root), `\u2212${mx.toFixed(0)}%`, `+${mx.toFixed(0)}%`, "band power vs. 1 s before cue (blue = desynchronization)");
    const x = ERD_T.map((v) => v + 0.125);
    lineChart($("#erd-trace", root), {
      x, xLabel: "seconds from cue", yLabel: `${b ? "beta" : "mu"} power change at ${names[ch]}, %`,
      xFmt: (v) => `${(+v).toFixed(1)}s`, yFmt: (v) => `${(+v).toFixed(0)}%`, zero: true, vline: 0, shade: [0.5, 3, "decoder window"],
      series: [0, 1].map((c) => ({ name: c ? B : A, color: c ? "var(--b)" : "var(--a)", values: x.map((_, k) => erdAt(task, c, b, ch, k)) })),
    });
    lineChart($("#psd-trace", root), {
      x: PSD_F, xLabel: "Hz", yLabel: "power, dB", xFmt: (v) => `${v}`, yFmt: (v) => `${(+v).toFixed(1)}`, shade: [8, 13, "mu"],
      series: [0, 1].map((c) => ({ name: c ? B : A, color: c ? "var(--b)" : "var(--a)", values: PSD_F.map((_, f) => psdAt(task, c, ch, f)) })),
    });
  }

  async function loadFull() {
    try {
      const r = await call("full", { src: src(), tasks: S.user ? ["lr"] : ["lr", "hf"] });
      if (!S.alive) return;
      S.full = r.acc;
      if (S.last) renderReadout(S.last);
    } catch (e) { console.warn(e); }
  }

  async function setSubject(id) {
    S.subj = id;
    if (!S.user) $("#subj", root).value = id;
    if (S.label.startsWith("Fitted")) S.label = `Montage fitted to another person (${S.chans.size})`;
    $(".cap-stage", root).classList.add("busy");
    S.full = {};
    try { await getTask(); } catch (e) { toast(e.message, "error"); return; }
    loadFull(); sync(); requestEval(); drawCapLayer(); renderSignal();
    $("#fit-log", root).innerHTML = "";
  }

  // ---------- wiring ----------
  if (!S.user) {
    const lrA = SUM.tasks.lr.full64_per_subject, hfA = SUM.tasks.hf.full64_per_subject;
    const sel = $("#subj", root);
    subjects.forEach((id, i) => sel.append(Object.assign(document.createElement("option"), {
      value: id, textContent: `S${String(id).padStart(3, "0")} · ${taskNames.lr[0].split(" ")[0]}/${taskNames.lr[1].split(" ")[0]} ${pct(lrA[i])}% · ${taskNames.hf[1]} ${pct(hfA[i])}%`,
    })));
    sel.addEventListener("change", () => setSubject(+sel.value));
    const step = (d) => setSubject(subjects[(subjects.indexOf(S.subj) + d + subjects.length) % subjects.length]);
    $("#subj-prev", root).onclick = () => step(-1);
    $("#subj-next", root).onclick = () => step(1);
    const order = subjects.map((id, i) => [lrA[i] + hfA[i], id]).sort((a, b) => b[0] - a[0]);
    const feat = [["strong", order[Math.min(2, order.length - 1)][1]], ["typical", order[Math.floor(order.length / 2)][1]], ["hard", order[Math.max(0, order.length - 3)][1]]];
    $("#featured", root).innerHTML = feat.map(([t, id]) => `<button class="chip" data-id="${id}">S${String(id).padStart(3, "0")} ${t}</button>`).join("");
    $("#featured", root).addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) setSubject(+b.dataset.id); });
    $$("#task-seg button", root).forEach((b) => {
      b.setAttribute("aria-checked", b.dataset.task === S.task);
      b.addEventListener("click", () => {
        S.task = b.dataset.task;
        [A, B] = taskNames[S.task];
        $$("#task-seg button", root).forEach((x) => x.setAttribute("aria-checked", x === b));
        renderPresets(); sync(); requestEval(); drawCapLayer(); renderSignal();
      });
    });
  }
  $$("#layer-tabs button", root).forEach((b) => {
    b.setAttribute("aria-selected", b.dataset.layer === S.layer);
    b.addEventListener("click", () => {
      S.layer = b.dataset.layer;
      $$("#layer-tabs button", root).forEach((x) => x.setAttribute("aria-selected", x === b));
      drawCapLayer();
    });
  });
  $$("#band-seg button", root).forEach((b) => {
    b.setAttribute("aria-checked", +b.dataset.band === S.band);
    b.addEventListener("click", () => { S.band = +b.dataset.band; $$("#band-seg button", root).forEach((x) => x.setAttribute("aria-checked", x === b)); renderSignal(); });
  });
  $("#tbin", root).addEventListener("input", (e) => { S.tbin = +e.target.value; renderSignal(); });
  $("#play", root).addEventListener("click", () => {
    if (playing) { clearInterval(playing); playing = null; $("#play", root).innerHTML = "&#9654;"; return; }
    $("#play", root).innerHTML = "&#10074;&#10074;";
    playing = setInterval(() => { S.tbin = (S.tbin + 1) % 20; $("#tbin", root).value = S.tbin; renderSignal(); }, 420);
  });
  const tc = $("#trace-ch", root);
  names.forEach((n, i) => tc.append(Object.assign(document.createElement("option"), { value: i, textContent: n })));
  tc.value = S.traceCh;
  tc.addEventListener("change", () => { S.traceCh = +tc.value; renderSignal(); });
  $("#fit-k", root).addEventListener("input", (e) => ($("#fit-k-out", root).textContent = e.target.value));
  $("#fit-run", root).addEventListener("click", async () => {
    const k = +$("#fit-k", root).value;
    const pool = $("#fit-motor", root).checked ? names.map((n, i) => (MOTOR.test(n) ? i : -1)).filter((i) => i >= 0) : undefined;
    if (pool && !pool.length) { toast("No sensorimotor sites in this montage.", "error"); return; }
    const btn = $("#fit-run", root), log = $("#fit-log", root);
    btn.disabled = true; btn.textContent = "Searching\u2026"; log.innerHTML = "";
    setChans([], "Electrode fitting");
    try {
      const done = await call("search", { src: src(), task: S.task, k, pool }, {
        final: ["search-done"],
        onStep: (r) => {
          if (!S.alive) return;
          setChans(r.chans, `Fitted (${r.chans.length})`);
          const li = document.createElement("li");
          li.innerHTML = `<span>${r.chans.length}</span><b>+${esc(names[r.chans[r.chans.length - 1]])}</b><span class="tst">held-out: ${pct(r.testAcc)}%</span>`;
          log.append(li);
        },
      });
      if (!S.alive) return;
      const li = document.createElement("li");
      li.className = "final";
      li.textContent = `Fitted montage: ${done.chans.map((c) => names[c]).join(", ")}`;
      log.append(li);
    } catch (e) { toast(e.message, "error"); }
    finally { btn.disabled = false; btn.textContent = "Run electrode fitting"; }
  });
  const selNames = () => [...S.chans].sort((a, b) => a - b).map((i) => names[i]);
  $("#share", root).addEventListener("click", () => {
    if (S.user) { toast("Own recordings stay in this browser; export the report instead.", "info"); return; }
    copyText(location.href);
  });
  $("#to-design", root).addEventListener("click", () => {
    const s = selNames();
    if (!s.length) { toast("Select some electrodes first.", "error"); return; }
    go(`design?sites=${encodeURIComponent(s.join(","))}&task=${S.task}`);
  });

  renderPresets();
  await setSubject(S.subj);
  return { unmount() { S.alive = false; if (playing) clearInterval(playing); } };
}

export function refName(k) {
  return { personal: "Fitted to this recording", eegmmidb_motor: "EEGMMIDB sensorimotor order", eegmmidb_all: "EEGMMIDB best order", bnci2a: "BCI IV 2a best order" }[k] || k;
}
