// Headset designer: choose sites for a board, score them on the atlas, export a wiring sheet.
import { loadManifest, loadSummary, loadSites } from "../data.js";
import { el, endLabels } from "../charts.js";
import { buildCap, markSelection, drawHeadOutline, VIEWBOX } from "../cap.js";
import { call, $, $$, pct, esc, toast, setParams, copyText, download } from "../app.js";
import { saveProject, getProject, listProjects } from "../store.js";
import { term } from "../terms.js";

export const title = "Headset designer";

export const BOARDS = {
  ganglion: { name: "OpenBCI Ganglion", n: 4, pins: (i) => `${i + 1}+`, ref: "REF", gnd: "D_G", bf: "BoardIds.GANGLION_BOARD", fs: 200 },
  cyton: { name: "OpenBCI Cyton", n: 8, pins: (i) => `N${i + 1}P`, ref: "SRB2 (bottom row)", gnd: "BIAS", bf: "BoardIds.CYTON_BOARD", fs: 250 },
  daisy: { name: "OpenBCI Cyton + Daisy", n: 16, pins: (i) => (i < 8 ? `Cyton N${i + 1}P` : `Daisy N${i - 7}P`), ref: "SRB2 (Cyton and Daisy, jumpered)", gnd: "BIAS", bf: "BoardIds.CYTON_DAISY_BOARD", fs: 125 },
  custom: { name: "Any amplifier", n: 32, pins: (i) => `Ch ${i + 1}`, ref: "REF", gnd: "GND", bf: null, fs: null },
};
const REFS = { A1: "left earlobe (A1)", A2: "right earlobe (A2)", M1: "left mastoid (M1)", M2: "right mastoid (M2)", Fpz: "forehead centre (Fpz)", Cz: "vertex (Cz)" };
const HAIRLESS = new Set(["Fp1", "Fpz", "Fp2", "AF7", "AF8", "F9", "F10", "T9", "T10", "TP9", "TP10", "FT9", "FT10"]);
const EXTRA = ["TP9", "TP10"];

