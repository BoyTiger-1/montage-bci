// Population results for each dataset, plus the cross-dataset transfer comparison.
import { loadManifest, loadSummary } from "../data.js";
import { drawTopo } from "../topo.js";
import { el, scale, endLabels } from "../charts.js";
import { drawHeadOutline, VIEWBOX } from "../cap.js";
import { $, $$, pct, esc, setParams } from "../app.js";
import { term } from "../terms.js";

export const title = "Findings";
const VISUAL = /^(O|PO|Iz)/;

export async function mount(root, { params }) {
  const S = { ds: params.get("ds") === "bnci2a" ? "bnci2a" : "eegmmidb", task: params.get("task") === "hf" ? "hf" : "lr" };
  const [Me, Se, Mb, Sb, CMP] = await Promise.all([
    loadManifest("eegmmidb"), loadSummary("eegmmidb"), loadManifest("bnci2a"), loadSummary("bnci2a"),
    fetch(new URL("../../data/compare.json", import.meta.url)).then((r) => r.json()),
  ]);
  const D = { eegmmidb: { M: Me, SUM: Se }, bnci2a: { M: Mb, SUM: Sb } };

  root.innerHTML = `
  <section class="answer-head">
    <h1 id="answer"></h1>
    <p>Mean ${term("cross-validation", "cross-validation")} accuracy. Best montages are chosen on half the people and scored on the other half, then swapped, so every line is ${term("held-out")}: graded on people it was not tuned on.</p>
  </section>
  <section>
    <div class="toolbar">
      <div class="seg" id="ds-seg"><button data-ds="eegmmidb">EEGMMIDB &middot; 106 people &middot; 64 ch</button><button data-ds="bnci2a">BCI IV 2a &middot; 9 people &middot; offline check</button></div>
      <div class="seg" id="task-seg"></div>
    </div>
    <div class="people-grid">
      <figure class="pop-chart">
        <div class="pop-scroll"><svg id="pop-svg" viewBox="0 0 760 440" role="img"></svg></div>
        <div class="cap-tip" id="pop-tip" hidden></div>
        <figcaption id="pop-cap"></figcaption>
        <details class="table-view"><summary>Show as table</summary><div id="pop-table"></div></details>
      </figure>
      <div class="pop-side">
        <div class="pop-order"><span class="ctl-label">Electrodes in the order the search added them</span><ol id="pop-order"></ol></div>
        <figure class="pick-map">
          <div class="pick-stage"><canvas id="pick-canvas" width="520" height="520"></canvas><svg class="overlay" id="pick-svg"></svg></div>
          <figcaption>How often each site landed in a person's own best-8 montage. Darker red is more often.</figcaption>
        </figure>
        <div class="personal" id="personal"></div>
      </div>
    </div>
  </section>
  <section class="findings-list" id="finding"></section>
  <section>
    <div class="section-head"><span class="sec-no">02</span><h2>Does a montage travel between labs?</h2>
      <p>A montage is only useful if it works on people and hardware it wasn't chosen on. Here the best electrode order from one dataset is applied, unchanged, to the other (restricted to the sites both caps share).</p></div>
    <div class="transfer" id="transfer"></div>
  </section>`;

  const draw = () => {
    setParams({ ds: S.ds, task: S.task });
    const { M, SUM } = D[S.ds];
    $$("#ds-seg button", root).forEach((b) => b.setAttribute("aria-checked", b.dataset.ds === S.ds));
    const ts = $("#task-seg", root);
    ts.innerHTML = Object.entries(M.tasks).map(([k, v]) => `<button data-task="${k}" aria-checked="${k === S.task}">${esc(v[0])} vs ${esc(v[1].toLowerCase())}</button>`).join("");
    $$("button", ts).forEach((b) => b.addEventListener("click", () => { S.task = b.dataset.task; draw(); }));
    renderChart(root, M, SUM.tasks[S.task], S);
    renderSide(root, M, SUM.tasks[S.task]);
    renderFindings(root, D, CMP);
    renderTransfer(root, D, CMP, S.task);
  };
  $$("#ds-seg button", root).forEach((b) => b.addEventListener("click", () => { S.ds = b.dataset.ds; draw(); }));
  draw();
  return {};
}

