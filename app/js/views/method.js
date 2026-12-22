// Method, verification, limits, credits. Signature visual: one real trial followed through the pipeline.
import { loadManifest, loadSubject, psdAt, PSD_F } from "../data.js";
import { buildCap } from "../cap.js";
import { drawTopo, divColor } from "../topo.js";
import { $, call, pct } from "../app.js";
import { el } from "../charts.js";
import { term } from "../terms.js";

export const title = "Method";

export function mount(root) {
  root.innerHTML = `
  <section class="page-head stack"><h1>How the numbers are made, and what they don't show</h1></section>
  <section class="pipe" aria-label="One real trial followed through the pipeline">
    <div class="pipe-top">
      <p class="pipe-lede">One real trial from volunteer S007, followed from the scalp to the decoder's answer.</p>
      <button class="ghost" id="pnext" disabled>Another trial</button>
    </div>
    <ol class="pipe-steps">
      <li><div class="pipe-fig scalp-main"><canvas id="pc" width="600" height="600" aria-hidden="true"></canvas><svg id="ps" aria-hidden="true"></svg></div>
        <h3>1. 64 electrodes</h3><p id="p1">Mu power in this trial at each electrode, relative to that electrode's average. Blue is quieter.</p></li>
      <li><div class="pipe-fig"><svg id="pf" viewBox="0 0 300 300" aria-label="Power spectrum at C3"></svg></div>
        <h3>2. Two rhythms</h3><p>Band-pass filters keep the ${term("mu rhythm")} (8&ndash;13 Hz) and ${term("beta rhythm", "beta rhythm")} (13&ndash;30 Hz). Shown: S007's average spectrum at C3.</p></li>
      <li><div class="pipe-fig"><canvas id="pm" width="64" height="64" aria-label="Electrode-by-electrode correlation matrix for this trial"></canvas></div>
        <h3>3. Every pair of electrodes</h3><p>The trial becomes a 64&times;64 table of how each pair rises and falls together (shown here as correlation, mu band). Dropping an electrode drops its row and column.</p></li>
      <li><div class="pipe-fig"><svg id="pd" viewBox="0 0 300 300" aria-label="Decoder output for every trial"></svg></div>
        <h3>4. One number</h3><p id="p4">${term("CSP")} and ${term("LDA")} turn the table into one number. Below zero means left hand, above means right. Each trial is scored by a model trained without it.</p></li>
    </ol>
  </section>
  <section class="method">
    <div class="method-cols">
      <div>
        <h3>Datasets</h3>
        <p><b>PhysioNet EEG Motor Movement/Imagery (EEGMMIDB)</b>, Schalk et al. 2004; Goldberger et al. 2000. 109 volunteers, 64 electrodes, 160 Hz, BCI2000. Three recorded at 128 Hz are dropped, leaving 106. Three imagery runs per task (about 45 cued trials): left vs right fist, and both fists vs both feet. The target appears on the left/right (or top/bottom) of the screen.</p>
        <p><b>BCI Competition IV 2a</b> (BNCI 2014-001), Tangermann et al. 2012. 9 people, 22 electrodes, 250 Hz, two sessions on different days, 72 trials per class per session. The cue is an arrow at the centre of the screen. Tasks here: left vs right hand, and right hand vs feet. The held-out split is the official one: train on session T, test on session E. This dataset is an offline cross-dataset check. Its per-person files are not redistributed with Montage, so the app shows only its aggregate results; in-browser decoding covers EEGMMIDB&rsquo;s 106 people and your own recordings.</p>
        <h3>Preprocessing</h3>
        <p>Zero-phase 4th-order Butterworth band-pass into mu 8&ndash;13 Hz and beta 13&ndash;30 Hz (SciPy <code>sosfiltfilt</code>, reimplemented exactly in JavaScript). Each trial is the 0.5&ndash;3.0 s window after the cue; we keep its covariance per band. A covariance over some electrodes is a sub-block of the full matrix, so removing an electrode in the browser is exact. No common-average reference: it would leak signal from removed electrodes into the ones you kept.</p>
        <h3>Decoder</h3>
        <p>Per band: trace-normalised class means with 1% diagonal loading, generalized eigendecomposition (Cholesky whitening + Jacobi), 3 filters from each end, log-variance features. Then LDA with 10% shrinkage. 5-fold stratified cross-validation with fixed folds.</p>
        <h3>Search and scoring</h3>
        <p>Greedy forward selection maximising mean CV accuracy. Population curves: chosen on half the people, scored on the other half, then swapped. Personal fitting and own-recording recommendations: chosen only on the training part (earlier runs) and scored once on the held-out run. The recommendation is the smallest set whose training-only accuracy is within 2 points of the full montage; held-out accuracy is reported but never used to choose.</p>
      </div>
      <div>
        <h3>Verification</h3>
        <ul>
          <li><code>pipeline/check_js.mjs</code>: the JavaScript decoder reproduces the Python decoder's cross-validated accuracies exactly on the same folds.</li>
          <li><code>pipeline/check_upload.mjs</code> + <code>check_upload.py</code>: raw EDF files read and preprocessed in JavaScript give covariances within 5&times;10<sup>&minus;8</sup> (relative) of the Python pipeline and identical accuracies.</li>
          <li>Butterworth design and zero-phase filtering match SciPy to about 10<sup>&minus;14</sup>.</li>
        </ul>
        <h3>Limits</h3>
        <ul>
          <li>Offline, cued imagery from mostly untrained volunteers. Online use with feedback usually improves over sessions.</li>
          <li>Consumer layouts are approximations on a research cap (Muse's TP9/TP10 become T9/T10). Real dry electrodes are noisier.</li>
          <li>No artifact rejection. Frontal sites are dominated by eye activity, occipital sites by visual attention in cued tasks.</li>
          <li>Own-recording reports with fewer than ~40 trials per class have wide uncertainty; the report shows the chance threshold for your trial count.</li>
          <li>BCI IV 2a has 9 people, so its population curve is noisier than EEGMMIDB's.</li>
        </ul>
        <h3>Privacy</h3>
        <p>Everything runs in your browser. Uploaded recordings are parsed in a Web Worker and never sent anywhere; projects are stored in this browser's IndexedDB until you delete them.</p>
        <h3>Credits</h3>
        <p>Data: PhysioNet EEGMMIDB (ODC-By); BNCI Horizon 2020 / BCI Competition IV 2a. Electrode coordinates: MNE-Python standard_1005. Fonts: Geist and IBM Plex Mono (SIL OFL), self-hosted. Code written with help from an AI coding assistant (Claude); every analysis choice is described above and checked by the scripts listed.</p>
      </div>
    </div>
  </section>`;
  pipeline(root);
}