export async function mount(root, { params }) {
  const [Me, Se, Mb, Sb, sites] = await Promise.all([loadManifest("eegmmidb"), loadSummary("eegmmidb"), loadManifest("bnci2a"), loadSummary("bnci2a"), loadSites()]);
  const CMP = await fetch(new URL("../../data/compare.json", import.meta.url)).then((r) => r.json()).catch(() => null);
  // BCI IV 2a per-person data is not shipped, so a 2a score is shown only when this exact set of
  // sites was scored offline (a published layout, a transferred-order prefix, or the full 22-site cap).
  function published2a(task, set) {
    const key = [...set].sort().join(",");
    const same = (list) => [...list].sort().join(",") === key;
    const T = Sb.tasks[task];
    if (same(Mb.channels)) return { mean: T.full64, how: "the full 22-site cap" };
    for (const l of T.layouts) if (same(l.channels)) return { mean: l.mean, how: l.label || l.channels.join(", ") };
    for (const k of ["eegmmidb_motor_order_on_bnci2a", "eegmmidb_greedy_order_on_bnci2a"]) {
      const c = CMP?.[task]?.[k];
      if (c && set.length && set.length <= c.order.length && same(c.order.slice(0, set.length))) return { mean: c.curve[set.length - 1], how: `the first ${set.length} of the transferred EEGMMIDB ${k.includes("motor") ? "sensorimotor" : "best"} order` };
    }
    return null;
  }
  const names = [...Me.channels, ...EXTRA.filter((n) => !Me.channels.includes(n))];
  const xy = names.map((n) => sites[n]);
  const S = {
    hw: BOARDS[params.get("hw")] ? params.get("hw") : "cyton",
    ni: +params.get("ni") || null, ear: +params.get("ear") || null, live: null,
    sites: (params.get("sites") || "").split(",").filter((n) => names.includes(n)),
    ref: REFS[params.get("ref")] ? params.get("ref") : "A1", gnd: REFS[params.get("gnd")] ? params.get("gnd") : "A2",
    task: params.get("task") === "hf" ? "hf" : "lr", name: params.get("name") || "", scoreId: 0, id: params.get("id") || null,
  };
  if (S.id) {
    const p = await getProject(S.id);
    if (p?.type === "design") Object.assign(S, { hw: p.data.hw, sites: p.data.sites, ref: p.data.ref, gnd: p.data.gnd, task: p.data.task, name: p.name, ni: p.data.ni || S.ni, ear: p.data.ear || S.ear });
  }
  if (!S.sites.length) S.sites = Se.tasks[S.task].motor_order.slice(0, BOARDS[S.hw].n);
  const fromAnalyses = (await listProjects()).filter((p) => p.type === "analysis");

  root.innerHTML = `
  <section class="page-head no-print">
    <p class="kicker">Headset designer</p>
    <h1>Wire a headset you can defend.</h1>
    <p class="lede">Pick a board, place its electrodes, and see how that exact montage scores on real people before you buy gel. Export a printable placement sheet, an OpenBCI channel map and ready-to-run Python.</p>
  </section>
  <section class="design no-print">
    <div class="design-grid">
      <aside class="controls">
        <div class="ctl"><label class="ctl-label" for="hw">Board</label>
          <select id="hw">${Object.entries(BOARDS).map(([k, b]) => `<option value="${k}">${esc(b.name)}${k !== "custom" ? ` (${b.n} channels)` : ""}</option>`).join("")}</select></div>
        <div class="ctl"><span class="ctl-label">Fill from</span>
          <div class="presets" id="fill">
            <button class="preset" data-fill="motor"><span>Best sensorimotor sites (EEGMMIDB, ${esc(Me.tasks[S.task].join(" vs ").toLowerCase())})</span></button>
            <button class="preset" data-fill="b2a"><span>Best sites in BCI IV 2a</span></button>
            <button class="preset" data-fill="classic"><span>C3, Cz, C4 + neighbours</span></button>
            ${fromAnalyses.slice(0, 4).map((p) => `<button class="preset" data-from="${p.id}"><span>Recommendation: ${esc(p.name)}</span></button>`).join("")}
            <button class="preset" data-fill="clear"><span>Clear</span></button>
          </div></div>
        <div class="ctl"><span class="ctl-label">Channels</span><ol class="slots" id="slots"></ol></div>
        <div class="ctl form-row tight">
          <label>Reference <select id="ref">${Object.entries(REFS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
          <label>Ground / bias <select id="gnd">${Object.entries(REFS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
        </div>
      </aside>
      <div class="cap">
        <div class="cap-stage scalp-main"><svg id="dsvg" viewBox="${VIEWBOX}"></svg><div class="cap-tip" id="dtip" hidden></div></div>
        <p class="ctl-note center">Click a site to add it to the next free channel, click again to remove it.</p>
      </div>
      <div class="readout">
        <div class="acc-block">
          <span class="ctl-label">Expected accuracy for this montage</span>
          <div class="seg small" id="dtask">${Object.entries(Me.tasks).map(([k, v]) => `<button data-task="${k}">${esc(v[0])} vs ${esc(v[1].toLowerCase())}</button>`).join("")}</div>
          <div class="score" id="score"></div>
          <button class="ghost" id="score-full">Score on all 106 EEGMMIDB people</button>
        </div>
        <div class="checks" id="checks"></div>
        <div class="exports">
          <span class="ctl-label">Save and export</span>
          <label class="grow">Name <input id="dname" placeholder="e.g. Home rehab headset v1"></label>
          <div class="btn-grid">
            <button class="primary" id="save">Save to projects</button>
            <button class="ghost" id="print">Placement sheet (PDF)</button>
            <button class="ghost" id="csv">OpenBCI channel map (.csv)</button>
            <button class="ghost" id="py">Python: BrainFlow + MNE</button>
            <button class="ghost" id="json">Layout JSON</button>
            <button class="ghost" id="svg">Cap diagram (.svg)</button>
            <button class="ghost" id="link">Copy share link</button>
          </div>
        </div>
      </div>
    </div>
  </section>
  <section class="design-more no-print">
    <div class="measure">
      <h2>Measured to one head</h2>
      <p>Two tape-measure readings turn the ${term("10-20 system")} into centimetres for this exact ${term("montage")}. Measure over the top of the head, through the crown.</p>
      <div class="form-row">
        <label>Nasion to inion (cm)<input type="number" id="ni" min="20" max="50" step="0.5" placeholder="e.g. 35"></label>
        <label>Ear to ear (cm)<input type="number" id="ear" min="20" max="50" step="0.5" placeholder="e.g. 36"></label>
      </div>
      <p class="ctl-note">Nasion: the dip at the bridge of the nose. Inion: the bump at the back of the skull. Ear to ear: from just in front of one ear canal to the other.</p>
      <table class="data-table" id="mtable"></table>
    </div>
    <div class="plan">
      <h2>How many electrodes to buy</h2>
      <p id="plan-answer"></p>
      <svg id="plan" viewBox="0 0 560 300" role="img" aria-label="Accuracy against number of electrodes, with OpenBCI board sizes marked"></svg>
      <p class="ctl-note">Mean held-out accuracy over 106 EEGMMIDB people for the best montage of each size (chosen on half the people, scored on the other half), the best using only sensorimotor sites, and random montages. The dot is this design, scored live.</p>
    </div>
  </section>
  <section class="print-sheet" id="sheet"></section>`;

  const board = () => BOARDS[S.hw];
  const tip = $("#dtip", root);
  const nodes = buildCap($("#dsvg", root), names, xy, {
    interactive: true, r: 0.05,
    onClick: (i) => toggle(names[i]),
    onHover: (i, g) => {
      if (i === null) { tip.hidden = true; return; }
      const box = $(".cap-stage", root).getBoundingClientRect(), gb = g.getBoundingClientRect();
      const ch = S.sites.indexOf(names[i]);
      tip.hidden = false;
      tip.style.left = `${gb.left + gb.width / 2 - box.left}px`; tip.style.top = `${gb.top - box.top}px`;
      tip.textContent = ch >= 0 ? `${names[i]} · channel ${ch + 1} (${board().pins(ch)})` : `${names[i]} · click to add`;
    },
  });
  // channel numbers inside dots
  const numLayer = el("g", { class: "nums" }, $("#dsvg", root));

  function toggle(n) {
    const i = S.sites.indexOf(n);
    if (i >= 0) S.sites.splice(i, 1);
    else if (S.sites.length >= board().n) { toast(`${board().name} has ${board().n} channels. Remove one first or pick a bigger board.`, "error"); return; }
    else S.sites.push(n);
    update();
  }

  function update(rescore = true) {
    setParams({ hw: S.hw, sites: S.sites.join(","), ref: S.ref, gnd: S.gnd, task: S.task, ...(S.ni ? { ni: S.ni } : {}), ...(S.ear ? { ear: S.ear } : {}), ...(S.id ? { id: S.id } : {}) });
    $("#hw", root).value = S.hw; $("#ref", root).value = S.ref; $("#gnd", root).value = S.gnd;
    $$("#dtask button", root).forEach((b) => b.setAttribute("aria-checked", b.dataset.task === S.task));
    markSelection(nodes, new Set(S.sites.map((n) => names.indexOf(n))));
    numLayer.innerHTML = "";
    S.sites.forEach((n, ch) => {
      const p = sites[n];
      el("text", { x: p[0], y: -p[1] + 0.018, class: "num" }, numLayer).textContent = ch + 1;
    });
    const b = board();
    $("#slots", root).innerHTML = Array.from({ length: S.hw === "custom" ? Math.max(S.sites.length, 1) : b.n }, (_, ch) => {
      const n = S.sites[ch];
      return `<li class="${n ? "" : "free"}"><span class="pin">${esc(b.pins(ch))}</span><span class="site">${n ? esc(n) : "free"}</span>${n ? `<span class="slot-btns"><button class="mini" data-up="${ch}" aria-label="Move ${esc(n)} up" ${ch ? "" : "disabled"}>&uarr;</button><button class="mini" data-rm="${ch}" aria-label="Remove ${esc(n)}">&times;</button></span>` : ""}</li>`;
    }).join("") + `<li class="refrow"><span class="pin">${esc(b.ref)}</span><span class="site">${esc(REFS[S.ref])}</span></li><li class="refrow"><span class="pin">${esc(b.gnd)}</span><span class="site">${esc(REFS[S.gnd])}</span></li>`;
    $$("[data-rm]", root).forEach((x) => (x.onclick = () => { S.sites.splice(+x.dataset.rm, 1); update(); }));
    $$("[data-up]", root).forEach((x) => (x.onclick = () => { const i = +x.dataset.up; [S.sites[i - 1], S.sites[i]] = [S.sites[i], S.sites[i - 1]]; update(false); }));
    renderChecks();
    renderMeasure();
    renderPlan();
    renderSheet();
    if (rescore) score(false);
  }

  function renderChecks() {
    const s = S.sites, out = [];
    const motor = s.filter((n) => /^(FC|C|CP)[0-9z]+$/.test(n));
    const left = s.some((n) => ["C3", "C1", "C5", "CP3", "FC3", "CP1", "FC1", "CP5", "FC5"].includes(n));
    const right = s.some((n) => ["C4", "C2", "C6", "CP4", "FC4", "CP2", "FC2", "CP6", "FC6"].includes(n));
    if (!s.length) out.push(["warn", "No electrodes yet."]);
    else {
      if (!motor.length) out.push(["bad", "Nothing over the sensorimotor strip (FC/C/CP rows). Motor imagery will be close to undetectable."]);
      if (S.task === "lr" && motor.length && !(left && right)) out.push(["warn", "Left vs right hand needs coverage over both hemispheres (around C3 and C4)."]);
      if (S.task === "hf" && !s.some((n) => ["Cz", "CPz", "FCz", "C1", "C2"].includes(n))) out.push(["warn", "Feet are represented at the midline. Add Cz or a neighbour."]);
      const front = s.filter((n) => /^(Fp|AF)/.test(n));
      if (front.length) out.push(["warn", `${front.join(", ")}: forehead sites mostly record eye blinks and eye movements.`]);
      const occ = s.filter((n) => /^(O|PO|Iz)/.test(n));
      if (occ.length) out.push(["warn", `${occ.join(", ")}: occipital sites can pick up visual attention to the cue instead of imagery (Finding 2).`]);
      const hairless = s.filter((n) => HAIRLESS.has(n)).length;
      out.push(["info", `${s.length - hairless} of ${s.length} sites sit under hair: plan for gel, comb or spring electrodes there.`]);
      if (motor.length === s.length) out.push(["good", "All sites are on the sensorimotor strip."]);
    }
    $("#checks", root).innerHTML = `<span class="ctl-label">Placement checks</span><ul>${out.map(([k, t]) => `<li class="${k}">${esc(t)}</li>`).join("")}</ul>`;
  }

  async function score(full) {
    const id = ++S.scoreId, host = $("#score", root);
    S.live = null;
    const inE = S.sites.filter((n) => Me.channels.includes(n)).map((n) => Me.channels.indexOf(n));
    const T = Se.tasks[S.task];
    const subsE = full ? Me.subjects : Me.subjects.filter((_, i) => i % 4 === 0);
    const pb = published2a(S.task, S.sites);
    host.innerHTML = `
      <div class="score-row" id="sc-e"><b>&hellip;</b><span>EEGMMIDB, ${subsE.length} people, scored live${inE.length < S.sites.length ? ` (${inE.length} of ${S.sites.length} sites exist on that cap)` : ""}</span></div>
      ${pb ? `<div class="score-row"><b>${pct(pb.mean)}%</b><span>BCI IV 2a, 9 people, computed offline for ${esc(pb.how)}</span></div>` : ""}
      <p class="ctl-note">For reference on EEGMMIDB: full cap ${pct(T.full64)}%, best ${Math.min(S.sites.length || 1, 12)} held-out ${pct(T.heldout_curve[Math.min(Math.max(S.sites.length, 1), 12) - 1])}%, random ${Math.min(S.sites.length || 1, 12)} ${pct(T.random[Math.min(Math.max(S.sites.length, 1), 12) - 1].mean)}%.${pb ? "" : " BCI IV 2a is an offline check: its per-person data isn't redistributed, so only montages scored in advance get a 2a number (see Findings)."}</p>`;
    const run = async (ds, chans, subjects, sel) => {
      if (!chans.length) { $(sel, host).querySelector("b").textContent = "n/a"; return; }
      try {
        const r = await call("score", { ds, task: S.task, chans, subjects }, {
          final: ["score"],
          onStep: (m) => { if (id === S.scoreId && $(sel, host)) $(sel, host).querySelector("b").textContent = `${pct(m.mean)}%\u2009\u2026`; },
        });
        if (id === S.scoreId && $(sel, host)) $(sel, host).querySelector("b").textContent = `${pct(r.mean)}%`;
        if (id === S.scoreId && ds === "eegmmidb") { S.live = { k: S.sites.length, mean: r.mean, n: subjects.length }; renderPlan(); }
      } catch (e) { toast(e.message, "error"); }
    };
    await run("eegmmidb", inE, subsE, "#sc-e");
  }

  function layout() {
    const b = board();
    return S.sites.map((n, ch) => ({ channel: ch + 1, pin: b.pins(ch), site: n, x: sites[n][0], y: sites[n][1] }));
  }

  // From Cz, the azimuthal projection's unit radius is the ring through Fpz, T7, Oz, T8: 40% of
  // nasion-inion forward/back and 40% of ear-to-ear sideways. Good to about 1 cm near the top of the head.
  function measureRows() {
    return S.sites.map((n, ch) => {
      const x = sites[n][0] - sites.Cz[0], y = sites[n][1] - sites.Cz[1];
      const fb = y * 0.4, lr = x * 0.4, far = Math.hypot(x, y) > 0.8;
      const fmt = (f, len, pos, neg) => (Math.abs(f) < 0.005 ? "on the line" : len ? `${(Math.abs(f) * len).toFixed(1)} cm ${f > 0 ? pos : neg}` : `${Math.round(Math.abs(f) * 100)}% ${f > 0 ? pos : neg}`);
      return { ch: ch + 1, n, fb: fmt(fb, S.ni, "toward the nose", "toward the back"), lr: fmt(lr, S.ear, "toward the right ear", "toward the left ear"), far };
    });
  }
  function renderMeasure() {
    const t = $("#mtable", root);
    if (!t) return;
    const R = measureRows();
    const cz = S.ni && S.ear ? `Cz: ${(S.ni / 2).toFixed(1)} cm back from the nasion and ${(S.ear / 2).toFixed(1)} cm from either ear, where the two tapes cross.` : "Cz: halfway along both measurements, where the two tapes cross.";
    t.innerHTML = `<caption>${esc(cz)} ${S.ni && S.ear ? "" : "Enter both measurements for centimetres; until then distances are percentages of each measurement."}</caption>
      <tr><th>Ch</th><th>Site</th><th>Along the midline from Cz</th><th>Then sideways</th></tr>
      ${R.map((r) => `<tr><td>${r.ch}</td><td><b>${esc(r.n)}</b></td><td>${r.fb}</td><td>${r.lr}${r.far ? " *" : ""}</td></tr>`).join("") || `<tr><td colspan="4">Place electrodes on the head above to get measurements.</td></tr>`}`;
    if (R.some((r) => r.far)) t.insertAdjacentHTML("beforeend", `<tr><td colspan="4" class="ctl-note">* Near the ears and the back of the head this approximation drifts by more than 1 cm; check these against a printed cap or a fabric cap.</td></tr>`);
  }
  function renderPlan() {
    const svg = $("#plan", root);
    if (!svg) return;
    const T = Se.tasks[S.task], K = 16, W = 560, H = 300, m = { l: 44, r: 120, t: 16, b: 34 };
    const best = T.heldout_curve, motor = T.motor_heldout_curve, rnd = T.random.map((r) => r.mean);
    const all = [...best, ...motor, ...rnd, T.full64, 0.5, ...(S.live ? [S.live.mean] : [])];
    const lo = Math.floor(Math.min(...all) * 20) / 20, hi = Math.ceil(Math.max(...all) * 20) / 20;
    const sx = (k) => m.l + ((k - 1) / (K - 1)) * (W - m.l - m.r), sy = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
    svg.innerHTML = "";
    const g = el("g", { class: "axis" }, svg);
    for (let v = lo; v <= hi + 1e-9; v += 0.05) { el("line", { x1: m.l, x2: W - m.r, y1: sy(v), y2: sy(v), class: "gridline" }, g); el("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, g).textContent = `${pct(v)}%`; }
    for (const k of [1, 4, 8, 12, 16]) el("text", { x: sx(k), y: H - m.b + 18, "text-anchor": "middle" }, g).textContent = k;
    el("text", { x: W - m.r, y: H - 2, "text-anchor": "end" }, g).textContent = "electrodes";
    for (const [k, nm] of [[4, "Ganglion"], [8, "Cyton"], [16, "Cyton + Daisy"]]) {
      el("line", { x1: sx(k), x2: sx(k), y1: m.t, y2: H - m.b, stroke: k === board().n ? "var(--sig)" : "var(--rule)", "stroke-width": 1 }, svg);
      el("text", { x: sx(k) + (k === 16 ? -4 : 4), y: m.t + 10, "text-anchor": k === 16 ? "end" : "start", class: "lab", style: k === board().n ? "fill:var(--sig)" : "" }, svg).textContent = nm;
    }
    el("line", { x1: m.l, x2: W - m.r, y1: sy(T.full64), y2: sy(T.full64), stroke: "var(--ink)", "stroke-dasharray": "2 4" }, svg);
    const line = (v, color, dash) => el("path", { d: v.map((y, i) => `${i ? "L" : "M"}${sx(i + 1)},${sy(y)}`).join(""), fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": dash }, svg);
    line(rnd, "var(--ink-3)", "3 3"); line(motor, "var(--a)", "6 3"); line(best, "var(--ink)");
    const items = [
      { name: `all 64: ${pct(T.full64)}%`, color: "var(--ink)", dash: "2 4", x: W - m.r, y: sy(T.full64), cls: "lab" },
      { name: "best placement", color: "var(--ink)", x: sx(best.length), y: sy(best[best.length - 1]) },
      { name: "sensorimotor only", color: "var(--a)", dash: "6 3", x: sx(motor.length), y: sy(motor[motor.length - 1]) },
      { name: "random placement", color: "var(--ink-3)", dash: "3 3", x: sx(rnd.length), y: sy(rnd[rnd.length - 1]) },
    ];
    endLabels(svg, items, { x: W - m.r + 8, top: m.t + 4, bottom: H - m.b, gap: 15, size: 12 });
    if (S.live && S.live.k >= 1 && S.live.k <= K) {
      el("circle", { cx: sx(S.live.k), cy: sy(S.live.mean), r: 6, fill: "var(--sig)", stroke: "var(--paper)", "stroke-width": 2 }, svg);
      el("text", { x: sx(S.live.k) + 10, y: sy(S.live.mean) + 18, class: "lab strong" }, svg).textContent = `this design ${pct(S.live.mean)}% (${S.live.n} people)`;
    }
    const at = (k) => best[Math.min(k, best.length) - 1];
    $("#plan-answer", root).innerHTML = `With the best placement, going from 4 to 8 electrodes adds ${pct(at(8) - at(4), 1)} points; from 8 to 12 adds ${pct(at(12) - at(8), 1)}. All 64 is ${pct(T.full64 - at(8), 1)} above the best 8. ${board().n <= 16 ? `Your ${esc(board().name)} has ${board().n} channels.` : ""} Placement matters more than count: 8 random sites score ${pct(rnd[7], 1)}%.`;
  }

  function renderSheet() {
    const b = board(), L = layout();
    const sheet = $("#sheet", root);
    sheet.innerHTML = `
      <header><h1>${esc(S.name || "Montage headset")}</h1><p>${esc(b.name)} &middot; ${L.length} electrodes &middot; reference ${esc(REFS[S.ref])} &middot; ground ${esc(REFS[S.gnd])} &middot; made with Montage</p></header>
      <div class="sheet-grid"><svg id="sheet-svg" viewBox="${VIEWBOX}"></svg>
      <table><tr><th>Ch</th><th>Board pin</th><th>Site</th></tr>${L.map((r) => `<tr><td>${r.channel}</td><td>${esc(r.pin)}</td><td><b>${esc(r.site)}</b></td></tr>`).join("")}
      <tr><td>&ndash;</td><td>${esc(b.ref)}</td><td>${esc(REFS[S.ref])}</td></tr><tr><td>&ndash;</td><td>${esc(b.gnd)}</td><td>${esc(REFS[S.gnd])}</td></tr></table></div>
      <h2>Measured positions${S.ni && S.ear ? ` (nasion&ndash;inion ${S.ni} cm, ear to ear ${S.ear} cm)` : ""}</h2>
      <table><tr><th>Ch</th><th>Site</th><th>Along the midline from Cz</th><th>Then sideways</th></tr>${measureRows().map((r) => `<tr><td>${r.ch}</td><td><b>${esc(r.n)}</b></td><td>${r.fb}</td><td>${r.lr}</td></tr>`).join("")}</table>
      <h2>Placing the electrodes (10-20 system)</h2>
      <ol><li>Measure nasion (bridge of the nose) to inion (bump at the back of the skull) over the top of the head. Cz is at 50%.</li>
      <li>Measure ear to ear (preauricular points) through Cz. C3 and C4 sit 20% of that distance either side of Cz; C5/C6 at 30%, C1/C2 at 10%.</li>
      <li>FC and CP rows sit 10% of nasion-inion in front of and behind the C row.</li>
      <li>Part the hair, abrade lightly, apply gel, and check impedance (below 10 k&Omega; for wet electrodes) before recording.</li></ol>`;
    const svg = $("#sheet-svg", sheet);
    drawHeadOutline(svg, { w: 0.01 });
    names.forEach((n, i) => {
      const p = xy[i], ch = S.sites.indexOf(n);
      if (ch < 0) { el("circle", { cx: p[0], cy: -p[1], r: 0.012, fill: "#999" }, svg); return; }
      el("circle", { cx: p[0], cy: -p[1], r: 0.07, fill: "#15191d" }, svg);
      el("text", { x: p[0], y: -p[1] + 0.026, "text-anchor": "middle", style: "font:600 .075px sans-serif;fill:#fff" }, svg).textContent = ch + 1;
      el("text", { x: p[0], y: -p[1] - 0.085, "text-anchor": "middle", style: "font:600 .06px sans-serif;fill:#15191d" }, svg).textContent = n;
    });
  }

  // ---------- wiring ----------
  $("#hw", root).addEventListener("change", (e) => {
    S.hw = e.target.value;
    if (S.sites.length > board().n) { toast(`Kept the first ${board().n} sites for ${board().name}.`); S.sites = S.sites.slice(0, board().n); }
    update();
  });
  $("#ref", root).addEventListener("change", (e) => { S.ref = e.target.value; update(false); });
  $("#gnd", root).addEventListener("change", (e) => { S.gnd = e.target.value; update(false); });
  $$("#dtask button", root).forEach((b) => b.addEventListener("click", () => { S.task = b.dataset.task; update(); }));
  $("#fill", root).addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const n = board().n;
    if (btn.dataset.from) {
      const p = await getProject(btn.dataset.from);
      const rec = p.data.results.recommendation.chans.map((c) => p.data.names[c]).filter((x) => names.includes(x));
      S.sites = rec.slice(0, n);
    } else {
      const f = btn.dataset.fill;
      S.sites = f === "motor" ? Se.tasks[S.task].motor_order.slice(0, n)
        : f === "b2a" ? Sb.tasks[S.task].greedy_order.slice(0, n)
        : f === "classic" ? ["C3", "Cz", "C4", "FC3", "FC4", "CP3", "CP4", "FCz", "CPz", "C1", "C2", "C5", "C6", "FC1", "FC2", "CP1"].slice(0, n) : [];
    }
    update();
  });
  $("#score-full", root).addEventListener("click", () => score(true));
  $("#dname", root).value = S.name;
  $("#dname", root).addEventListener("input", (e) => { S.name = e.target.value; renderSheet(); });
  if (S.ni) $("#ni", root).value = S.ni;
  if (S.ear) $("#ear", root).value = S.ear;
  for (const k of ["ni", "ear"]) $("#" + k, root).addEventListener("input", (e) => { const v = +e.target.value; S[k] = v >= 20 && v <= 50 ? v : null; update(false); });
  const fname = (ext) => `${(S.name || "montage-headset").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ext}`;
  $("#save", root).addEventListener("click", async () => {
    if (!S.sites.length) { toast("Add electrodes first.", "error"); return; }
    const p = await saveProject({ id: S.id || undefined, type: "design", name: S.name || `${board().name}, ${S.sites.length} electrodes`, data: { hw: S.hw, sites: [...S.sites], ref: S.ref, gnd: S.gnd, task: S.task, ni: S.ni, ear: S.ear } });
    S.id = p.id; update(false);
    toast("Design saved to Projects");
  });
  $("#print", root).addEventListener("click", () => window.print());
  $("#csv", root).addEventListener("click", () => {
    const rows = [["channel", "board_pin", "site", "x", "y"], ...layout().map((r) => [r.channel, r.pin, r.site, r.x, r.y]), ["", board().ref, `ref:${S.ref}`, "", ""], ["", board().gnd, `gnd:${S.gnd}`, "", ""]];
    download(fname("csv"), rows.map((r) => r.join(",")).join("\n"), "text/csv");
  });
  $("#json", root).addEventListener("click", () => download(fname("json"), JSON.stringify({ board: S.hw, board_name: board().name, reference: S.ref, ground: S.gnd, channels: layout() }, null, 2), "application/json"));
  $("#py", root).addEventListener("click", () => download(fname("py"), pythonSnippet(S, board()), "text/x-python"));
  $("#svg", root).addEventListener("click", () => {
    const svg = $("#sheet-svg", root).cloneNode(true);
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.setAttribute("width", "800"); svg.setAttribute("height", "800");
    svg.querySelectorAll(".head").forEach((g) => g.setAttribute("stroke", "#15191d"));
    download(fname("svg"), new XMLSerializer().serializeToString(svg), "image/svg+xml");
  });
  $("#link", root).addEventListener("click", () => copyText(location.href));
  update();
  return {};
}

function pythonSnippet(S, b) {
  const ch = S.sites.map((s) => `"${s}"`).join(", ");
  const board = b.bf
    ? `from brainflow.board_shim import BoardShim, BrainFlowInputParams, BoardIds

params = BrainFlowInputParams()
params.serial_port = "/dev/ttyUSB0"  # COM3 on Windows, /dev/cu.usbserial-* on macOS
board_id = ${b.bf}
board = BoardShim(board_id, params)
board.prepare_session()
board.start_stream()
input("Recording. Press Enter to stop...")
data = board.get_board_data()
board.stop_stream(); board.release_session()

eeg_rows = BoardShim.get_eeg_channels(board_id)[:len(CH_NAMES)]
sfreq = BoardShim.get_sampling_rate(board_id)
x = data[eeg_rows] * 1e-6  # BrainFlow gives microvolts; MNE wants volts`
    : `import numpy as np
x = np.load("my_recording.npy")  # shape (n_channels, n_samples), volts, rows in CH_NAMES order
sfreq = 250.0`;
  return `# Montage headset: ${b.name}, ${S.sites.length} electrodes
# Reference: ${S.ref}, ground: ${S.gnd}. Pin order below matches the placement sheet.
# pip install brainflow mne
import mne

CH_NAMES = [${ch}]

${board}

info = mne.create_info(CH_NAMES, sfreq, ch_types="eeg")
raw = mne.io.RawArray(x, info)
raw.set_montage(mne.channels.make_standard_montage("standard_1005"))
raw.filter(8, 30)
raw.plot_sensors(show_names=True)
`;
}
