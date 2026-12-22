// Guided first experiment: read single real trials by eye, then compare with the decoder.
import { loadManifest, loadSubject, erdAt } from "../data.js";
import { buildCap } from "../cap.js";
import { drawTopo } from "../topo.js";
import { $, $$, call, esc, pct, setParams } from "../app.js";
import { term } from "../terms.js";

export const title = "Read a brain";

// People whose single trials show the motor pattern clearly (a C3-vs-C4 rule alone reads
// 78-89% of their trials; the median volunteer is near 56%). Computed from the shipped data.
const PEOPLE = [72, 85, 42, 60];
const ROUNDS = 10;

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export async function mount(root, { params }) {
  const M = await loadManifest("eegmmidb");
  const names = M.channels, xy = M.xy, nch = names.length;
  const S = { subj: PEOPLE.includes(+params.get("s")) ? +params.get("s") : 72, step: "intro", order: [], i: 0, you: 0, dec: 0, answered: false, alive: true, task: null, r: null };

  root.innerHTML = `
  <section class="tool-head">
    <h1>Read a brain</h1>
    <p>Ten real moments from one volunteer. Each time, guess which hand they imagined moving, just from the colours. Then see what the decoder said. These volunteers were chosen because their pattern is unusually clear: a simple C3-against-C4 rule reads 78% to 89% of their trials, but only about 56% for the typical person.</p>
  </section>
  <section class="learn">
    <div class="learn-field scalp-main">
      <canvas id="lc" width="1000" height="1000" aria-hidden="true"></canvas>
      <svg id="ls" aria-label="Scalp map of one trial"></svg>
      <p class="learn-cap" id="lcap"></p>
    </div>
    <div class="learn-panel" id="panel" aria-live="polite"></div>
  </section>
  <section class="learn-more">
    <div><h2>What the colours are</h2><p>Each electrode measures how strong the ${term("mu rhythm")} was during the 2.5 seconds after the cue, compared with that same electrode in this person's other trials. <span class="k-a">Blue</span> means quieter than usual. Imagining a hand movement quiets the motor area on the <em>opposite</em> side of the head: right hand, left side (around C3); left hand, right side (around C4).</p></div>
    <div><h2>Why it's hard</h2><p>One trial is noisy: blinks, attention and ordinary brain activity all move the colours. The decoder has an advantage you don't: it learned this person's pattern from the other trials, combines all 64 electrodes, and uses a second rhythm (beta, 13&ndash;30 Hz) too. That is ${term("cross-validation")}: every trial is judged by a model that never saw it.</p></div>
  </section>`;

  const nodes = buildCap($("#ls", root), names, xy, { r: 0.032 });
  const C3 = names.indexOf("C3"), C4 = names.indexOf("C4");
  [C3, C4].forEach((i) => nodes[i].classList.add("on"));

  async function load() {
    const sub = await loadSubject("eegmmidb", S.subj);
    S.task = sub.lr;
    S.r = await call("eval", { src: { ds: "eegmmidb", subj: S.subj }, task: "lr", chans: names.map((_, i) => i) });
    const t = S.task, N = t.nch;
    const lp = (k, ch) => Math.log(t.cov[(k * 2) * N * N + ch * N + ch]);
    const mean = names.map((_, ch) => { let s = 0; for (let k = 0; k < t.n; k++) s += lp(k, ch); return s / t.n; });
    S.maps = Array.from({ length: t.n }, (_, k) => {
      const v = names.map((_, ch) => 10 * (lp(k, ch) - mean[ch]) / Math.LN10);
      const avg = v.reduce((a, b) => a + b, 0) / nch;
      return v.map((x) => x - avg);
    });
    const all = S.maps.flat().map(Math.abs).sort((a, b) => a - b);
    S.range = all[Math.floor(all.length * 0.95)];
    // balanced, seeded pick of trials
    const rnd = mulberry(S.subj * 7919);
    const byClass = [0, 1].map((c) => [...t.labels.keys()].filter((k) => t.labels[k] === c).sort(() => rnd() - 0.5));
    S.order = Array.from({ length: ROUNDS }, (_, j) => byClass[j % 2][Math.floor(j / 2)]).sort(() => rnd() - 0.5);
  }

  function drawMap(vals, cap) {
    drawTopo($("#lc", root), xy, vals, { range: S.range, contours: 5 });
    $("#lcap", root).textContent = cap;
  }
  function drawAverage() {
    const t = S.task;
    const v = names.map((_, ch) => { let s = 0; for (let k = 6; k < 12; k++) s += erdAt(t, 1, 0, ch, k) - erdAt(t, 0, 0, ch, k); return s / 6; });
    const avg = v.reduce((a, b) => a + b, 0) / nch;
    const vv = v.map((x) => x - avg), mx = Math.max(...vv.map(Math.abs));
    drawTopo($("#lc", root), xy, vv, { range: mx, contours: 6 });
  }

  const P = () => $("#panel", root);
  const people = () => `<label class="inline">Volunteer <select id="who">${PEOPLE.map((s) => `<option value="${s}" ${s === S.subj ? "selected" : ""}>S${String(s).padStart(3, "0")}</option>`).join("")}</select></label>`;

  function intro() {
    S.step = "intro";
    drawAverage();
    $("#lcap", root).textContent = `The average of all ${S.task.n} trials: right hand minus left hand, compared with the rest of the cap`;
    P().innerHTML = `
      <p class="learn-kick">Before you start</p>
      <h2 class="learn-q">This is the pattern to look for.</h2>
      <p>Averaged over all of S${String(S.subj).padStart(3, "0")}'s trials, the left motor area (C3, ringed) goes <span class="k-a">blue</span> when they imagine the <b>right</b> hand, and the right motor area (C4) when they imagine the <b>left</b>. Single trials are much noisier than this.</p>
      <div class="learn-row"><button class="primary big" id="start">Start: ${ROUNDS} real trials</button>${people()}</div>
      <p class="learn-small">Keyboard: <kbd>&larr;</kbd> left hand, <kbd>&rarr;</kbd> right hand, <kbd>Enter</kbd> next.</p>`;
    $("#start", root).onclick = () => { S.i = 0; S.you = 0; S.dec = 0; trial(); };
    $("#who", root).onchange = async (e) => { S.subj = +e.target.value; setParams({ s: S.subj }); P().innerHTML = `<p class="learn-small">Loading S${String(S.subj).padStart(3, "0")}&hellip;</p>`; await load(); if (S.alive) intro(); };
  }

  function trial() {
    S.step = "ask"; S.answered = false;
    const k = S.order[S.i];
    drawMap(S.maps[k], `Trial ${S.i + 1} of ${ROUNDS}: mu-rhythm strength 0.5\u20133 s after the cue, compared with this person's average`);
    P().innerHTML = `
      <p class="learn-kick">Trial ${S.i + 1} of ${ROUNDS}</p>
      <h2 class="learn-q">Which hand did they imagine?</h2>
      <div class="learn-choice"><button class="choice" data-c="0">&larr; Left hand</button><button class="choice" data-c="1">Right hand &rarr;</button></div>
      <p class="learn-score">You ${S.you}/${S.i} &middot; decoder ${S.dec}/${S.i}</p>
      <p class="learn-small">Hint: look for the bluer side around C3 and C4.</p>`;
    $$(".choice", root).forEach((b) => (b.onclick = () => answer(+b.dataset.c)));
  }

  function answer(c) {
    if (S.step !== "ask" || S.answered) return;
    S.answered = true; S.step = "reveal";
    const k = S.order[S.i], truth = S.task.labels[k], d = S.r.dec[k], decSays = d > 0 ? 1 : 0;
    const youOk = c === truth, decOk = decSays === truth;
    S.you += youOk; S.dec += decOk; S.i++;
    const hand = (x) => (x ? "right hand" : "left hand");
    P().innerHTML = `
      <p class="learn-kick">Trial ${S.i} of ${ROUNDS}</p>
      <h2 class="learn-q">It was the ${hand(truth)}.</h2>
      <ul class="learn-verdict">
        <li class="${youOk ? "ok" : "no"}"><b>You</b> said ${hand(c)}: ${youOk ? "right" : "wrong"}.</li>
        <li class="${decOk ? "ok" : "no"}"><b>Decoder</b> said ${hand(decSays)}: ${decOk ? "right" : "wrong"}, ${Math.abs(d) > 1 ? "confidently" : "narrowly"}.</li>
      </ul>
      <p class="learn-score">You ${S.you}/${S.i} &middot; decoder ${S.dec}/${S.i}</p>
      <button class="primary big" id="next">${S.i < ROUNDS ? "Next trial" : "See how you did"} <span aria-hidden="true">&rarr;</span></button>`;
    $("#next", root).onclick = next;
    $("#next", root).focus();
  }
  function next() { if (S.step !== "reveal") return; S.i < ROUNDS ? trial() : done(); }

  function done() {
    S.step = "done";
    drawAverage();
    $("#lcap", root).textContent = `Back to the average of all ${S.task.n} trials`;
    P().innerHTML = `
      <p class="learn-kick">Finished</p>
      <div class="learn-final"><div><b>${S.you}<i>/${ROUNDS}</i></b><span>you</span></div><div><b>${S.dec}<i>/${ROUNDS}</i></b><span>decoder on these trials</span></div></div>
      <p>Over all ${S.task.n} of this person's trials the decoder is right ${pct(S.r.acc)}% of the time. ${S.you >= 8 ? "You read motor imagery by eye: that's the same signal a rehab BCI uses." : S.you >= 6 ? "Better than a coin, which is about what simple rules manage for most people." : "Single trials are hard. A coin would get about 5."} For this volunteer a two-electrode rule (C3 vs C4) gets most trials right; for the median volunteer in the dataset the same rule gets 56%, which is why real BCIs learn a pattern per person.</p>
      <div class="learn-row"><button class="primary" id="again">Try another volunteer</button><a class="ghost" href="#/">Unplug electrodes from a live decoder</a><a class="ghost" href="#/analyze">Analyze your own recording</a></div>`;
    $("#again", root).onclick = async () => { const j = (PEOPLE.indexOf(S.subj) + 1) % PEOPLE.length; S.subj = PEOPLE[j]; setParams({ s: S.subj }); await load(); if (S.alive) intro(); };
  }

  const onKey = (e) => {
    if (e.target.closest?.("input, select, textarea")) return;
    if (S.step === "ask" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); answer(e.key === "ArrowRight" ? 1 : 0); }
    else if (S.step === "reveal" && (e.key === "Enter" || e.key === " ") && document.activeElement?.id !== "next") { e.preventDefault(); next(); }
  };
  document.addEventListener("keydown", onKey);

  P().innerHTML = `<p class="learn-small"><span class="spinner"></span> Loading S${String(S.subj).padStart(3, "0")}'s trials&hellip;</p>`;
  await load();
  if (S.alive) intro();
  return { unmount() { S.alive = false; document.removeEventListener("keydown", onKey); } };
}
