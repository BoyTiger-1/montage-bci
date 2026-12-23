// Electrode-budget analysis for one person's data (atlas subject or own upload).
// Selection only ever looks at the training part (runs < 2); the held-out part is scored once per step.
import { cvAccuracy, runSplitAccuracy, cspPatterns, chanceThreshold } from "./decoder.js";

export function analyzeTask(task, names, { kmax = 8, refOrders = {}, onProgress } = {}) {
  const all = names.map((_, i) => i);
  const train = Array.from(task.runs, (r) => r < 2);
  const nTrain = train.filter(Boolean).length;
  const full = cvAccuracy(task, all);
  const fullTrain = cvAccuracy(task, all, task.folds, train).acc;
  const fullHeld = runSplitAccuracy(task, all);
  const K = Math.min(kmax, names.length);
  // personal greedy
  const steps = [], chosen = [];
  const pool = all;
  while (chosen.length < K) {
    let best = -1, bestA = -1;
    for (const c of pool) {
      if (chosen.includes(c)) continue;
      const a = cvAccuracy(task, [...chosen, c], task.folds, train).acc;
      if (a > bestA + 1e-9) { bestA = a; best = c; }
    }
    chosen.push(best);
    steps.push({ k: chosen.length, chans: [...chosen], selCv: bestA, heldout: runSplitAccuracy(task, chosen) });
    onProgress?.(`Electrode search: ${chosen.length} of ${K}`, chosen.length / (K + 2));
  }
  // population orders restricted to the electrodes this recording has
  const refs = {};
  for (const [key, order] of Object.entries(refOrders)) {
    const idx = order.map((n) => names.indexOf(n)).filter((i) => i >= 0);
    if (!idx.length) continue;
    refs[key] = idx.slice(0, K).map((_, j) => {
      const ch = idx.slice(0, j + 1);
      return { k: j + 1, chans: ch, selCv: cvAccuracy(task, ch, task.folds, train).acc, heldout: runSplitAccuracy(task, ch) };
    });
  }
  onProgress?.("Scoring recommendation", (K + 1) / (K + 2));
  // recommendation: smallest budget whose training-only CV is within 2 points of the full montage
  const target = fullTrain - 0.02;
  const pick = (curve) => curve.find((s) => s.selCv >= target) ?? curve.reduce((a, b) => (b.selCv > a.selCv ? b : a));
  const cand = [{ source: "personal", ...pick(steps) }];
  for (const [key, curve] of Object.entries(refs)) cand.push({ source: key, ...pick(curve) });
  // prefer fewer electrodes, then higher training CV; held-out is reported, never used to choose
  cand.sort((a, b) => a.k - b.k || b.selCv - a.selCv);
  const rec = cand[0];
  return {
    n: task.n, nTrain, nTest: task.n - nTrain, threshold: chanceThreshold(task.n), thresholdTest: chanceThreshold(Math.max(task.n - nTrain, 1)),
    full: { cv: full.acc, trainCv: fullTrain, heldout: fullHeld, dec: Array.from(full.dec), labels: Array.from(task.labels) },
    patterns: cspPatterns(task, all),
    steps, refs, candidates: cand, recommendation: rec, kmax: K,
  };
}
