// Start page. The hero is the instrument: one real person's scalp field and a decoder
// that retrains on every electrode you unplug.
import { loadManifest, loadSummary, loadSubject, erdAt } from "../data.js";
import { buildCap, markSelection } from "../cap.js";
import { drawTopo } from "../topo.js";
import { $, $$, pct, esc, call } from "../app.js";
import { listProjects } from "../store.js";

export const title = "How few electrodes does a BCI need?";

const SUBJ = 7, TASK = "lr";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function mount(root) {
  const [M, L, projects] = await Promise.all([loadManifest("eegmmidb"), loadSummary("eegmmidb"), listProjects().catch(() => [])]);
  const T = L.tasks.lr, names = M.channels, xy = M.xy, nch = names.length;
  const museL = T.layouts.find((l) => l.key === "muse");
  const best8 = T.greedy_order.slice(0, 8);
  const idx = (list) => list.map((n) => names.indexOf(n)).filter((i) => i >= 0);

  root.innerHTML = `
  <section class="stage" aria-label="Live decoder">
    <div class="stage-field" id="field">
      <canvas id="hf" width="1100" height="1100" aria-hidden="true"></canvas>
      <svg id="hs" role="group" aria-label="64 electrodes. Each one is a toggle: press to unplug it or plug it back in."></svg>
    </div>
    <div class="stage-copy">
      <h1 class="stage-title">A real brain, telling left from right. Pull the wires until the decoder can&rsquo;t.</h1>
      <p class="stage-sub">Volunteer S007 imagined squeezing their left or right fist 45 times under a 64-electrode cap. Colour compares the two imagined hands at each site, relative to the rest of the cap: <span class="k-a">blue</span> where the 8&ndash;13&nbsp;Hz motor rhythm fell more for the right hand than it did elsewhere, <span class="k-b">red</span> where it fell more for the left. A decoder in this page retrains on every change.</p>
    </div>
    <div class="stage-read" aria-live="polite">
      <div class="live-num" id="num"><span id="numv">&ndash;</span><span class="u">%</span></div>
      <p class="live-meta" id="meta">Loading the recording&hellip;</p>
      <div class="live-actions" role="toolbar" aria-label="Electrode presets">
        <button class="pill" data-p="muse">Headband only &middot; 4</button>
        <button class="pill" data-p="best8">Best 8 across people</button>
        <button class="pill" data-p="motor">Unplug the motor strip</button>
        <button class="pill" data-p="rand">Remove 10 at random</button>
        <button class="pill quiet" data-p="all">Plug all 64 back in</button>
      </div>
    </div>
    <p class="stage-hint" aria-hidden="true">Click any electrode to unplug it</p>
  </section>

  <section class="scene">
    <h2 class="scene-title">Across 106 people, eight wires in the right places do the work of sixty-four.</h2>
    <div class="scene-nums">
      <div><b>${pct(T.full64)}<i>%</i></b><span>all 64 electrodes</span></div>
      <div class="hl"><b>${pct(T.heldout_curve[7])}<i>%</i></b><span>8 chosen by the search, scored on people it never saw</span></div>
      <div><b>${pct(T.random[7].mean)}<i>%</i></b><span>8 in random places</span></div>
      <div><b>${pct(museL.mean)}<i>%</i></b><span>a 4-sensor headband on forehead and ears</span></div>
    </div>
    <p class="scene-note">Mean cross-validated accuracy for left vs right hand imagery, PhysioNet EEGMMIDB. Chance is 50%. In an offline check on a second lab's data (BCI Competition IV 2a), a sensorimotor montage chosen here held up. <a href="#/findings">Read the findings &rarr;</a></p>
  </section>

  ${projects.length ? `<section class="resume"><h2 class="ctl-label">Saved in this browser</h2><ul class="resume-list">${projects.slice(0, 4).map((p) => `<li><a href="${p.type === "analysis" ? `#/report/${p.id}` : `#/design?id=${p.id}`}"><span>${p.type === "analysis" ? "Recording" : "Headset"}</span>${esc(p.name)}</a></li>`).join("")}<li><a href="#/projects"><span>All</span>Projects &rarr;</a></li></ul></section>` : ""}

  <section class="tools" aria-label="Tools">
    <a class="tool" href="#/learn"><span class="tool-no">01</span><h2>New to EEG? Read a brain</h2><p>Ten real trials from one volunteer. Guess which hand they imagined from the scalp map, then see what the decoder said. Takes two minutes and shows what the mu rhythm is.</p><span class="tool-go" aria-hidden="true">&rarr;</span></a>
    <a class="tool" href="#/analyze"><span class="tool-no">02</span><h2>Analyze your recording</h2><p>Drop EDF, BDF or OpenBCI files from a motor-imagery session. Get accuracy, the smallest electrode set that keeps it, and a printable report. Nothing leaves your browser.</p><span class="tool-go" aria-hidden="true">&rarr;</span></a>
    <a class="tool" href="#/design"><span class="tool-no">03</span><h2>Design a headset</h2><p>Wire a Ganglion, Cyton or Cyton&nbsp;+&nbsp;Daisy and score the montage on 106 real people. See what more electrodes would buy you, then print a placement guide measured to your own head.</p><span class="tool-go" aria-hidden="true">&rarr;</span></a>
    <a class="tool" href="#/explore"><span class="tool-no">04</span><h2>Explore 106 people</h2><p>Every EEGMMIDB volunteer's scalp maps and decoder, and an electrode search you can run on any of them.</p><span class="tool-go" aria-hidden="true">&rarr;</span></a>
    <a class="tool" href="#/method"><span class="tool-no">05</span><h2>How it works</h2><p>Filter-bank CSP and shrinkage LDA on covariance matrices, checked number for number against a Python reference.</p><span class="tool-go" aria-hidden="true">&rarr;</span></a>
  </section>`;

  // ---------- the instrument ----------
  const S = { on: new Set(names.map((_, i) => i)), task: null, id: 0, shown: null, alive: true };
  const nodes = buildCap($("#hs", root), names, xy, { interactive: true, r: 0.034, onClick: (i) => toggle(i) });
  const set = (list) => { S.on = new Set(list); update(); };
  const toggle = (i) => { S.on.has(i) ? S.on.delete(i) : S.on.add(i); update(); };
  $$("[data-p]", root).forEach((b) => b.addEventListener("click", () => {
    const p = b.dataset.p;
    if (p === "all") set(names.map((_, i) => i));
    else if (p === "muse") set(idx(museL.channels));
    else if (p === "best8") set(idx(best8));
    else if (p === "motor") set([...S.on].filter((i) => !/^(FC|C|CP)[0-9z]/.test(names[i])));
    else if (p === "rand") { const a = [...S.on]; for (let k = 0; k < 10 && a.length; k++) a.splice(Math.floor(Math.random() * a.length), 1); set(a); }
  }));

  function drawField() {
    if (!S.task) return;
    const raw = names.map((_, ch) => { let s = 0; for (let t = 6; t < 12; t++) s += erdAt(S.task, 1, 0, ch, t) - erdAt(S.task, 0, 0, ch, t); return s / 6; });
    const avg = raw.reduce((a, b) => a + b, 0) / nch;
    const mx = Math.max(...raw.map((v) => Math.abs(v - avg)));
    const P = [], V = [];
    S.on.forEach((i) => { P.push(xy[i]); V.push(raw[i] - avg); });
    const cv = $("#hf", root);
    if (P.length < 3) { cv.getContext("2d").clearRect(0, 0, cv.width, cv.height); return; }
    drawTopo(cv, P, V, { range: mx, contours: 7 });
  }

  function tween(to) {
    const el = $("#numv", root), from = S.shown ?? to;
    S.shown = to;
    if (reduced() || from === to) { el.textContent = Math.round(to); return; }
    const t0 = performance.now(), D = 650, ease = (x) => 1 - Math.pow(1 - x, 4);
    const step = (now) => { const k = Math.min(1, (now - t0) / D); el.textContent = Math.round(from + (to - from) * ease(k)); if (k < 1 && S.alive) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  async function update() {
    markSelection(nodes, S.on);
    drawField();
    const id = ++S.id, n = S.on.size;
    const num = $("#num", root), meta = $("#meta", root);
    if (n === 0) { num.classList.add("dim"); tween(50); meta.textContent = "No electrodes left. The decoder can only guess: 50%."; return; }
    const r = await call("eval", { src: { ds: "eegmmidb", subj: SUBJ }, task: TASK, chans: [...S.on].sort((a, b) => a - b) }).catch(() => null);
    if (!S.alive || id !== S.id || !r) return;
    const above = r.acc >= r.threshold;
    num.classList.toggle("dim", !above);
    tween(100 * r.acc);
    const right = Math.round(r.acc * r.n);
    meta.innerHTML = `${n} electrode${n === 1 ? "" : "s"} &middot; ${right} of ${r.n} imagined movements read correctly. ${above ? `That is a real signal: with ${r.n} trials, guessing rarely beats ${pct(r.threshold)}%.` : `<b>Within reach of guessing.</b> With ${r.n} trials it needs ${pct(r.threshold)}% to count.`}`;
    const motorOn = [...S.on].some((i) => /^(FC|C|CP)[0-9z]/.test(names[i]));
    if (!motorOn && above && n > 4) meta.innerHTML += ` <b>Still high with the motor cortex unplugged?</b> In this dataset the target appears on the left or right of a screen, so sites over the back of the head can pick up where the person looks. A good decoder can be right for the wrong reason. <a href="#/findings">Finding 2</a>`;
  }

  const sub = await loadSubject("eegmmidb", SUBJ);
  if (!S.alive) return { unmount() {} };
  S.task = sub[TASK];
  update();
  return { unmount() { S.alive = false; } };
}