async function pipeline(root) {
  const SUBJ = 7;
  try {
    const M = await loadManifest("eegmmidb");
    const names = M.channels, xy = M.xy, N = names.length;
    const sub = await loadSubject("eegmmidb", SUBJ);
    const t = sub.lr;
    const r = await call("eval", { src: { ds: "eegmmidb", subj: SUBJ }, task: "lr", chans: names.map((_, i) => i) });
    if (!root.isConnected) return;
    const nodes = buildCap($("#ps", root), names, xy, { r: 0.03, labels: false });
    const C3 = names.indexOf("C3");
    nodes[C3]?.classList.add("on");
    const lp = (k, ch) => Math.log(t.cov[(k * 2) * N * N + ch * N + ch]);
    const mean = names.map((_, ch) => { let s = 0; for (let k = 0; k < t.n; k++) s += lp(k, ch); return s / t.n; });
    // spectrum (class averages at C3), drawn once
    drawSpectrum($("#pf", root), t, C3);
    let k = r.labels.findIndex((y, i) => y === 1 && r.dec[i] > 0);
    if (k < 0) k = 0;
    const draw = () => {
      const v = names.map((_, ch) => 10 * (lp(k, ch) - mean[ch]) / Math.LN10);
      const avg = v.reduce((a, b) => a + b, 0) / N, vv = v.map((x) => x - avg);
      const mx = [...vv].map(Math.abs).sort((a, b) => a - b)[Math.floor(N * 0.95)];
      drawTopo($("#pc", root), xy, vv, { range: mx, contours: 4 });
      drawMatrix($("#pm", root), t, k, N);
      drawDecision($("#pd", root), r, k);
      const truth = r.labels[k] === 1 ? "right" : "left", said = r.dec[k] > 0 ? "right" : "left";
      $("#p1", root).textContent = `Trial ${k + 1} of ${t.n}: S007 imagined the ${truth} hand. Mu power at each electrode, relative to that electrode's average. Blue is quieter.`;
      $("#p4", root).innerHTML = `${term("CSP")} and ${term("LDA")} turn the table into one number: ${r.dec[k].toFixed(2)}, so the decoder says <b>${said} hand</b>${said === truth ? ", which is right" : ", which is wrong"}. Below zero means left. Each trial is scored by a model trained without it.`;
    };
    draw();
    const btn = $("#pnext", root);
    btn.disabled = false;
    btn.onclick = () => { k = (k + 7) % t.n; draw(); };
  } catch (e) {
    const p = $(".pipe-lede", root);
    if (p) p.textContent = "The example trial could not be loaded. The written method below is complete without it.";
  }
}

