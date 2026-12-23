// Decoder worker: parsing, preprocessing and CSP/LDA retraining all happen here so the UI stays responsive.
import { loadSubject } from "./data.js";
import { cvAccuracy, cspPatterns, chanceThreshold, runSplitAccuracy } from "./decoder.js";
import { readFile, readBuffer, tableToRecording } from "./readers.js";
import { buildTask } from "./pipeline.js";
import { analyzeTask } from "./analysis.js";

const userTasks = new Map(); // key -> task (own uploads have a single task)
let recordings = []; // parsed uploads for the current Analyze session
let tables = [];
let latestEval = 0;

async function getTask(src, taskName) {
  if (src.key) {
    const t = userTasks.get(src.key);
    if (!t) throw new Error("This saved analysis is not loaded yet.");
    return t;
  }
  const sub = await loadSubject(src.ds, src.subj);
  return sub[taskName];
}

const post = (m) => self.postMessage(m);

self.onmessage = async (ev) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case "register":
        userTasks.set(msg.key, msg.task);
        post({ type: "registered", id: msg.id, key: msg.key });
        break;
      case "eval": {
        latestEval = msg.id;
        const task = await getTask(msg.src, msg.task);
        if (msg.id !== latestEval) return;
        if (!msg.chans.length) { post({ type: "eval", id: msg.id, empty: true }); return; }
        const r = cvAccuracy(task, msg.chans);
        post({
          type: "eval", id: msg.id, acc: r.acc, dec: Array.from(r.dec), labels: Array.from(task.labels), n: task.n,
          threshold: chanceThreshold(task.n), patterns: cspPatterns(task, msg.chans), chans: msg.chans,
        });
        break;
      }
      case "full": {
        const out = {};
        for (const t of msg.tasks) {
          const task = await getTask(msg.src, t);
          out[t] = cvAccuracy(task, [...Array(task.nch).keys()]).acc;
        }
        post({ type: "full", id: msg.id, src: msg.src, acc: out });
        break;
      }
      case "search": {
        const task = await getTask(msg.src, msg.task);
        const mask = Array.from(task.runs, (r) => r < 2);
        const pool = msg.pool ?? [...Array(task.nch).keys()];
        const chosen = [];
        while (chosen.length < Math.min(msg.k, pool.length)) {
          let best = -1, bestA = -1;
          for (const c of pool) {
            if (chosen.includes(c)) continue;
            const a = cvAccuracy(task, [...chosen, c], task.folds, mask).acc;
            if (a > bestA + 1e-9) { bestA = a; best = c; }
          }
          chosen.push(best);
          post({ type: "search-step", id: msg.id, chans: [...chosen], selAcc: bestA, testAcc: runSplitAccuracy(task, chosen) });
        }
        post({ type: "search-done", id: msg.id, chans: chosen });
        break;
      }
      case "score": {
        // mean CV accuracy of one montage across atlas people (design view)
        let sum = 0, n = 0;
        const per = [];
        for (const subj of msg.subjects) {
          const sub = await loadSubject(msg.ds, subj);
          const a = cvAccuracy(sub[msg.task], msg.chans).acc;
          per.push(a); sum += a; n++;
          post({ type: "score-progress", id: msg.id, ds: msg.ds, done: n, total: msg.subjects.length, mean: sum / n });
        }
        post({ type: "score", id: msg.id, ds: msg.ds, mean: sum / n, per });
        break;
      }
      case "parse": {
        recordings = []; tables = [];
        const out = [];
        for (const f of msg.files) {
          const r = f.buffer ? readBuffer(f.buffer, f.name) : await readFile(f);
          if (r.kind === "table") {
            tables.push(r);
            out.push({ kind: "table", name: r.name, format: r.format, header: r.header, fsGuess: r.fsGuess, nRows: r.rows.length, preview: r.rows.slice(0, 5), meta: r.meta.slice(0, 12) });
          } else {
            recordings.push(r);
            out.push(summarize(r));
          }
        }
        post({ type: "parsed", id: msg.id, files: out });
        break;
      }
      case "map-tables": {
        recordings = tables.map((t) => tableToRecording(t, msg.map));
        post({ type: "parsed", id: msg.id, files: recordings.map(summarize) });
        break;
      }
      case "analyze": {
        const { chanIdx, names, classMap, window, bands, kmax, refOrders, key } = msg.config;
        const prog = (label, frac) => post({ type: "progress", id: msg.id, label, frac });
        const { task, info } = buildTask(recordings, { chans: chanIdx, classMap, window, bands, onProgress: (l, f) => prog(l, 0.45 * f) });
        prog("Training the full-montage decoder", 0.5);
        const res = analyzeTask(task, names, { kmax, refOrders, onProgress: (l, f) => prog(l, 0.5 + 0.5 * f) });
        userTasks.set(key, task);
        post({ type: "analyzed", id: msg.id, results: res, info, task });
        break;
      }
      default:
        throw new Error(`unknown message ${msg.type}`);
    }
  } catch (e) {
    post({ type: "error", id: msg.id, message: e?.message || String(e), stack: e?.stack });
  }
};

function summarize(r) {
  const counts = {};
  for (const e of r.events) counts[e.code] = (counts[e.code] || 0) + 1;
  return { kind: "recording", name: r.name, format: r.format, fs: r.fs, duration: r.duration, labels: r.channels.map((c) => c.label), events: counts, notes: r.notes };
}
