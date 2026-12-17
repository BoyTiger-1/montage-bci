// Decoder worker: keeps the UI responsive while CSP/LDA retrains.
import { loadSubject } from "./data.js";
import { cvAccuracy, cspPatterns, chanceThreshold, runSplitAccuracy } from "./decoder.js";

let latestEval = 0;

self.onmessage = async (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === "eval") {
      latestEval = msg.id;
      const sub = await loadSubject(msg.subj);
      const task = sub[msg.task];
      if (msg.id !== latestEval) return; // superseded
      const chans = msg.chans;
      if (!chans.length) {
        self.postMessage({ type: "eval", id: msg.id, empty: true });
        return;
      }
      const r = cvAccuracy(task, chans);
      const pat = cspPatterns(task, chans);
      self.postMessage({
        type: "eval", id: msg.id, acc: r.acc, dec: Array.from(r.dec), labels: Array.from(task.labels),
        n: task.n, threshold: chanceThreshold(task.n), patterns: pat, chans,
      });
    } else if (msg.type === "full") {
      const sub = await loadSubject(msg.subj);
      const all = [...Array(64).keys()];
      const out = {};
      for (const t of ["lr", "hf"]) out[t] = cvAccuracy(sub[t], all).acc;
      self.postMessage({ type: "full", id: msg.id, subj: msg.subj, acc: out });
    } else if (msg.type === "search") {
      // Personal electrode fitting: greedy forward selection scored by CV on runs 1-2 only,
      // then the chosen montage is tested on the untouched run 3.
      const sub = await loadSubject(msg.subj);
      const task = sub[msg.task];
      const mask = Array.from(task.runs, (r) => r < 2);
      const pool = msg.pool ?? [...Array(64).keys()];
      const chosen = [];
      while (chosen.length < msg.k) {
        let best = -1, bestA = -1;
        for (const c of pool) {
          if (chosen.includes(c)) continue;
          const a = cvAccuracy(task, [...chosen, c], task.folds, mask).acc;
          if (a > bestA + 1e-9) { bestA = a; best = c; }
        }
        chosen.push(best);
        const test = runSplitAccuracy(task, chosen);
        self.postMessage({ type: "search-step", id: msg.id, chans: [...chosen], selAcc: bestA, testAcc: test });
      }
      self.postMessage({ type: "search-done", id: msg.id, chans: chosen });
    }
  } catch (e) {
    self.postMessage({ type: "error", id: msg.id, message: String(e && e.stack || e) });
  }
};