function renderChart(root, M, T, S) {
  const svg = $("#pop-svg", root);
  svg.innerHTML = "";
  const W = 760, H = 440, m = { l: 52, r: 150, t: 20, b: 44 };
  const nch = M.channels.length, KM = Math.min(14, Math.max(12, ...T.layouts.map((l) => l.channels.length)));
  const sx = scale(1, KM, m.l, W - m.r - 40), xFull = W - m.r;
  const accs = [T.full64, ...T.heldout_curve, ...T.random.map((r) => r.p10), ...T.random.map((r) => r.p90), ...T.layouts.map((l) => l.mean), ...(T.motor_heldout_curve || [])];
  const ylo = Math.floor(Math.min(...accs, 0.5) * 20) / 20, yhi = Math.ceil(Math.max(...accs) * 20 + 0.3) / 20;
  const sy = scale(ylo, yhi, H - m.b, m.t);
  const g = el("g", { class: "axis" }, svg);
  for (let v = ylo; v <= yhi + 1e-9; v += 0.05) {
    el("line", { x1: m.l, x2: xFull, y1: sy(v), y2: sy(v), class: "gridline" }, g);
    el("text", { x: m.l - 8, y: sy(v) + 4, "text-anchor": "end" }, g).textContent = `${pct(v)}%`;
  }
  for (let k = 1; k <= KM; k++) el("text", { x: sx(k), y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = k;
  el("text", { x: xFull, y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = nch;
  el("text", { x: sx(1), y: H - 6 }, g).textContent = "number of electrodes";
  el("text", { x: m.l - 46, y: m.t - 6 }, g).textContent = `mean accuracy, ${M.subjects.length} people`;
  if (ylo <= 0.5) {
    el("line", { x1: m.l, x2: xFull, y1: sy(0.5), y2: sy(0.5), class: "zero" }, svg);
    el("text", { x: sx(KM), y: sy(0.5) - 5, class: "lab", "text-anchor": "end" }, svg).textContent = "chance (50%)";
  }
  const R = T.random;
  el("polygon", { points: R.map((r) => `${sx(r.k)},${sy(r.p90)}`).join(" ") + " " + [...R].reverse().map((r) => `${sx(r.k)},${sy(r.p10)}`).join(" "), fill: "rgba(236,238,237,0.09)" }, svg);
  el("path", { d: R.map((r, i) => `${i ? "L" : "M"}${sx(r.k)},${sy(r.mean)}`).join(""), fill: "none", stroke: "var(--ink-3)", "stroke-width": 1.5, "stroke-dasharray": "4 3" }, svg);
  const lastR = R[R.length - 1];
  el("text", { x: sx(lastR.k) + 8, y: sy(lastR.mean) + 14, class: "lab" }, svg).textContent = "random sites";
  el("line", { x1: m.l, x2: xFull, y1: sy(T.full64), y2: sy(T.full64), stroke: "var(--ink)", "stroke-width": 1, "stroke-dasharray": "2 4" }, svg);
  el("circle", { cx: xFull, cy: sy(T.full64), r: 5, fill: "var(--ink)" }, svg);
  el("text", { x: xFull + 10, y: sy(T.full64) + 4, class: "lab strong" }, svg).textContent = `full cap ${pct(T.full64)}%`;
  const labels = [];
  const curve = (vals, color, label, dash) => {
    el("path", { d: vals.map((v, i) => `${i ? "L" : "M"}${sx(i + 1)},${sy(v)}`).join(""), fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": dash }, svg);
    vals.forEach((v, i) => el("circle", { cx: sx(i + 1), cy: sy(v), r: 3.5, fill: color, stroke: "var(--paper)", "stroke-width": 1.5 }, svg));
    let ly = sy(vals[vals.length - 1]) + 4;
    for (const o of labels) if (Math.abs(o - ly) < 14) ly = o + 14;
    labels.push(ly);
    el("text", { x: sx(vals.length) + 8, y: ly, class: "lab strong" }, svg).textContent = label;
  };
  curve(T.heldout_curve, "var(--ink)", "best sites (held-out)");
  if (T.motor_heldout_curve) curve(T.motor_heldout_curve, "var(--a)", "best, motor sites only", "6 3");
  const tip = $("#pop-tip", root);
  const placed = [];
  for (const l of T.layouts) {
    const k = l.channels.length, x = sx(k), y = sy(l.mean);
    const gg = el("g", { tabindex: 0, "aria-label": `${l.label}: ${pct(l.mean, 1)}%` }, svg);
    el("rect", { x: x - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${x} ${y})`, fill: "var(--ink-2)", stroke: "var(--paper)", "stroke-width": 1.5 }, gg);
    el("circle", { cx: x, cy: y, r: 14, fill: "transparent" }, gg);
    const below = l.key === "cyton8";
    let ly = below ? y + 20 : y + 4;
    for (const p of placed) if (Math.abs(p.x - x) < 70 && Math.abs(p.y - ly) < 13) ly = p.y + 13;
    placed.push({ x, y: ly });
    const short = l.label.replace(/ \(.*\)/, "").replace("OpenBCI Cyton default 8", "Cyton default").replace("Emotiv EPOC-style 14", "EPOC-style");
    el("text", { x: below ? x : x - 9, y: ly, "text-anchor": below ? "middle" : "end", class: "lab", style: "font-size:11px" }, gg).textContent = short;
    const show = () => {
      tip.hidden = false;
      tip.innerHTML = `${esc(l.label)}<br>${esc(l.channels.join(", "))}<br>${pct(l.mean, 1)}% mean accuracy`;
      const s = svg.getBoundingClientRect().width / W;
      tip.style.left = `${x * s}px`; tip.style.top = `${y * s}px`;
    };
    gg.addEventListener("pointerenter", show); gg.addEventListener("focus", show);
    gg.addEventListener("pointerleave", () => (tip.hidden = true)); gg.addEventListener("blur", () => (tip.hidden = true));
  }
  const best8 = T.heldout_curve[7];
  const rnd8 = T.random[7].mean;
  $("#answer", root).innerHTML = `Eight electrodes in the right places score <em>${pct(best8)}%</em>. All ${nch} score ${pct(T.full64)}%. Eight at random, ${pct(rnd8)}%.`;
  const cy = T.layouts.find((l) => l.key === "cyton8");
  $("#pop-cap", root).textContent = `Diamonds: common layouts placed on the same cap${S.ds === "bnci2a" ? " (only the ones this 22-channel cap can represent)" : ""}. Grey band: 10th to 90th percentile of 20 random montages per size. With 8 electrodes the held-out best sites reach ${pct(best8, 1)}%${cy ? ` against ${pct(cy.mean, 1)}% for the Cyton default layout` : ""} and ${pct(T.full64, 1)}% for all ${nch}.`;
  const hasM = !!T.motor_heldout_curve;
  const rows = [["Electrodes", "Best (held-out)", ...(hasM ? ["Best motor-only"] : []), "Random mean"]];
  T.heldout_curve.forEach((v, i) => rows.push([i + 1, pct(v, 1), ...(hasM ? [pct(T.motor_heldout_curve[i], 1)] : []), pct(R[i].mean, 1)]));
  T.layouts.forEach((l) => rows.push([`${l.label} (${l.channels.length})`, pct(l.mean, 1), ...(hasM ? [""] : []), ""]));
  rows.push([`Full cap (${nch})`, pct(T.full64, 1), ...(hasM ? [""] : []), ""]);
  $("#pop-table", root).innerHTML = `<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`).join("")}</table>`;
}

function renderSide(root, M, T) {
  $("#pop-order", root).innerHTML = T.greedy_order.map((n) => `<li class="${VISUAL.test(n) ? "visual" : ""}" title="${VISUAL.test(n) ? "occipital / visual site" : ""}">${esc(n)}</li>`).join("");
  const counts = T.personal8.pick_counts;
  const mx = Math.max(...counts), mn = Math.min(...counts);
  drawTopo($("#pick-canvas", root), M.xy, counts.map((c) => (c - mn) / (mx - mn || 1)), { range: 1, contours: 4, seq: true });
  const ps = $("#pick-svg", root);
  ps.innerHTML = ""; ps.setAttribute("viewBox", VIEWBOX);
  drawHeadOutline(ps, { w: 0.014 });
  const top = counts.map((c, i) => [c, i]).sort((a, b) => b[0] - a[0]).slice(0, 6).map((p) => p[1]);
  M.xy.forEach(([x, y], i) => {
    el("circle", { cx: x, cy: -y, r: 0.016, fill: "rgba(236,238,237,.45)" }, ps);
    if (top.includes(i)) el("text", { x, y: -y - 0.04, "text-anchor": "middle", class: "map-label" }, ps).textContent = M.channels[i];
  });
  const P = T.personal8;
  const split = M.dataset === "bnci2a" ? "trained on session T, tested on session E" : "trained on runs 1&ndash;2, tested on run 3";
  $("#personal", root).innerHTML =
    `<div class="stat"><b>${pct(P.personal_mean, 1)}%</b><span>8 sites fitted to each person</span></div>` +
    `<div class="stat"><b>${pct(P.population_mean, 1)}%</b><span>same best-8 for everyone</span></div>` +
    `<div class="stat"><b>${pct(P.full64_mean, 1)}%</b><span>all ${M.channels.length} sites</span></div>` +
    `<p class="ctl-note" style="grid-column:1/-1;margin-top:8px">All three ${split}.` +
    (P.personal_mean < P.population_mean ? " Picking sites per person from a short calibration overfits: the shared montage wins." : "") + `</p>`;
}

function renderFindings(root, D, CMP) {
  const L = D.eegmmidb.SUM.tasks.lr, Hf = D.eegmmidb.SUM.tasks.hf, B = D.bnci2a.SUM.tasks.lr, Bh = D.bnci2a.SUM.tasks.hf;
  const vis = L.greedy_order.slice(0, 8).filter((n) => VISUAL.test(n));
  const mu = L.layouts.find((l) => l.key === "muse");
  const t = CMP.lr["eegmmidb_motor_order_on_bnci2a"].curve;
  $("#finding", root).innerHTML = `
  <article class="finding"><span class="tag">Finding 1</span><div><h3>Where the electrodes go matters about as much as how many.</h3>
    <p>On EEGMMIDB, eight well-placed sites score ${pct(L.heldout_curve[7], 1)}% on people the search never saw, within ${(100 * (L.full64 - L.heldout_curve[7])).toFixed(1)} points of the full 64-channel cap (${pct(L.full64, 1)}%). Eight random sites score ${pct(L.random[7].mean, 1)}%. A forehead-and-ear headband layout sits at ${pct(mu.mean, 1)}%, because it has no electrode over the motor cortex.</p></div></article>
  <article class="finding"><span class="tag">Finding 2</span><div><h3>The best montage partly cheats, and the decoder can't tell you.</h3>
    <p>For left vs right hand, ${vis.length} of the first 8 sites the search picks on EEGMMIDB are over the <em>visual</em> cortex (${esc(vis.join(", "))}). In that dataset the target appears on the left or right of the screen, so gaze and attention move with the class. Restricted to sensorimotor sites, 8 electrodes give ${pct(L.motor_heldout_curve[7], 1)}% instead of ${pct(L.heldout_curve[7], 1)}%. In BCI IV 2a the cue is an arrow at the centre of the screen and the cap has no occipital sites; there the best order is all sensorimotor (${esc(B.greedy_order.slice(0, 6).join(", "))}, &hellip;).</p></div></article>
  <article class="finding"><span class="tag">Finding 3</span><div><h3>Fitting electrodes to one person overfits, in both labs.</h3>
    <p>Tested on held-out data, 8 sites picked per person score ${pct(L.personal8.personal_mean, 1)}% vs ${pct(L.personal8.population_mean, 1)}% for one shared montage on EEGMMIDB, and ${pct(B.personal8.personal_mean, 1)}% vs ${pct(B.personal8.population_mean, 1)}% on BCI IV 2a (trained on day 1, tested on day 2). Start a new user from a population montage; don't search per person on a short calibration.</p></div></article>
  <article class="finding"><span class="tag">Finding 4</span><div><h3>A sensorimotor montage found on one lab's data works on another's.</h3>
    <p>The EEGMMIDB motor-only order, applied unchanged to BCI IV 2a, reaches ${pct(t[5], 1)}% with 6 electrodes against ${pct(B.heldout_curve[5], 1)}% for 2a's own held-out best 6 and ${pct(B.full64, 1)}% for all 22. For hands vs feet the numbers are ${pct(CMP.hf["eegmmidb_motor_order_on_bnci2a"].curve[7], 1)}%, ${pct(Bh.heldout_curve[7], 1)}% and ${pct(Bh.full64, 1)}% at 8 electrodes. Different amplifiers, different country, different cue design.</p></div></article>`;
  // A small scalp beside each finding, lit with the sites it talks about.
  const Me = D.eegmmidb.M, Mb = D.bnci2a.M;
  const figs = [
    [Me, L.greedy_order.slice(0, 8), [], "Best 8 on EEGMMIDB"],
    [Me, L.greedy_order.slice(0, 8).filter((n) => !VISUAL.test(n)), vis, "Same 8; orange = visual cortex"],
    [Me, L.motor_order.slice(0, 8), [], "One shared sensorimotor 8"],
    [Mb, L.motor_order.filter((n) => Mb.channels.includes(n)).slice(0, 6), [], "EEGMMIDB order on the 22-site 2a cap"],
  ];
  $$(".finding", root).forEach((art, i) => {
    const [M, lit, warn, cap] = figs[i];
    const fig = document.createElement("figure");
    fig.className = "finding-fig";
    fig.innerHTML = `<svg viewBox="${VIEWBOX}" aria-hidden="true"></svg><figcaption>${esc(cap)}</figcaption>`;
    const svg = fig.querySelector("svg");
    drawHeadOutline(svg, { w: 0.018 });
    M.channels.forEach((n, j) => {
      const [x, y] = M.xy[j];
      const on = lit.includes(n), bad = warn.includes(n);
      el("circle", { cx: x, cy: -y, r: on || bad ? 0.07 : 0.026, fill: bad ? "var(--b)" : on ? "var(--sig)" : "rgba(236,238,237,.3)" }, svg);
      if (on || bad) el("text", { x, y: -y - 0.11, "text-anchor": "middle", class: "ff-nm" }, svg).textContent = n;
    });
    art.appendChild(fig);
  });
}

function renderTransfer(root, D, CMP, task) {
  const host = $("#transfer", root);
  const C = CMP[task];
  const blocks = [
    ["bnci2a", "eegmmidb_motor_order_on_bnci2a", "eegmmidb_greedy_order_on_bnci2a", "EEGMMIDB order on BCI IV 2a people"],
    ["eegmmidb", "bnci2a_motor_order_on_eegmmidb", "bnci2a_greedy_order_on_eegmmidb", "BCI IV 2a order on EEGMMIDB people"],
  ];
  host.innerHTML = "";
  for (const [dst, kMotor, kAll, label] of blocks) {
    const own = D[dst].SUM.tasks[task];
    const fig = document.createElement("figure");
    fig.className = "transfer-fig";
    fig.innerHTML = `<figcaption class="ctl-label">${esc(label)}</figcaption><svg viewBox="0 0 420 240" role="img" aria-label="${esc(label)}"></svg>`;
    host.append(fig);
    const svg = $("svg", fig);
    const W = 420, H = 240, m = { l: 40, r: 132, t: 12, b: 30 };
    const series = [
      { name: "own best (held-out)", color: "var(--ink)", v: own.heldout_curve },
      { name: "transferred, motor", color: "var(--a)", v: C[kMotor].curve, dash: "6 3" },
      { name: "transferred, all", color: "var(--b)", v: C[kAll].curve, dash: "2 3" },
    ];
    const all = series.flatMap((s) => s.v).concat([own.full64]);
    const lo = Math.floor(Math.min(...all) * 20) / 20, hi = Math.ceil(Math.max(...all) * 20) / 20;
    const sx = scale(1, 12, m.l, W - m.r), sy = scale(lo, hi, H - m.b, m.t);
    const g = el("g", { class: "axis" }, svg);
    for (let v = lo; v <= hi + 1e-9; v += 0.05) {
      el("line", { x1: m.l, x2: W - m.r, y1: sy(v), y2: sy(v), class: "gridline" }, g);
      el("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, g).textContent = `${pct(v)}%`;
    }
    for (const k of [1, 4, 8, 12]) el("text", { x: sx(k), y: H - m.b + 16, "text-anchor": "middle" }, g).textContent = k;
    el("line", { x1: m.l, x2: W - m.r, y1: sy(own.full64), y2: sy(own.full64), stroke: "var(--ink)", "stroke-dasharray": "2 4" }, svg);
    series.forEach((s) => el("path", { d: s.v.map((v, i) => `${i ? "L" : "M"}${sx(i + 1)},${sy(v)}`).join(""), fill: "none", stroke: s.color, "stroke-width": 2, "stroke-dasharray": s.dash }, svg));
    endLabels(svg, [
      { name: `full cap ${pct(own.full64)}%`, color: "var(--ink)", dash: "2 4", x: W - m.r, y: sy(own.full64), cls: "lab" },
      ...series.map((s) => ({ name: s.name, color: s.color, dash: s.dash, x: sx(s.v.length), y: sy(s.v[s.v.length - 1]) })),
    ], { x: W - m.r + 8, top: m.t + 4, bottom: H - m.b, gap: 13, size: 10.5 });
  }
  host.insertAdjacentHTML("beforeend", `<p class="ctl-note">The transferred curves are scored on every person of the target dataset, since nobody there was used to choose them. ${CMP.shared_channels.length} sites are shared between the two caps.</p>`);
}