function drawSpectrum(svg, t, ch) {
  svg.innerHTML = "";
  const m = { l: 34, r: 10, t: 16, b: 30 }, W = 300, H = 300;
  const f = PSD_F, nf = f.length;
  const series = [0, 1].map((c) => f.map((_, i) => psdAt(t, c, ch, i)));
  const all = series.flat(), lo = Math.min(...all), hi = Math.max(...all);
  const sx = (v) => m.l + ((v - f[0]) / (f[nf - 1] - f[0])) * (W - m.l - m.r);
  const sy = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  for (const [a, b, name] of [[8, 13, "mu"], [13, 30, "beta"]]) {
    el("rect", { x: sx(a), y: m.t, width: sx(b) - sx(a), height: H - m.t - m.b, fill: name === "mu" ? "rgba(201,242,77,.12)" : "rgba(236,238,237,.05)" }, svg);
    el("text", { x: (sx(a) + sx(b)) / 2, y: m.t - 4, "text-anchor": "middle", class: "pipe-ax" }, svg).textContent = name;
  }
  series.forEach((vals, c) => el("path", { d: vals.map((v, i) => `${i ? "L" : "M"}${sx(f[i]).toFixed(1)},${sy(v).toFixed(1)}`).join(""), fill: "none", stroke: c ? "var(--b)" : "var(--a)", "stroke-width": 2 }, svg));
  for (const v of [10, 20, 30, 40].filter((v) => v >= f[0] && v <= f[nf - 1])) el("text", { x: sx(v), y: H - 10, "text-anchor": "middle", class: "pipe-ax" }, svg).textContent = v;
  el("text", { x: m.l - 6, y: H - 10, "text-anchor": "end", class: "pipe-ax" }, svg).textContent = "Hz";
  el("text", { x: sx(22), y: m.t + 40, class: "pipe-lab", fill: "var(--a)" }, svg).textContent = "imagined left hand";
  el("text", { x: sx(22), y: m.t + 62, class: "pipe-lab", fill: "var(--b)" }, svg).textContent = "imagined right hand";
}

function drawMatrix(cv, t, k, N) {
  const ctx = cv.getContext("2d"), img = ctx.createImageData(N, N), base = (k * 2) * N * N;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const c = t.cov[base + i * N + j] / Math.sqrt(t.cov[base + i * N + i] * t.cov[base + j * N + j]);
    const [r, g, b] = divColor(c), o = (i * N + j) * 4;
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function drawDecision(svg, r, k) {
  svg.innerHTML = "";
  const W = 300, H = 300, mx = Math.max(...r.dec.map(Math.abs)) * 1.05;
  const sx = (v) => 20 + ((v + mx) / (2 * mx)) * (W - 40);
  el("line", { x1: sx(0), x2: sx(0), y1: 30, y2: H - 40, stroke: "var(--ink-2)", "stroke-width": 1 }, svg);
  el("text", { x: sx(0) - 8, y: 22, "text-anchor": "end", class: "pipe-ax" }, svg).textContent = "← left";
  el("text", { x: sx(0) + 8, y: 22, class: "pipe-ax" }, svg).textContent = "right →";
  r.dec.forEach((d, i) => {
    const y = r.labels[i] === 1 ? 190 : 110, jitter = ((i * 37) % 23) - 11;
    const ok = (d > 0) === (r.labels[i] === 1), col = r.labels[i] === 1 ? "var(--b)" : "var(--a)";
    el("circle", { cx: sx(d), cy: y + jitter * 1.6, r: i === k ? 9 : 4.5, fill: ok ? col : "none", stroke: i === k ? "var(--sig)" : col, "stroke-width": i === k ? 2.5 : 1.2 }, svg);
  });
  el("text", { x: 20, y: 75, class: "pipe-lab", fill: "var(--a)" }, svg).textContent = "imagined left";
  el("text", { x: 20, y: 240, class: "pipe-lab", fill: "var(--b)" }, svg).textContent = "imagined right";
  el("text", { x: W / 2, y: H - 12, "text-anchor": "middle", class: "pipe-ax" }, svg).textContent = `${pct(r.acc)}% of ${r.n} right · hollow = wrong`;
}
