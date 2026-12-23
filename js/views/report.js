// Saved analysis report: recommendation, budget curve, maps, export.
import { erdAt } from "../data.js";
import { drawTopo } from "../topo.js";
import { el, scale, endLabels } from "../charts.js";
import { buildCap, markSelection, rampLegend, VIEWBOX } from "../cap.js";
import { $, $$, pct, esc, toast, go, download } from "../app.js";
import { getProject, getBlob, saveProject, deleteProject, taskFromJSON } from "../store.js";
import { refName } from "./explore.js";

export const title = "Report";

export async function mount(root, { args }) {
  const id = args[0];
  const proj = id && (await getProject(id));
  if (!proj || proj.type !== "analysis") {
    root.innerHTML = `<section class="empty-state"><h1>Report not found.</h1><p>Reports live in this browser only. <a href="#/projects">Your projects</a> &middot; <a href="#/analyze">Analyze a recording</a></p></section>`;
    return {};
  }
  const blob = await getBlob(id);
  const task = blob ? taskFromJSON(blob.task) : null;
  const D = proj.data, R = D.results, names = D.names, xy = D.xy, [A, B] = D.classNames;
  const rec = R.recommendation, recNames = rec.chans.map((c) => names[c]);
  const placedRec = recNames.filter((_, j) => xy[rec.chans[j]]);
  const created = new Date(proj.created);

  root.innerHTML = `
  <section class="page-head report-head">
    <p class="kicker">Report &middot; ${created.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })} &middot; ${esc(D.format)} &middot; ${D.fs} Hz</p>
    <h1 id="rname">${esc(proj.name)}</h1>
    <p class="lede">${esc(D.fileNames.join(", "))}. ${R.n} trials (${D.info.perClass[0]} ${esc(A.toLowerCase())}, ${D.info.perClass[1]} ${esc(B.toLowerCase())}), ${names.length} channels. Held-out split: ${esc(D.info.split)}.</p>
    <div class="actions no-print">
      <a class="primary" href="#/explore?a=${id}">Open on the workbench</a>
      <a class="ghost" href="#/design?sites=${encodeURIComponent(placedRec.join(","))}&task=${D.refTask}&from=${id}">Design a headset from this</a>
      <button class="ghost" id="print">Print / save PDF</button>
      <button class="ghost" id="json">Export JSON</button>
      <button class="ghost" id="csv">Export curve CSV</button>
      <button class="ghost" id="rename">Rename</button>
      <button class="ghost danger" id="del">Delete</button>
    </div>
  </section>
  <section class="report">
    <div class="rec-card">
      <div>
        <span class="ctl-label">Recommendation</span>
        <p class="rec-big"><b>${rec.k}</b> electrode${rec.k > 1 ? "s" : ""}</p>
        <ol class="site-chips">${recNames.map((n) => `<li>${esc(n)}</li>`).join("")}</ol>
        <p class="ctl-note">${esc(refName(rec.source))}. The smallest set whose training-only accuracy is within 2 points of all ${names.length} channels scored the same way (${pct(R.full.trainCv)}%). Held-out accuracy was not used to choose it.</p>
      </div>
      <div class="stats-3">
        <div class="stat"><b>${pct(R.full.cv)}%</b><span>all ${names.length} channels, 5-fold CV (chance threshold ${pct(R.threshold)}%)</span></div>
        <div class="stat"><b>${pct(rec.selCv)}%</b><span>recommended set, CV on training part</span></div>
        <div class="stat"><b>${pct(rec.heldout)}%</b><span>recommended set on held-out trials (all channels: ${pct(R.full.heldout)}%; ${R.nTest} trials, needs ${pct(R.thresholdTest)}%)</span></div>
      </div>
    </div>
    <div class="report-grid">
      <figure class="budget"><figcaption class="ctl-label">Accuracy vs electrode budget</figcaption><svg id="budget" viewBox="0 0 640 340"></svg>
        <p class="ctl-note">Solid: chosen and scored on training trials (optimistic). Dashed: the same sets scored on held-out trials. Population orders come from the atlas and never saw this recording.</p></figure>
      <figure class="rep-cap"><figcaption class="ctl-label">Recommended sites over this person's mu-rhythm change</figcaption>
        <div class="cap-stage small scalp-main"><canvas id="rc" width="800" height="800"></canvas><svg id="rs" viewBox="${VIEWBOX}"></svg></div>
        <div class="cap-legend" id="rleg"></div></figure>
    </div>
    <h2 class="sub">All candidates</h2>
    <table class="data-table"><tr><th>Source</th><th>Electrodes</th><th>Sites</th><th>Training CV</th><th>Held-out</th></tr>
      ${R.candidates.map((c) => `<tr${c === R.candidates[0] ? ' class="hl"' : ""}><td>${esc(refName(c.source))}</td><td>${c.k}</td><td class="mono">${esc(c.chans.map((i) => names[i]).join(", "))}</td><td>${pct(c.selCv, 1)}%</td><td>${pct(c.heldout, 1)}%</td></tr>`).join("")}
    </table>
    <h2 class="sub">How to read this</h2>
    <ul class="read-notes">
      <li>With ${R.n} trials, a 5-fold accuracy needs to exceed ${pct(R.threshold)}% to be distinguishable from guessing at p&lt;.05; the held-out part alone (${R.nTest} trials) needs ${pct(R.thresholdTest)}%.</li>
      <li>In the atlas, montages fitted to one person from a short calibration did worse on new data than a shared population montage. If the personal and population curves are close here, prefer the population order.</li>
      <li>Check the "What the decoder uses" map on the workbench: if the decoder leans on frontal or occipital sites, it may be reading eye movements or visual attention instead of motor imagery.</li>
    </ul>
  </section>`;

  drawBudget($("#budget", root), R, names.length);
  // cap
  const nodes = buildCap($("#rs", root), names, xy, { r: 0.05 });
  markSelection(nodes, new Set(rec.chans));
  if (task) {
    const vals = [], P = [];
    for (let ch = 0; ch < names.length; ch++) {
      if (!xy[ch]) continue;
      let s = 0;
      for (let t = 6; t < 12; t++) s += erdAt(task, 1, 0, ch, t) - erdAt(task, 0, 0, ch, t);
      vals.push(s / 6); P.push(xy[ch]);
    }
    const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const V = vals.map((v) => v - avg), mx = Math.max(...V.map(Math.abs), 1e-6);
    if (P.length >= 3) {
      drawTopo($("#rc", root), P, V, { range: mx });
      rampLegend($("#rleg", root), `${(-mx).toFixed(0)}`, `+${mx.toFixed(0)}`, `mu power change, ${B.toLowerCase()} minus ${A.toLowerCase()} (points)`);
    }
  }
  // actions
  $("#print", root).onclick = () => window.print();
  $("#json", root).onclick = () => download(`${slug(proj.name)}-montage.json`, JSON.stringify({ project: proj, task: blob?.task }, null, 0), "application/json");
  $("#csv", root).onclick = () => {
    const rows = [["source", "k", "sites", "train_cv", "heldout"]];
    R.steps.forEach((s) => rows.push(["personal", s.k, s.chans.map((i) => names[i]).join(" "), s.selCv.toFixed(4), s.heldout.toFixed(4)]));
    Object.entries(R.refs).forEach(([k, c]) => c.forEach((s) => rows.push([k, s.k, s.chans.map((i) => names[i]).join(" "), s.selCv.toFixed(4), s.heldout.toFixed(4)])));
    download(`${slug(proj.name)}-budget.csv`, rows.map((r) => r.join(",")).join("\n"), "text/csv");
  };
  $("#rename", root).onclick = async () => {
    const n = prompt("Project name", proj.name);
    if (!n) return;
    proj.name = n.trim();
    await saveProject(proj);
    $("#rname", root).textContent = proj.name;
    toast("Renamed");
  };
  $("#del", root).onclick = async () => {
    if (!confirm(`Delete "${proj.name}"? This removes it from this browser.`)) return;
    await deleteProject(id);
    toast("Deleted");
    go("projects");
  };
  return {};
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "montage";

function drawBudget(svg, R, nch) {
  const W = 640, H = 340, m = { l: 46, r: 200, t: 14, b: 34 };
  const series = [
    { name: "fitted (training CV)", color: "var(--ink)", v: R.steps.map((s) => s.selCv) },
    { name: "fitted (held-out)", color: "var(--ink-2)", v: R.steps.map((s) => s.heldout), dash: "5 4" },
  ];
  const colors = ["var(--a)", "var(--b)", "var(--ink-3)"];
  Object.entries(R.refs).forEach(([k, c], i) => series.push({ name: `${refName(k)} (held-out)`, color: colors[i % 3], v: c.map((s) => s.heldout), dash: "5 4" }));
  const all = series.flatMap((s) => s.v).concat([R.full.cv, R.full.heldout, 0.5]);
  const lo = Math.max(0, Math.floor(Math.min(...all) * 10) / 10), hi = Math.min(1, Math.ceil(Math.max(...all) * 10) / 10);
  const K = R.kmax;
  const sx = scale(1, Math.max(K, 2), m.l, W - m.r), sy = scale(lo, hi, H - m.b, m.t);
  const g = el("g", { class: "axis" }, svg);
  for (let v = lo; v <= hi + 1e-9; v += 0.1) {
    el("line", { x1: m.l, x2: W - m.r, y1: sy(v), y2: sy(v), class: "gridline" }, g);
    el("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, g).textContent = `${pct(v)}%`;
  }
  for (let k = 1; k <= K; k++) el("text", { x: sx(k), y: H - m.b + 16, "text-anchor": "middle" }, g).textContent = k;
  el("text", { x: m.l, y: H - 4 }, g).textContent = "electrodes";
  el("line", { x1: m.l, x2: W - m.r, y1: sy(0.5), y2: sy(0.5), class: "zero" }, svg);
  el("line", { x1: m.l, x2: W - m.r, y1: sy(R.full.cv), y2: sy(R.full.cv), stroke: "var(--ink)", "stroke-dasharray": "2 4" }, svg);
  el("text", { x: W - m.r - 4, y: sy(R.full.cv) + 14, "text-anchor": "end", class: "lab", style: "paint-order:stroke;stroke:var(--paper);stroke-width:4px" }, svg).textContent = `all ${nch} channels ${pct(R.full.cv)}%`;
  el("line", { x1: sx(R.recommendation.k), x2: sx(R.recommendation.k), y1: m.t, y2: H - m.b, stroke: "var(--sig)", "stroke-width": 1 }, svg);
  el("text", { x: sx(R.recommendation.k) + 4, y: H - m.b - 6, class: "lab", style: "fill:var(--sig);paint-order:stroke;stroke:var(--paper);stroke-width:4px" }, svg).textContent = "recommended";
  const drawn = series.filter((s) => s.v.length);
  drawn.forEach((s) => {
    el("path", { d: s.v.map((v, i) => `${i ? "L" : "M"}${sx(i + 1)},${sy(v)}`).join(""), fill: "none", stroke: s.color, "stroke-width": 2, "stroke-dasharray": s.dash }, svg);
    s.v.forEach((v, i) => el("circle", { cx: sx(i + 1), cy: sy(v), r: 2.5, fill: s.color }, svg).appendChild(el("title")).textContent = `${s.name}, ${i + 1}: ${pct(v, 1)}%`);
  });
  endLabels(svg, drawn.map((s) => ({ name: s.name, color: s.color, dash: s.dash, x: sx(s.v.length), y: sy(s.v[s.v.length - 1]) })), { x: W - m.r + 12, top: m.t + 4, bottom: H - m.b });
}
